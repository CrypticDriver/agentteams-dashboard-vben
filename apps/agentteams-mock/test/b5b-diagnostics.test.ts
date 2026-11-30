import type { MockAppInstance } from '../src/app';
import type { Reply } from './helpers';

import { strFromU8, unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  Client,
  createTestApp,
  HOMESERVER,
  list,
  loginAs,
  roomId,
  text,
} from './helpers';

const LOGS = '/api/agentteams/logs';
const DEBUG_LOG = '/api/agentteams/debug-log/';
const WEN_TIAN = '/api/agentteams/wen-tian/logs/';

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
  await admin.call('PATCH', '/__mock/state/governance/', {
    body: { diagnostics: { chunkIntervalMs: 1 } },
  });
});

afterEach(() => mock.ctx.reset());

const patchDiagnostics = (diagnostics: Record<string, unknown>) =>
  admin.call('PATCH', '/__mock/state/governance/', { body: { diagnostics } });

const controllerDown = () =>
  admin.call('PATCH', '/__mock/state/system/', {
    body: { controller: { healthy: false } },
  });

const levelDenied = (level: number, resourceType: string, name: string) => ({
  success: false,
  error: `权限等级 ${level} 不允许 "manage" ${resourceType} 操作`,
  action: 'manage',
  resourceType,
  resourceName: name,
});

interface Bundle {
  files: Record<string, string>;
  headers: Headers;
  status: number;
}

/** 发起调试包采集并把 ZIP 解开。 */
async function collect(
  body: unknown,
  options: { matrix?: boolean; search?: string } = {},
): Promise<Bundle> {
  const response = await mock.app.request(
    `${DEBUG_LOG}${options.search ?? ''}`,
    {
      method: 'POST',
      headers: {
        cookie: `at_dash_sess=${admin.cookie('at_dash_sess') ?? ''}`,
        'content-type': 'application/json',
        ...(options.matrix
          ? { authorization: `Bearer ${admin.matrixToken}` }
          : {}),
      },
      body: JSON.stringify(body),
    },
  );
  const files: Record<string, string> = {};
  const unzipped = unzipSync(new Uint8Array(await response.arrayBuffer()));
  for (const [path, bytes] of Object.entries(unzipped)) {
    files[path] = strFromU8(bytes);
  }
  return { status: response.status, headers: response.headers, files };
}

interface SseEvent {
  data: unknown;
  event: string;
}

function parseSse(raw: string): SseEvent[] {
  return raw
    .split('\n\n')
    .filter((frame) => frame !== '')
    .map((frame) => {
      const [first = '', second = ''] = frame.split('\n');
      return {
        event: first.replace(/^event: /, ''),
        data: JSON.parse(second.replace(/^data: /, '')) as unknown,
      };
    });
}

const phases = (events: SseEvent[]): string[] =>
  events.map((item) =>
    item.event === 'progress'
      ? `progress:${text(item.data, 'phase')}`
      : item.event,
  );

describe('#70 组件日志', () => {
  it('返回该组件的日志行（旧 → 新）', async () => {
    const reply = await admin.get(`${LOGS}/controller/`);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toBe('application/json');
    const lines = list(reply.body);
    expect(lines).toHaveLength(3);
    expect(lines[1]).toEqual({
      timestamp: text(lines[1], 'timestamp'),
      level: 'error',
      component: 'controller',
      message: 'failed to list projects: minio timeout',
    });
    expect(text(lines[0], 'timestamp') < text(lines[2], 'timestamp')).toBe(
      true,
    );
  });

  it('tail 截取最后 N 行；不是数字按缺省、小于 1 按 1', async () => {
    const two = await admin.get(`${LOGS}/controller/?tail=2`);
    expect(list(two.body).map((line) => at(line, 'level'))).toEqual([
      'error',
      'info',
    ]);
    const zero = await admin.get(`${LOGS}/controller/?tail=0`);
    expect(list(zero.body)).toHaveLength(1);
    const junk = await admin.get(`${LOGS}/higress/?tail=abc`);
    expect(list(junk.body)).toHaveLength(2);
  });

  it('五个组件都能读；不认识的组件 404', async () => {
    const counts: number[] = [];
    for (const name of [
      'controller',
      'manager',
      'matrix',
      'minio',
      'higress',
    ]) {
      const reply = await admin.get(`${LOGS}/${name}/`);
      counts.push(list(reply.body).length);
    }
    expect(counts).toEqual([3, 1, 1, 1, 2]);
    const unknown = await admin.get(`${LOGS}/nginx/`);
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({
      error:
        'Unknown log component "nginx". Known: controller, manager, matrix, minio, higress',
    });
  });

  it('等级 2 / 1 → 403；controller 不可达 → 502', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const denied = await operator.get(`${LOGS}/controller/`);
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual(levelDenied(2, 'container-log', 'controller'));
    const viewer = await loginAs(mock.app, 'viewer');
    const lowest = await viewer.get(`${LOGS}/controller/`);
    expect(lowest.status).toBe(403);
    await controllerDown();
    const down = await admin.get(`${LOGS}/controller/`);
    expect(down.status).toBe(502);
    expect(down.body).toEqual({ error: 'fetch failed' });
  });

  it('空种子：空数组', async () => {
    await admin.post('/__mock/reset', { body: { seed: 'empty' } });
    const again = await loginAs(mock.app, 'admin');
    const reply = await again.get(`${LOGS}/controller/`);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual([]);
  });
});

