import type { MockAppInstance } from '../src/app';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  bodyOf,
  Client,
  createTestApp,
  list,
  loginAs,
  statusOf,
  text,
} from './helpers';

/**
 * 冷读核对：六份域文档里「自定行为」中、前端真的读了并据此分支的字段。
 * 每一条都写明前端读它的位置；断言的是「前端那段判断在 mock 的应答上走到正确的分支」。
 */
const API = '/api/agentteams';
const PROJECT = `${API}/projects/proj-login`;

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

describe('能力探测：GET /api/agentteams/loops/status', () => {
  // 前端 lib/capability-probe.ts：`exists = status !== 404 && status !== 405`。
  // 源里没有这个 route 文件，登录后 Next 回 404 → loopsWrite=false。
  it('登录后 404 空 body（不是 501），不计入未实现清单', async () => {
    const reply = await admin.get(`${API}/loops/status/`);
    expect(reply.status).toBe(404);
    expect(reply.text).toBe('');
    const bare = await admin.get(`${API}/loops/status`);
    expect(bare.status).toBe(404);
    const report = await admin.get('/__mock/unimplemented');
    expect(at(report.body, 'count')).toBe(0);
  });

  it('未登录仍先被登录守卫拦下（401）；每个 Worker 的 loops/status 不受影响', async () => {
    const anonymous = new Client(mock.app);
    expect(await statusOf(anonymous.get(`${API}/loops/status/`))).toBe(401);
    const perWorker = await admin.get(
      `${API}/workers/alpha-lead/loops/status/?session_id=matrix:x`,
    );
    expect(perWorker.status).toBe(200);
  });
});

describe('文件区（Human）：新建文件夹的占位对象', () => {
  // 前端 lib/human-files-api.ts 的 makeDirectory 写 `<dir>/.keep`（「列表隐藏该标记对象」），
  // lib/files-model.ts 的「空目录」状态要求 entries 为空；客户端自己不过滤 .keep。
  const FILES = `${API}/humans/alice/files`;

  it('新建的文件夹：父目录里出现它，它自己的列表是空的（不是 404，也没有 .keep 这一行）', async () => {
    const alice = await loginAs(mock.app, 'alice');
    const created = await mock.app.request(`${FILES}/notes/2026/.keep`, {
      method: 'PUT',
      headers: {
        cookie: `at_dash_sess=${alice.cookie('at_dash_sess') ?? ''}`,
        'content-type': 'application/octet-stream',
      },
      body: new Uint8Array(),
    });
    expect(created.status).toBe(200);

    const root = await bodyOf(alice.get(`${FILES}/`));
    expect(list(root, 'entries').map((entry) => text(entry, 'name'))).toContain(
      'notes',
    );
    expect(await bodyOf(alice.get(`${FILES}/notes?list=1`))).toEqual({
      path: 'files/notes/',
      entries: [{ name: '2026', type: 'directory', size: 0 }],
    });
    expect(await bodyOf(alice.get(`${FILES}/notes/2026?list=1`))).toEqual({
      path: 'files/notes/2026/',
      entries: [],
    });
    // 种子里的空目录同理。
    expect(await bodyOf(alice.get(`${FILES}/empty-dir?list=1`))).toEqual({
      path: 'files/empty-dir/',
      entries: [],
    });
    // 递归平铺仍带占位对象（整目录删除 / 下载要拿到全部对象）。
    const flat = await bodyOf(alice.get(`${FILES}/notes?recursive=1`));
    expect(list(flat, 'entries').map((entry) => text(entry, 'path'))).toEqual([
      'files/notes/2026/.keep',
    ]);
  });
});

describe('项目事件流的顺序', () => {
  // 前端 lib/agentteams-projects-api.ts：「Page of events, oldest first (page 1 = the beginning)」。
  it('第 1 页是最早的事件；翻到最后一页才是最新的；跨页时间不回退', async () => {
    const first = await bodyOf(admin.get(`${PROJECT}/events/?limit=20`));
    const second = await bodyOf(
      admin.get(
        `${PROJECT}/events/?limit=20&cursor=${text(first, 'next_cursor')}`,
      ),
    );
    const all = [...list(first, 'events'), ...list(second, 'events')];
    expect(all).toHaveLength(36);
    expect(at(all[0], 'action')).toBe('create');
    const stamps = all.map((event) => Date.parse(text(event, 'ts')));
    expect(stamps).toEqual(stamps.toSorted((a, b) => a - b));

    // 新发生的事件追加在末尾，不会插到第 1 页前面。
    const cancelled = await admin.post(`${PROJECT}/tasks/t6/cancel/`, {
      body: { reason: 'x' },
    });
    expect(cancelled.status).toBe(200);
    const again = await bodyOf(admin.get(`${PROJECT}/events/?limit=20`));
    expect(list(again, 'events')).toEqual(list(first, 'events'));
    const tail = list(
      await bodyOf(admin.get(`${PROJECT}/events/?limit=20&cursor=20`)),
      'events',
    );
    expect(tail).toHaveLength(17);
    expect(at(tail.at(-1), 'action')).toBe('cancel');
  });
});

