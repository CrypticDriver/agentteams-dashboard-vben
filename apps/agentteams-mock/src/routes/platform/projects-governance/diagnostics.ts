import type { MockContext } from '../../../context';
import type { Ctx, JsonObject } from '../../../types';

import { strToU8, zipSync } from 'fflate';

import {
  bearerToken,
  binary,
  json,
  param,
  query,
  readJson,
} from '../../../http/respond';
import {
  redactJsonStrings,
  redactPii,
} from '../../../state/slices/governance/matrix-export';
import { isRecord } from '../../../types';
import { exportMatrixMessages } from './matrix-collect';
import { governanceOf } from './shared';

const KNOWN_COMPONENTS = [
  'controller',
  'manager',
  'matrix',
  'minio',
  'higress',
];
const DEFAULT_TAIL = 500;
const MAX_TAIL = 10_000;
const MAX_RANGE_SECONDS = 30 * 24 * 3600;
const MAX_SYMPTOM_CHARS = 4000;
const NOTE_MAX_LENGTH = 500;
/** mock 规则：除 Controller 外每个容器有一份会话，每份 6 条事件。 */
const SESSION_EVENTS = 6;
/** 问天回答按这个字数切成 chunk。 */
const CHUNK_CHARS = 30;
/** mock 规则：症状里带这个标记 → 模型网关回 500。 */
const LLM_ERROR_MARK = '__error__';

// ------------------------------------------------------------- #70 组件日志

function getLogs(ctx: MockContext, c: Ctx): Response {
  const component = param(c, 'component');
  const denied = ctx.rbac.levelOnly(c, 'manage', 'container-log', component);
  if (denied) return denied;
  if (!KNOWN_COMPONENTS.includes(component)) {
    return json(
      c,
      {
        error: `Unknown log component "${component}". Known: ${KNOWN_COMPONENTS.join(', ')}`,
      },
      404,
    );
  }
  // 源里 `tail` 不是数字时会把 NaN 透给 Docker API；mock 当作没传。
  const parsed = Number.parseInt(query(c, 'tail') ?? String(DEFAULT_TAIL), 10);
  const tail = Math.min(
    Math.max(Number.isNaN(parsed) ? DEFAULT_TAIL : parsed, 1),
    MAX_TAIL,
  );
  if (!ctx.state.system.controller.healthy) {
    return json(c, { error: 'fetch failed' }, 502);
  }
  const lines = governanceOf(ctx).logs[component] ?? [];
  return json(c, lines.slice(-tail));
}

// ------------------------------------------------------------- 采集（#71 / #72 共用）

/**
 * 源 `parseRange`：`<正整数><m|h|d>`，上限 30 天。返回秒数或错误文案。
 * 调试包（#71）的格式错误文案多一句用法提示，问天（#72）没有。
 */
function parseRange(range: string, withHint: boolean): number | string {
  const match = /^(\d+)\s*(m|min|h|hr|hour|d|day)s?$/i.exec(range.trim());
  if (!match) {
    const hint = withHint ? '. Use e.g. 10m, 1h, 1d' : '';
    return `Invalid range format: '${range}'${hint}`;
  }
  const value = Number.parseInt(match[1] ?? '', 10);
  const unit = (match[2] ?? '').charAt(0).toLowerCase();
  let multiplier = 86_400;
  if (unit === 'm') multiplier = 60;
  else if (unit === 'h') multiplier = 3600;
  if (value <= 0) return 'Range must be a positive number';
  const seconds = value * multiplier;
  if (seconds > MAX_RANGE_SECONDS) return 'Range too large: maximum is 30d';
  return seconds;
}

interface CollectOptions {
  containerFilter: string;
  homeserver: string;
  messagesOnly: boolean;
  roomFilter: string;
  sinceEpochSec: number;
}

interface Collected {
  containers: string[];
  containersWithLogs: number;
  files: Record<string, string>;
  matrix: { messages: number; rooms: number };
  /** 带了 Matrix token 与 homeserver，尝试过导出。 */
  matrixAttempted: boolean;
  notes: string[];
  sessions: { events: number; sessions: number };
}

function containerState(name: string, startedAt: string): JsonObject {
  return {
    container: name,
    image: `agentteams/${name.replace(/^agentteams-/, '')}:v1.4.1`,
    restart_count: 0,
    state: {
      Status: 'running',
      Running: true,
      ExitCode: 0,
      OOMKilled: false,
      Error: '',
      StartedAt: startedAt,
    },
  };
}