describe('#71 调试包', () => {
  it('不带 Matrix 凭据：容器状态 / 日志 + Agent 会话 + summary', async () => {
    const bundle = await collect({});
    expect(bundle.status).toBe(200);
    expect(bundle.headers.get('content-type')).toBe('application/zip');
    expect(bundle.headers.get('content-disposition')).toBe(
      'attachment; filename="agentteams-debug-log-20260115-080000.zip"',
    );
    expect(bundle.headers.get('cache-control')).toBe('no-store');
    expect(Object.keys(bundle.files).toSorted()).toEqual([
      'agent-sessions/agentteams-manager/sess-agentteams-manager.jsonl',
      'agent-sessions/coder/sess-coder.jsonl',
      'container-logs/agentteams-controller.log',
      'container-logs/agentteams-controller.state.json',
      'container-logs/agentteams-manager.log',
      'container-logs/agentteams-manager.state.json',
      'container-logs/coder.log',
      'container-logs/coder.state.json',
      'summary.txt',
    ]);
    expect(bundle.files['summary.txt']).toBe(
      [
        'AgentTeams Debug Log',
        'Exported at: 20260115-080000',
        'Range: last 1h (since 2026-01-15T07:00:00.000Z)',
        'PII redaction: on',
        '',
        'Matrix messages: 0 messages from 0 rooms',
        'Agent sessions: 12 events from 2 sessions',
        'Container diagnostics: 3 containers',
        '',
        'Notes:',
        '  - Matrix export skipped: no Matrix credentials (log in to Matrix first)',
        '',
      ].join('\n'),
    );
    const state: unknown = JSON.parse(
      bundle.files['container-logs/coder.state.json'] ?? '',
    );
    expect(at(state, 'container')).toBe('coder');
    expect(at(state, 'state', 'Running')).toBe(true);
    expect(bundle.files['container-logs/coder.log']).toContain(
      'failed to list projects: minio timeout',
    );
    const session = bundle.files['agent-sessions/coder/sess-coder.jsonl'] ?? '';
    expect(session.trim().split('\n')).toHaveLength(7);
  });

  it('带 Matrix 凭据：导出已加入的房间；room 过滤；messagesOnly', async () => {
    const bundle = await collect(
      { range: '2h', room: 'alpha-lead-dm', messagesOnly: true },
      { matrix: true, search: `?homeserver=${encodeURIComponent(HOMESERVER)}` },
    );
    const key = 'matrix-messages/_alpha-lead-dm_agentteams.local.jsonl';
    const matrixFiles = Object.keys(bundle.files).filter((path) =>
      path.startsWith('matrix-messages/'),
    );
    expect(matrixFiles).toEqual([key]);
    const lines = (bundle.files[key] ?? '').trim().split('\n');
    expect(lines).toHaveLength(9);
    const summary = bundle.files['summary.txt'] ?? '';
    expect(summary).toContain(
      'Range: last 2h (since 2026-01-15T06:00:00.000Z)',
    );
    expect(summary).toContain('Matrix messages: 9 messages from 1 rooms');
    expect(summary).not.toContain('Notes:');
  });

  it('body.homeserver 优先；容器过滤；Matrix 出错写进 Notes', async () => {
    const bundle = await collect(
      { container: 'coder', homeserver: 'http://down' },
      { matrix: true, search: `?homeserver=${encodeURIComponent(HOMESERVER)}` },
    );
    expect(Object.keys(bundle.files).toSorted()).toEqual([
      'agent-sessions/coder/sess-coder.jsonl',
      'container-logs/coder.log',
      'container-logs/coder.state.json',
      'summary.txt',
    ]);
    const summary = bundle.files['summary.txt'] ?? '';
    expect(summary).toContain('Agent sessions: 6 events from 1 sessions');
    expect(summary).toContain('Container diagnostics: 1 containers');
    expect(summary).toContain('Notes:\n  - fetch failed\n');
  });

  it('容器日志里的敏感信息被打码', async () => {
    await patchDiagnostics({
      containerLog: 'login from 13800138000 password=hunter2 ok\n',
    });
    const bundle = await collect({ container: 'coder' });
    expect(bundle.files['container-logs/coder.log']).toBe(
      'login from **** password=**** ok\n',
    );
  });

  it('controller 不可达：仍然出包，只有 summary 与说明', async () => {
    await controllerDown();
    const bundle = await collect({});
    expect(bundle.status).toBe(200);
    expect(Object.keys(bundle.files)).toEqual(['summary.txt']);
    expect(bundle.files['summary.txt']).toContain(
      '  - Container listing failed: fetch failed\n  - Matrix export skipped',
    );
  });

  it('同一份状态打出的包逐字节一致', async () => {
    const request = () =>
      mock.app.request(DEBUG_LOG, {
        method: 'POST',
        headers: {
          cookie: `at_dash_sess=${admin.cookie('at_dash_sess') ?? ''}`,
          'content-type': 'application/json',
        },
        body: '{}',
      });
    const firstResponse = await request();
    const first = new Uint8Array(await firstResponse.arrayBuffer());
    const secondResponse = await request();
    const second = new Uint8Array(await secondResponse.arrayBuffer());
    expect(first.length).toBeGreaterThan(100);
    expect(second).toEqual(first);
  });

  it('请求体校验 → 400', async () => {
    const cases: [unknown, string][] = [
      ['{oops', 'Invalid JSON body'],
      ['null', 'Invalid JSON body'],
      ['[1]', 'Invalid JSON body'],
      [{ range: 5 }, "Field 'range' must be a string"],
      [{ container: 5 }, "Field 'container' must be a string"],
      [{ room: [] }, "Field 'room' must be a string"],
      [{ homeserver: 1 }, "Field 'homeserver' must be a string"],
      [{ redact: 'no' }, "Field 'redact' must be a boolean"],
      [{ messagesOnly: 1 }, "Field 'messagesOnly' must be a boolean"],
      [
        { redact: false },
        'PII redaction cannot be disabled: debug bundles are always redacted',
      ],
      [{ range: 'soon' }, "Invalid range format: 'soon'. Use e.g. 10m, 1h, 1d"],
      [{ range: '0h' }, 'Range must be a positive number'],
      [{ range: '31d' }, 'Range too large: maximum is 30d'],
    ];
    const replies: Reply[] = [];
    for (const [body] of cases) {
      replies.push(
        await admin.post(DEBUG_LOG, {
          body,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }
    expect(replies.map((reply) => reply.status)).toEqual(cases.map(() => 400));
    expect(replies.map((reply) => reply.body)).toEqual(
      cases.map(([, error]) => ({ error })),
    );
  });

  it('range 的几种写法都认：10 min / 2hrs / 30d', async () => {
    const statuses: number[] = [];
    for (const range of ['10 min', '2hrs', '30d', '3 Days']) {
      const bundle = await collect({ range, redact: true });
      statuses.push(bundle.status);
    }
    expect(statuses).toEqual([200, 200, 200, 200]);
  });

  it('等级 2 → 403', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const reply = await operator.post(DEBUG_LOG, { body: {} });
    expect(reply.status).toBe(403);
    expect(reply.body).toEqual(levelDenied(2, 'debug-log', 'collect'));
  });
});

describe('#72 问天日志分析（SSE）', () => {
  it('事件顺序：listing → collecting×N → sessions → bundling → summary → analyzing → chunk×N → done → result', async () => {
    const reply = await admin.post(WEN_TIAN, {
      body: { symptom: '项目打不开' },
    });
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toBe('text/event-stream');
    expect(reply.headers.get('cache-control')).toBe('no-cache');
    expect(reply.headers.get('x-accel-buffering')).toBe('no');
    const events = parseSse(reply.text);
    const chunks = events.filter((item) => item.event === 'chunk');
    expect(chunks.length).toBeGreaterThan(3);
    expect(phases(events.filter((item) => item.event !== 'chunk'))).toEqual([
      'progress:listing',
      'progress:collecting',
      'progress:collecting',
      'progress:collecting',
      'progress:sessions',
      'progress:bundling',
      'summary',
      'progress:analyzing',
      'progress:done',
      'result',
    ]);
    expect(events[0]?.data).toEqual({
      phase: 'listing',
      pct: 5,
      message: '正在扫描容器…',
    });
    expect(events.slice(1, 4).map((item) => item.data)).toEqual([
      {
        phase: 'collecting',
        pct: 28,
        message: '正在收集 agentteams-controller 的日志…',
      },
      {
        phase: 'collecting',
        pct: 42,
        message: '正在收集 agentteams-manager 的日志…',
      },
      { phase: 'collecting', pct: 55, message: '正在收集 coder 的日志…' },
    ]);
    const summary = events.find((item) => item.event === 'summary')?.data;
    expect(at(summary, 'fileCount')).toBe(7);
    expect(at(summary, 'totalBytes')).toBe(48_213);
    expect(text(summary, 'summary')).toContain(
      'Exported at: 2026-01-15T08:00:00.000Z\nRange: last 1h (since 2026-01-15T07:00:00.000Z)',
    );
    expect(text(summary, 'summary')).not.toContain('Notes:');
    const analyzing = events.find(
      (item) => text(item.data, 'phase') === 'analyzing',
    );
    expect(analyzing?.data).toEqual({
      phase: 'analyzing',
      pct: 95,
      message: 'AI（glm-5.2）正在分析日志…',
    });
    const answer = mock.ctx.state.governance.diagnostics.answer;
    expect(chunks.map((item) => text(item.data, 'content')).join('')).toBe(
      answer,
    );
    expect(events.at(-2)?.data).toEqual({
      phase: 'done',
      pct: 100,
      message: '分析完成',
    });
    expect(events.at(-1)).toEqual({ event: 'result', data: { answer } });
  });

  it('带 Matrix 凭据多一个 matrix 阶段；model 可覆盖', async () => {
    const reply = await admin.post(
      `${WEN_TIAN}?homeserver=${encodeURIComponent(HOMESERVER)}`,
      {
        body: { range: '2h', model: 'qwen-max', room: roomId('alpha-lead-dm') },
        headers: { authorization: `Bearer ${admin.matrixToken}` },
      },
    );
    const events = parseSse(reply.text);
    const names = phases(events.filter((item) => item.event !== 'chunk'));
    expect(names.slice(4, 7)).toEqual([
      'progress:sessions',
      'progress:matrix',
      'progress:bundling',
    ]);
    expect(
      events.find((item) => text(item.data, 'phase') === 'matrix')?.data,
    ).toEqual({ phase: 'matrix', pct: 75, message: '正在导出 Matrix 消息…' });
    const summary = events.find((item) => item.event === 'summary')?.data;
    expect(text(summary, 'summary')).toContain(
      'Matrix messages: 9 messages from 1 rooms',
    );
    expect(
      events.some(
        (item) => text(item.data, 'message') === 'AI（qwen-max）正在分析日志…',
      ),
    ).toBe(true);
  });

  it('未配置模型 Key：summary 之后发 error 并结束', async () => {
    await patchDiagnostics({ llmConfigured: false });
    const reply = await admin.post(WEN_TIAN, { body: {} });
    expect(reply.status).toBe(200);
    const events = parseSse(reply.text);
    expect(phases(events).slice(-3)).toEqual([
      'progress:bundling',
      'summary',
      'error',
    ]);
    expect(events.at(-1)?.data).toEqual({
      error: 'LLM API key is not configured. Set AGENTTEAMS_LLM_API_KEY.',
    });
  });

  it('模型网关报错（症状里带 __error__）：analyzing 之后发 error', async () => {
    const reply = await admin.post(`${WEN_TIAN}?symptom=__error__`, {
      body: {},
    });
    const events = parseSse(reply.text);
    expect(phases(events).slice(-2)).toEqual(['progress:analyzing', 'error']);
    expect(text(events.at(-1)?.data, 'error')).toMatch(/^LLM returned 500: /);
  });

  it('没有容器（controller 不可达）：没有 collecting / sessions，计数为 0', async () => {
    await controllerDown();
    const reply = await admin.post(WEN_TIAN, { body: {} });
    const events = parseSse(reply.text);
    expect(phases(events).slice(0, 3)).toEqual([
      'progress:listing',
      'progress:bundling',
      'summary',
    ]);
    const summary = events[2]?.data;
    expect(at(summary, 'fileCount')).toBe(0);
    expect(at(summary, 'totalBytes')).toBe(0);
    expect(text(summary, 'summary')).toContain(
      'Notes:\n  - Container listing failed: fetch failed\n',
    );
  });

  it('chunk 是真的隔着时间一条条发的', async () => {
    await patchDiagnostics({ chunkIntervalMs: 15, answer: 'a'.repeat(90) });
    const started = Date.now();
    const reply = await admin.post(WEN_TIAN, { body: {} });
    const chunks = parseSse(reply.text).filter(
      (item) => item.event === 'chunk',
    );
    expect(chunks).toHaveLength(3);
    expect(Date.now() - started).toBeGreaterThanOrEqual(40);
  });

  it('reset 时关掉还开着的流', async () => {
    await patchDiagnostics({ chunkIntervalMs: 60_000 });
    const response = await mock.app.request(WEN_TIAN, {
      method: 'POST',
      headers: {
        cookie: `at_dash_sess=${admin.cookie('at_dash_sess') ?? ''}`,
        'content-type': 'application/json',
      },
      body: '{}',
    });
    const pending = response.text();
    mock.ctx.reset();
    const raw = await pending;
    expect(phases(parseSse(raw)).at(-1)).toBe('progress:analyzing');
  });

  it('请求体校验 → 400（JSON 体，不开流）', async () => {
    const cases: [unknown, string][] = [
      ['{oops', 'Invalid JSON body'],
      ['[1]', 'Invalid JSON body'],
      [{ range: 5 }, "'range' must be a string"],
      [{ redact: 'no' }, "'redact' must be a boolean"],
      [
        { redact: false },
        'PII redaction cannot be disabled: log bundles are always redacted',
      ],
      [{ symptom: 1 }, "'symptom' must be a string"],
      [{ model: 1 }, "'model' must be a string"],
      [{ snapshot: {} }, "'snapshot' must be a string"],
      [{ range: 'soon' }, "Invalid range format: 'soon'"],
      [{ range: '0m' }, 'Range must be a positive number'],
      [{ range: '31d' }, 'Range too large: maximum is 30d'],
      [{ model: 'bad model!' }, "'model' contains invalid characters"],
    ];
    const replies: Reply[] = [];
    for (const [body] of cases) {
      replies.push(
        await admin.post(WEN_TIAN, {
          body,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }
    expect(replies.map((reply) => reply.status)).toEqual(cases.map(() => 400));
    expect(replies.map((reply) => reply.body)).toEqual(
      cases.map(([, error]) => ({ error })),
    );
    expect(replies[0]?.headers.get('content-type')).toBe('application/json');
  });

  it('等级 2 → 403', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const reply = await operator.post(WEN_TIAN, { body: {} });
    expect(reply.status).toBe(403);
    expect(reply.body).toEqual(levelDenied(2, 'wen-tian', 'logs'));
  });
});

describe('无状态部署', () => {
  it('日志三条路由整组 501', async () => {
    const switched = await new Client(mock.app).post('/__mock/deployment', {
      body: { authMode: 'stateless' },
    });
    expect(switched.status).toBe(200);
    const replies = [
      await admin.get(`${LOGS}/controller/`),
      await admin.post(DEBUG_LOG, { body: {} }),
      await admin.post(WEN_TIAN, { body: {} }),
    ];
    expect(replies.map((reply) => reply.status)).toEqual([501, 501, 501]);
    expect(replies.map((reply) => at(reply.body, 'capability'))).toEqual([
      'logs',
      'logs',
      'logs',
    ]);
    expect(at(replies[0]?.body, 'code')).toBe('STATIC_MODE_UNAVAILABLE');
  });
});
