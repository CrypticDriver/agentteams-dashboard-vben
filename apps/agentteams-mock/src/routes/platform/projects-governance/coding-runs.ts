import type { MockContext } from '../../../context';
import type { CodingRunRecord } from '../../../state/slices/projects';
import type { Ctx, JsonObject } from '../../../types';

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';

import { json, param, query } from '../../../http/respond';
import { projectsOf, proxied, proxiedText, upstreamMessage } from './shared';

// 与源路由一致：首字符字母数字，其余字母数字 / `.` / `_` / `-`。
const TASK_ID = /^[A-Z0-9][\w.-]*$/i;
const RUN_FILE = /^run-\d{8}-\d{6}\.log$/;

function logBytes(record: CodingRunRecord): number {
  return Buffer.byteLength(record.transcript, 'utf8');
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** 去掉值为 `undefined` 的键（上游 Go 的 `omitempty`）。 */
function compact(fields: Record<string, unknown>): JsonObject {
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** #58 的一行：旧形状只有 `task_id` / `run` / `team`。 */
function listRow(record: CodingRunRecord): JsonObject {
  const head = { task_id: record.task_id, run: record.run, team: record.team };
  if (record.legacy) return head;
  return compact({
    ...head,
    cli: record.cli,
    worker: record.worker,
    status: record.status,
    exit_code: record.exit_code,
    started_at: record.started_at,
    ended_at: record.ended_at,
    log_bytes: logBytes(record),
  });
}

/** #59 `?format=json` 的结构化信封 `{meta, input, output}`。 */
function detailOf(record: CodingRunRecord): JsonObject {
  const promptAvailable =
    record.promptAvailable !== false && record.prompt !== undefined;
  const promptSha =
    promptAvailable && record.prompt !== undefined
      ? sha256(record.prompt)
      : undefined;
  return {
    task_id: record.task_id,
    run: record.run,
    team: record.team,
    meta: compact({
      cli: record.cli,
      worker: record.worker,
      runner: record.runner,
      status: record.status,
      reason: record.reason,
      exit_code: record.exit_code,
      timeout_secs: record.timeoutSecs,
      started_at: record.started_at,
      ended_at: record.ended_at,
      log_bytes: logBytes(record),
      prompt_file: promptAvailable ? record.promptFile : undefined,
      prompt_sha256: promptSha,
    }),
    input: compact({
      prompt_summary: promptAvailable ? record.promptSummary : undefined,
      prompt_sha256: promptSha,
      prompt: promptAvailable ? record.prompt : undefined,
      prompt_available: promptAvailable,
    }),
    output: compact({
      transcript: record.transcript,
      status: record.status,
      exit_code: record.exit_code,
    }),
  };
}

function listCodingRuns(ctx: MockContext, c: Ctx): Response {
  const down = ctx.controllerDown(c);
  if (down) return down;
  // 上游最多回 200 条。
  const rows = projectsOf(ctx).codingRuns.slice(0, 200);
  return proxied(
    c,
    rows.map((record) => listRow(record)),
  );
}

function getCodingRun(ctx: MockContext, c: Ctx): Response {
  const taskId = param(c, 'taskID');
  const run = param(c, 'run');
  // 两条本地校验在请求上游之前，体是 BFF 自己的 `{error}`。
  if (taskId.length > 128 || !TASK_ID.test(taskId)) {
    return json(c, { error: '非法任务 ID' }, 400);
  }
  if (!RUN_FILE.test(run)) {
    return json(c, { error: '非法执行记录 ID' }, 400);
  }
  const down = ctx.controllerDown(c);
  if (down) return down;
  const team = query(c, 'team');
  const record = projectsOf(ctx).codingRuns.find(
    (row) =>
      row.task_id === taskId &&
      row.run === run &&
      (team === undefined || row.team === team),
  );
  if (!record) return upstreamMessage(c, 404, 'coding run not found');
  // 旧 Controller 写下的记录不认识 `format`，恒回纯文本（客户端据此回退）。
  if (query(c, 'format') === 'json' && !record.legacy) {
    return proxied(c, detailOf(record));
  }
  return proxiedText(c, record.transcript);
}

/** F 组 #58 / #59。 */
export function registerCodingRuns(ctx: MockContext): void {
  const { api } = ctx;
  api.get('/api/agentteams/coding-runs', (c) => listCodingRuns(ctx, c), {
    name: 'coding-runs.list',
  });
  api.get(
    '/api/agentteams/coding-runs/:taskID/runs/:run',
    (c) => getCodingRun(ctx, c),
    { name: 'coding-runs.get' },
  );
}