function sessionFile(name: string, sinceIso: string): string {
  const lines: JsonObject[] = [
    { type: 'session', id: `sess-${name}`, timestamp: sinceIso },
  ];
  for (let index = 0; index < SESSION_EVENTS; index += 1) {
    const fromUser = index % 2 === 0;
    lines.push({
      type: 'message',
      id: `${name}-ev-${index + 1}`,
      timestamp: sinceIso,
      message: {
        role: fromUser ? 'user' : 'assistant',
        content: fromUser
          ? `第 ${index / 2 + 1} 轮：请汇报当前任务进度`
          : `第 ${(index + 1) / 2} 轮：任务进行中，暂无阻塞`,
      },
    });
  }
  const body = lines
    .map((line) => JSON.stringify(redactJsonStrings(line)))
    .join('\n');
  return `${body}\n`;
}

/** 把容器状态 / 日志、Agent 会话、Matrix 消息收成一组文件（内容一律脱敏）。 */
function collect(ctx: MockContext, c: Ctx, options: CollectOptions): Collected {
  const diagnostics = governanceOf(ctx).diagnostics;
  const sinceIso = new Date(options.sinceEpochSec * 1000).toISOString();
  const out: Collected = {
    containers: [],
    containersWithLogs: 0,
    files: {},
    matrix: { messages: 0, rooms: 0 },
    matrixAttempted: false,
    notes: [],
    sessions: { events: 0, sessions: 0 },
  };

  if (ctx.state.system.controller.healthy) {
    out.containers = diagnostics.containers
      .filter((name) => name.includes(options.containerFilter))
      .toSorted();
  } else {
    out.notes.push('Container listing failed: fetch failed');
  }
  for (const name of out.containers) {
    const state = redactJsonStrings(containerState(name, sinceIso));
    out.files[`container-logs/${name}.state.json`] =
      `${JSON.stringify(state, null, 2)}\n`;
    out.files[`container-logs/${name}.log`] = redactPii(
      diagnostics.containerLog,
    );
    out.containersWithLogs += 1;
  }
  for (const name of out.containers) {
    if (name === 'agentteams-controller') continue;
    out.files[`agent-sessions/${name}/sess-${name}.jsonl`] = sessionFile(
      name,
      sinceIso,
    );
    out.sessions.sessions += 1;
    out.sessions.events += SESSION_EVENTS;
  }

  const token = bearerToken(c);
  if (token && options.homeserver) {
    out.matrixAttempted = true;
    const matrix = exportMatrixMessages(ctx, {
      homeserver: options.homeserver,
      token,
      sinceEpochSec: options.sinceEpochSec,
      redact: true,
      roomFilter: options.roomFilter,
      messagesOnly: options.messagesOnly,
    });
    Object.assign(out.files, matrix.files);
    out.matrix = { messages: matrix.messages, rooms: matrix.rooms };
    if (matrix.error) {
      out.notes.push(redactPii(matrix.error).slice(0, NOTE_MAX_LENGTH));
    }
  }
  return out;
}

function summaryText(
  collected: Collected,
  exportedAt: string,
  range: string,
  sinceEpochSec: number,
): string {
  const { notes } = collected;
  return [
    'AgentTeams Debug Log',
    `Exported at: ${exportedAt}`,
    `Range: last ${range} (since ${new Date(sinceEpochSec * 1000).toISOString()})`,
    'PII redaction: on',
    '',
    `Matrix messages: ${collected.matrix.messages} messages from ${collected.matrix.rooms} rooms`,
    `Agent sessions: ${collected.sessions.events} events from ${collected.sessions.sessions} sessions`,
    `Container diagnostics: ${collected.containersWithLogs} containers`,
    ...(notes.length > 0
      ? ['', 'Notes:', ...notes.map((note) => `  - ${note}`)]
      : []),
    '',
  ].join('\n');
}

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

// ------------------------------------------------------------- #71 调试包

function debugLogBodyError(body: JsonObject): string | undefined {
  for (const key of ['range', 'container', 'room', 'homeserver']) {
    if (body[key] !== undefined && typeof body[key] !== 'string') {
      return `Field '${key}' must be a string`;
    }
  }
  for (const key of ['redact', 'messagesOnly']) {
    if (body[key] !== undefined && typeof body[key] !== 'boolean') {
      return `Field '${key}' must be a boolean`;
    }
  }
  if (body.redact === false) {
    return 'PII redaction cannot be disabled: debug bundles are always redacted';
  }
  return undefined;
}