describe('workflow 的 values.task_count', () => {
  // 前端类型注释：「per normalized status, e.g. { pending: 2, delegated: 1 }」。
  it('键与 nodes[].status 是同一套归一化状态，逐项对得上', async () => {
    const body = await bodyOf(admin.get(`${PROJECT}/workflow/`));
    const byNode: Record<string, number> = {};
    for (const node of list(body, 'nodes')) {
      const status = text(node, 'status');
      byNode[status] = (byNode[status] ?? 0) + 1;
    }
    expect(at(body, 'values', 'task_count')).toEqual(byNode);
    expect(Object.keys(byNode).toSorted()).toEqual([
      'blocked',
      'completed',
      'delegated',
      'in-progress',
      'pending',
      'revision',
    ]);
  });
});

describe('调用链筛选项里的团队 label', () => {
  // 源 lib/tracing-access.ts：`label: team.teamName || team.name`。
  it('有显示名用显示名；显示名被清空时退回 name', async () => {
    const options = `${API}/traces/?options=resources`;
    const created = await admin.post(`${API}/teams/`, {
      body: {
        name: 'omega',
        teamName: 'Omega 团队',
        workerMembers: [{ name: 'scout', role: 'team_leader' }],
      },
    });
    expect(created.status).toBe(201);
    expect(list(await bodyOf(admin.get(options)), 'teams')).toEqual([
      { name: 'alpha', label: 'Alpha 团队' },
      { name: 'beta', label: 'Beta 团队' },
      { name: 'delta', label: 'Delta 实验组' },
      { name: 'gamma', label: 'Gamma 运维组' },
      { name: 'omega', label: 'Omega 团队' },
    ]);

    const patched = await admin.call('PATCH', '/__mock/state/resources', {
      body: { teams: { omega: { teamName: '' } } },
    });
    expect(patched.status).toBe(200);
    expect(at(await bodyOf(admin.get(options)), 'teams', 4)).toEqual({
      name: 'omega',
      label: 'omega',
    });
  });
});

describe('runtime-config 保存：顶层键浅合并', () => {
  // 前端 lib/qwenpaw-runtime-config-model.ts 先把嵌套对象在本地合并好再发，
  // 因为上游对提交的顶层键是整体替换。
  const RC = `${API}/workers/alpha-lead/runtime-config/`;

  it('前端的做法（读 → 本地合并嵌套对象 → 发整个顶层键）保存后子键齐全', async () => {
    const loaded = await admin.get(RC);
    const loop = at(loaded.body, 'loop') as Record<string, unknown>;
    const iteration = loop.iteration as Record<string, unknown>;
    const merged = {
      ...loop,
      iteration: { ...iteration, max_iterations: 77 },
    };
    const saved = await admin.put(RC, {
      body: { loop: merged },
      headers: { 'if-match': loaded.headers.get('etag') ?? '' },
    });
    expect(saved.status).toBe(200);
    const after = await bodyOf(admin.get(RC));
    expect(at(after, 'loop')).toEqual(merged);
    expect(at(after, 'loop', 'goal')).toEqual(loop.goal);
    expect(at(after, 'max_iters')).toBe(at(loaded.body, 'max_iters'));
  });

  it('只发嵌套对象的一部分：没带的子键丢掉（mock 不替客户端做深合并）', async () => {
    const saved = await admin.put(RC, {
      body: { loop: { iteration: { max_iterations: 5 } } },
      headers: { 'if-match': '"rev-1"' },
    });
    expect(saved.status).toBe(200);
    expect(at(saved.body, 'loop')).toEqual({
      iteration: { max_iterations: 5 },
    });
  });
});