async function postDebugLog(ctx: MockContext, c: Ctx): Promise<Response> {
  const denied = ctx.rbac.levelOnly(c, 'manage', 'debug-log', 'collect');
  if (denied) return denied;
  const body = await readJson(c);
  if (!isRecord(body)) return json(c, { error: 'Invalid JSON body' }, 400);
  const invalid = debugLogBodyError(body);
  if (invalid) return json(c, { error: invalid }, 400);
  const range = (typeof body.range === 'string' && body.range) || '1h';
  const seconds = parseRange(range, true);
  if (typeof seconds === 'string') return json(c, { error: seconds }, 400);

  const now = ctx.clock.now();
  const sinceEpochSec = now / 1000 - seconds;
  const stamp = new Date(now)
    .toISOString()
    .replaceAll(/[-:T]/g, '')
    .slice(0, 14)
    .replace(/(\d{8})(\d{6})/, '$1-$2');
  const collected = collect(ctx, c, {
    containerFilter: trimmed(body.container),
    homeserver: trimmed(body.homeserver) || (query(c, 'homeserver') ?? ''),
    messagesOnly: body.messagesOnly === true,
    roomFilter: trimmed(body.room),
    sinceEpochSec,
  });
  if (!collected.matrixAttempted) {
    collected.notes.push(
      'Matrix export skipped: no Matrix credentials (log in to Matrix first)',
    );
  }
  const files: Record<string, Uint8Array> = {};
  for (const [path, content] of Object.entries(collected.files)) {
    files[path] = strToU8(content);
  }
  files['summary.txt'] = strToU8(
    summaryText(collected, stamp, range, sinceEpochSec),
  );
  // mtime 固定为 mock 时钟，同一份状态打出来的包逐字节一致。
  const zipped = zipSync(files, { level: 6, mtime: now });
  return binary(c, zipped, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="agentteams-debug-log-${stamp}.zip"`,
    'Cache-Control': 'no-store',
  });
}

// ------------------------------------------------------------- #72 问天（SSE）

interface Step {
  /** 发这一帧之前等多久（毫秒）。 */
  delayMs: number;
  frame: string;
}

function frame(event: string, data: JsonObject): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function progress(phase: string, pct: number, message: string): Step {
  return { delayMs: 0, frame: frame('progress', { phase, pct, message }) };
}

function wenTianBodyError(body: JsonObject): string | undefined {
  if (body.range !== undefined && typeof body.range !== 'string') {
    return "'range' must be a string";
  }
  if (body.redact !== undefined && typeof body.redact !== 'boolean') {
    return "'redact' must be a boolean";
  }
  if (body.redact === false) {
    return 'PII redaction cannot be disabled: log bundles are always redacted';
  }
  for (const key of ['symptom', 'model', 'snapshot']) {
    if (body[key] !== undefined && typeof body[key] !== 'string') {
      return `'${key}' must be a string`;
    }
  }
  return undefined;
}

/** 整条 SSE 的事件序列（顺序与源一致）；只有 chunk 之间有间隔。 */
function wenTianSteps(
  ctx: MockContext,
  c: Ctx,
  input: { model: string; range: string; seconds: number; symptom: string },
  body: JsonObject,
): Step[] {
  const diagnostics = governanceOf(ctx).diagnostics;
  const now = ctx.clock.now();
  const sinceEpochSec = now / 1000 - input.seconds;
  const homeserver =
    typeof body.homeserver === 'string'
      ? body.homeserver
      : (query(c, 'homeserver') ?? '');
  const collected = collect(ctx, c, {
    containerFilter: trimmed(body.container),
    homeserver,
    messagesOnly: false,
    roomFilter: trimmed(body.room),
    sinceEpochSec,
  });
  const total = Math.max(collected.containers.length, 1);

  const steps: Step[] = [progress('listing', 5, '正在扫描容器…')];
  for (const [index, name] of collected.containers.entries()) {
    const pct = 15 + Math.round(((index + 1) / total) * 40);
    steps.push(progress('collecting', pct, `正在收集 ${name} 的日志…`));
  }
  if (collected.containers.length > 0) {
    steps.push(progress('sessions', 60, '正在导出 Agent 会话记录…'));
  }
  if (collected.matrixAttempted) {
    steps.push(progress('matrix', 75, '正在导出 Matrix 消息…'));
  }
  const collectedAny = collected.containers.length > 0;
  steps.push(progress('bundling', 90, '日志收集完成，正在提交 AI 分析…'), {
    delayMs: 0,
    frame: frame('summary', {
      summary: summaryText(
        collected,
        new Date(now).toISOString(),
        input.range,
        sinceEpochSec,
      ),
      fileCount: collectedAny ? diagnostics.summary.fileCount : 0,
      totalBytes: collectedAny ? diagnostics.summary.totalBytes : 0,
    }),
  });

  const fail = (error: string): Step[] => [
    ...steps,
    { delayMs: 0, frame: frame('error', { error }) },
  ];
  if (!diagnostics.llmConfigured) {
    return fail('LLM API key is not configured. Set AGENTTEAMS_LLM_API_KEY.');
  }
  const model = input.model || diagnostics.defaultModel;
  steps.push(progress('analyzing', 95, `AI（${model}）正在分析日志…`));
  if (input.symptom.includes(LLM_ERROR_MARK)) {
    return fail(
      'LLM returned 500: {"error":{"message":"mock upstream failure"}}',
    );
  }
  const chars = [...diagnostics.answer];
  const interval = Math.max(0, diagnostics.chunkIntervalMs);
  for (let start = 0; start < chars.length; start += CHUNK_CHARS) {
    const content = chars.slice(start, start + CHUNK_CHARS).join('');
    steps.push({ delayMs: interval, frame: frame('chunk', { content }) });
  }
  steps.push(progress('done', 100, '分析完成'), {
    delayMs: 0,
    frame: frame('result', { answer: diagnostics.answer }),
  });
  return steps;
}

/** 还开着的 SSE 连接：reset 时全部关掉（定时器已被 reset 清走，不关会一直挂着）。 */
type Closers = Set<() => void>;

function streamSteps(
  ctx: MockContext,
  c: Ctx,
  steps: Step[],
  closers: Closers,
): Response {
  const encoder = new TextEncoder();
  const { signal } = c.req.raw;
  let close = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let timer: NodeJS.Timeout | undefined;
      let index = 0;
      let waited = false;
      close = () => {
        if (!closers.delete(close)) return;
        ctx.timers.clear(timer);
        try {
          controller.close();
        } catch {
          // 已经关了
        }
      };
      const pump = () => {
        for (;;) {
          const step = steps[index];
          if (!step) break;
          if (step.delayMs > 0 && !waited) {
            waited = true;
            timer = ctx.timers.set(pump, step.delayMs);
            return;
          }
          waited = false;
          try {
            controller.enqueue(encoder.encode(step.frame));
          } catch {
            // 连接已经关了
            break;
          }
          index += 1;
        }
        close();
      };
      closers.add(close);
      signal.addEventListener('abort', close);
      pump();
    },
    cancel() {
      close();
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'X-Accel-Buffering': 'no',
    },
  });
}

async function postWenTianLogs(
  ctx: MockContext,
  c: Ctx,
  closers: Closers,
): Promise<Response> {
  const denied = ctx.rbac.levelOnly(c, 'manage', 'wen-tian', 'logs');
  if (denied) return denied;
  const body = await readJson(c);
  if (!isRecord(body)) return json(c, { error: 'Invalid JSON body' }, 400);
  const invalid = wenTianBodyError(body);
  if (invalid) return json(c, { error: invalid }, 400);
  const range = (typeof body.range === 'string' && body.range) || '1h';
  const seconds = parseRange(range, false);
  if (typeof seconds === 'string') return json(c, { error: seconds }, 400);
  const symptom = (
    typeof body.symptom === 'string'
      ? body.symptom
      : (c.req.query('symptom') ?? '')
  )
    .trim()
    .slice(0, MAX_SYMPTOM_CHARS);
  const model = trimmed(body.model);
  if (model && !/^[\w:.\-/]{1,128}$/.test(model)) {
    return json(c, { error: "'model' contains invalid characters" }, 400);
  }
  const steps = wenTianSteps(ctx, c, { model, range, seconds, symptom }, body);
  return streamSteps(ctx, c, steps, closers);
}

/** I 组 #70–#72（三条都要等级 3；无状态部署下由守卫统一回 501）。 */
export function registerDiagnostics(ctx: MockContext): void {
  const { api } = ctx;
  const closers: Closers = new Set();
  ctx.onReset(() => {
    for (const close of closers) close();
  });
  api.get('/api/agentteams/logs/:component', (c) => getLogs(ctx, c), {
    name: 'logs.get',
  });
  api.post('/api/agentteams/debug-log', (c) => postDebugLog(ctx, c), {
    name: 'debug-log.collect',
  });
  api.post(
    '/api/agentteams/wen-tian/logs',
    (c) => postWenTianLogs(ctx, c, closers),
    { name: 'wen-tian.logs' },
  );
}