describe('回显 Manager 的 config', () => {
  // 前端 manager-drawer-logic 的 managerConfigApplied：逐键 trim 后比较请求与回读，
  // 不相等就提示「配置未回读确认」。
  const KEYS = ['heartbeatInterval', 'workerIdleTimeout', 'notifyChannel'];

  function applied(requested: unknown, returned: unknown): boolean {
    return KEYS.every(
      (key) =>
        String(at(requested, key) ?? '').trim() ===
        String(at(returned, key) ?? '').trim(),
    );
  }

  it('清空其中两项再保存：回读与请求逐键相等（不会多出默认值）', async () => {
    const manager = `${API}/managers/default/`;
    const requested = {
      heartbeatInterval: '30m',
      workerIdleTimeout: '',
      notifyChannel: '',
    };
    const saved = await admin.put(manager, { body: { config: requested } });
    expect(saved.status).toBe(200);
    const returned = at(await bodyOf(admin.get(manager)), 'config');
    expect(returned).toEqual({ heartbeatInterval: '30m' });
    expect(applied(requested, returned)).toBe(true);

    // 三项都填：原样回来。
    const full = {
      heartbeatInterval: '5m',
      workerIdleTimeout: '60m',
      notifyChannel: 'ops-room',
    };
    await admin.put(manager, { body: { config: full } });
    const echoed = at(await bodyOf(admin.get(manager)), 'config');
    expect(echoed).toEqual(full);
    expect(applied(full, echoed)).toBe(true);
  });

  it('缺省种子的 default Manager 仍回显三项默认值', async () => {
    expect(
      at(await bodyOf(admin.get(`${API}/managers/default/`)), 'config'),
    ).toEqual({
      heartbeatInterval: '15m',
      workerIdleTimeout: '720m',
      notifyChannel: 'admin-dm',
    });
  });
});

describe('可观测连接测试回的 projectId', () => {
  // 源设置弹窗：草稿是 langfuse 且 projectId 为空时，用应答里的 projectId 回填。
  const OBSERVABILITY = `${API}/observability/`;

  it('草稿的 projectId 为空：回已保存配置的项目 id，而不是空串', async () => {
    const reply = await admin.post(OBSERVABILITY, {
      body: {
        action: 'test',
        settings: { backend: 'langfuse', projectId: '' },
      },
    });
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'projectId')).toBe('p-1');
  });

  it('草稿与已保存配置都没有 projectId：回一个非空的兜底 id', async () => {
    const patched = await admin.call('PATCH', '/__mock/state/governance', {
      body: { observability: { config: { projectId: '' } } },
    });
    expect(patched.status).toBe(200);
    const reply = await admin.post(OBSERVABILITY, {
      body: { action: 'test', settings: { projectId: '' } },
    });
    expect(at(reply.body, 'projectId')).toBe('p-mock');
    // 试连不改已保存的配置。
    expect(mock.ctx.state.governance.observability.config.projectId).toBe('');
  });
});

describe('调用链详情的分项计价', () => {
  // 源 tracing-section：每个模型调用都要 `calculatedTotalCost != null` 且 `costDetails` 非空，
  // 费用才显示金额，否则显示「未计价」。
  function priced(detail: unknown): boolean {
    const calls = list(detail, 'observations').filter(
      (item) => at(item, 'type') === 'GENERATION',
    );
    return (
      calls.length > 0 &&
      calls.every(
        (item) =>
          at(item, 'calculatedTotalCost') !== null &&
          at(item, 'calculatedTotalCost') !== undefined &&
          Object.keys((at(item, 'costDetails') ?? {}) as object).length > 0,
      )
    );
  }

  it('tr-0001 / tr-0003 走「已计价」分支，分项之和等于总价；tr-0002 走「未计价」', async () => {
    const first = await bodyOf(admin.get(`${API}/traces/tr-0001/`));
    expect(priced(first)).toBe(true);
    expect(at(first, 'observations', 1, 'costDetails')).toEqual({
      input: 0.0091,
      output: 0.0092,
      total: 0.0183,
    });
    expect(at(first, 'totalCost')).toBe(0.0183);
    expect(priced(await bodyOf(admin.get(`${API}/traces/tr-0003/`)))).toBe(
      true,
    );
    expect(priced(await bodyOf(admin.get(`${API}/traces/tr-0002/`)))).toBe(
      false,
    );
  });
});

describe('跨源直连时能读到渠道保存的持久化标记', () => {
  // 源 worker-channels-panel 读 `x-agentteams-minio-persisted` 响应头；
  // 跨源时浏览器只放行 Access-Control-Expose-Headers 里列出的头。
  it('跨域暴露头里有 x-agentteams-minio-persisted', async () => {
    const saved = await admin.put(`${API}/workers/alpha-lead/channels/qq/`, {
      body: { enabled: true, app_id: '1' },
      headers: { origin: 'http://localhost:5173' },
    });
    expect(saved.status).toBe(200);
    expect(saved.headers.get('x-agentteams-minio-persisted')).toBe('true');
    const exposed = (saved.headers.get('access-control-expose-headers') ?? '')
      .split(',')
      .map((name) => name.trim().toLowerCase());
    expect(exposed).toContain('x-agentteams-minio-persisted');
    expect(exposed).toContain('etag');
  });
});
