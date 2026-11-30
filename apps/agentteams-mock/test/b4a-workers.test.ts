import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  bodyOf,
  createTestApp,
  list,
  loginAs,
  mxid,
  roomId,
  sleep,
  statusOf,
  text,
  waitFor,
} from './helpers';

const WORKERS = '/api/agentteams/workers/';
const worker = (name: string, action = ''): string =>
  action === ''
    ? `/api/agentteams/workers/${name}/`
    : `/api/agentteams/workers/${name}/${action}/`;

const PROXY_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';
const SEED_NAMES = [
  'alpha-lead',
  'coder',
  'reviewer',
  'tester',
  'beta-lead',
  'gamma-lead',
  'deployer',
  'delta-lead',
  'night-owl',
  'legacy-bot',
  'newbie',
  'scout',
];
const CONTROLLER_DOWN = {
  error: '后端地址全部不可达 (all 1 backend address(es) unreachable)',
  details: [
    { url: 'http://agentteams-controller:8090', error: 'fetch failed' },
  ],
};

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

function denied(level: number, action: string, name: string) {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "${action}" 操作`,
    action,
    resourceType: 'worker',
    resourceName: name,
  };
}

async function control(path: string, body: unknown): Promise<void> {
  const reply = await admin.post(path, { body });
  expect(reply.status).toBe(200);
}

async function patchResources(body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/resources', { body });
  expect(reply.status).toBe(200);
}

const advance = (ms: number): Promise<void> =>
  control('/__mock/clock', { advance_ms: ms });

async function names(client: Client = admin, suffix = ''): Promise<string[]> {
  const body = await bodyOf(client.get(`${WORKERS}${suffix}`));
  return list(body, 'workers').map((row) => text(row, 'name'));
}

async function phaseOf(name: string): Promise<string> {
  return text(await bodyOf(admin.get(worker(name))), 'phase');
}

async function clusterWorkers(): Promise<unknown> {
  return at(
    await bodyOf(admin.get('/api/agentteams/cluster-status/')),
    'totalWorkers',
  );
}

function auditDetails(): string[] {
  return mock.ctx.state.governance.audit.events
    .filter((event) => !event.id.startsWith('audit-seed-'))
    .map((event) => `${event.action} | ${event.details}`);
}

describe('workers：列表与详情（03 §3）', () => {
  it('列表：12 个种子 Worker、total、代理防缓存头；team 过滤', async () => {
    const reply = await admin.get(WORKERS);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.headers.get('pragma')).toBe('no-cache');
    expect(reply.headers.get('expires')).toBe('0');
    expect(at(reply.body, 'total')).toBe(12);
    expect(list(reply.body, 'workers').map((row) => text(row, 'name'))).toEqual(
      SEED_NAMES,
    );

    expect(await names(admin, '?team=alpha')).toEqual([
      'alpha-lead',
      'coder',
      'reviewer',
      'tester',
    ]);
    expect(await bodyOf(admin.get(`${WORKERS}?team=nope`))).toEqual({
      workers: [],
      total: 0,
    });
  });

  it('种子覆盖各 phase / runtime 分支，目录内的行沿用 SEED_DIRECTORY 的 MXID 与房间', async () => {
    const rows = list(await bodyOf(admin.get(WORKERS)), 'workers');
    const pick = (name: string): unknown =>
      rows.find((row) => text(row, 'name') === name);
    expect(
      Object.fromEntries(
        rows.map((row) => [text(row, 'name'), text(row, 'phase')]),
      ),
    ).toEqual({
      'alpha-lead': 'Running',
      coder: 'Ready',
      reviewer: 'Sleeping',
      tester: 'Running',
      'beta-lead': 'Running',
      'gamma-lead': 'Running',
      deployer: 'Failed',
      'delta-lead': 'Updating',
      'night-owl': 'Sleeping',
      'legacy-bot': 'Stopped',
      newbie: 'Pending',
      scout: 'Running',
    });
    expect(pick('alpha-lead')).toMatchObject({
      runtime: 'qwenpaw',
      team: 'alpha',
      role: 'team_leader',
      matrixUserID: mxid('alpha-lead'),
      modelProvider: 'qwen',
      agentStatus: 'running',
      runningTaskCount: 1,
      exposedPorts: [
        { port: 3000, domain: 'alpha-lead-3000.local.agentteams.io' },
      ],
    });
    expect(pick('coder')).toMatchObject({
      matrixUserID: mxid('coder'),
      roomID: roomId('coder'),
    });
    expect(pick('tester')).toMatchObject({ runtime: 'hermes', team: 'alpha' });
    expect(pick('deployer')).toMatchObject({
      containerState: 'dead',
      version: '',
      team: 'gamma',
    });
    expect(text(pick('deployer'), 'message').split('\n')).toHaveLength(3);
    // 旧 Controller 的行：容器不受管、没有 env、没有任务态字段。
    expect(pick('legacy-bot')).toMatchObject({
      containerManaged: false,
      envEditable: false,
      team: '',
      role: '',
    });
    expect(at(pick('legacy-bot'), 'env')).toBeUndefined();
    expect(at(pick('newbie'), 'agentStatus')).toBeUndefined();
    expect(pick('scout')).toMatchObject({ runtime: 'openhuman', roomID: '' });
  });

  it('详情：命中返回整行，未知名字 404 { message }', async () => {
    const reply = await admin.get(worker('coder'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.body).toMatchObject({
      name: 'coder',
      phase: 'Ready',
      state: 'Running',
      runtime: 'openclaw',
      image: 'agentteams/openclaw-worker:1.4.1',
      version: '1.4.1',
    });

    const missing = await admin.get(worker('ghost'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'worker not found' });
  });

  it('fields 投影：spec / status / 两者；非法值 400', async () => {
    const spec = list(
      await bodyOf(admin.get(`${WORKERS}?fields=spec`)),
      'workers',
    )[0];
    expect(at(spec, 'model')).toBe('qwen3-coder-plus');
    expect(at(spec, 'phase')).toBeUndefined();

    const status = list(
      await bodyOf(admin.get(`${WORKERS}?fields=status`)),
      'workers',
    )[0];
    expect(at(status, 'phase')).toBe('Running');
    expect(at(status, 'model')).toBeUndefined();
    expect(at(status, 'name')).toBe('alpha-lead');

    const both = list(
      await bodyOf(admin.get(`${WORKERS}?fields=spec,status`)),
      'workers',
    )[0];
    expect(at(both, 'model')).toBe('qwen3-coder-plus');
    expect(at(both, 'phase')).toBe('Running');

    const bad = await admin.get(`${WORKERS}?fields=bogus`);
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ message: 'invalid fields parameter: bogus' });
  });

  it('fields=spec 的条件读：ETag 带调用方作用域，命中 304，spec 变了就失效', async () => {
    const first = await admin.get(`${WORKERS}?fields=spec`);
    const etag = first.headers.get('etag') ?? '';
    expect(etag).toMatch(/^W\/"[a-f0-9]{32}\.[\w-]+"$/);
    // 源写的是 `Authorization, Cookie`；`Origin` 是 mock 的 CORS 中间件追加的。
    expect(first.headers.get('vary')).toMatch(/^Authorization, Cookie\b/);

    const cached = await admin.get(`${WORKERS}?fields=spec`, {
      headers: { 'if-none-match': etag },
    });
    expect(cached.status).toBe(304);
    expect(cached.text).toBe('');
    expect(cached.headers.get('etag')).toBe(etag);
    expect(cached.headers.get('cache-control')).toBe('private, no-store');

    // 别人的 ETag 不能复用（作用域含用户名与等级）。
    const alice = await loginAs(mock.app, 'alice');
    const foreign = await alice.get(`${WORKERS}?fields=spec`, {
      headers: { 'if-none-match': etag },
    });
    expect(foreign.status).toBe(200);
    expect(foreign.headers.get('etag')).not.toBe(etag);

    // 全量读不带 ETag。
    const full = await admin.get(WORKERS);
    expect(full.headers.get('etag')).toBeNull();

    expect(
      await statusOf(
        admin.put(worker('coder'), { body: { model: 'glm-5.2' } }),
      ),
    ).toBe(200);
    const fresh = await admin.get(`${WORKERS}?fields=spec`, {
      headers: { 'if-none-match': etag },
    });
    expect(fresh.status).toBe(200);
    expect(fresh.headers.get('etag')).not.toBe(etag);
  });

  it('env 只给 3 级看：2 级 / 1 级的列表与详情都去掉 env 且 envEditable=false', async () => {
    const full = await bodyOf(admin.get(worker('alpha-lead')));
    expect(at(full, 'env')).toEqual({
      HTTP_PROXY: 'http://proxy.internal:3128',
      FEATURE_FLAG: 'on',
    });
    expect(at(full, 'envEditable')).toBe(true);

    for (const username of ['alice', 'observer']) {
      const client = await loginAs(mock.app, username);
      const detail = await bodyOf(client.get(worker('alpha-lead')));
      expect(at(detail, 'env')).toBeUndefined();
      expect(at(detail, 'envEditable')).toBe(false);
      const row = list(await bodyOf(client.get(WORKERS)), 'workers')[0];
      expect(at(row, 'env')).toBeUndefined();
      expect(at(row, 'envEditable')).toBe(false);
    }
  });

  it('未登录 401；Controller 不可达时列表 / 详情 / 写操作都是源的 502 体', async () => {
    const anonymous = await mock.app.request(WORKERS);
    expect(anonymous.status).toBe(401);

    await control('/__mock/deployment', { controllerHealthy: false });
    for (const pending of [
      admin.get(WORKERS),
      admin.get(worker('coder')),
      admin.post(WORKERS, { body: { name: 'fresh-one', runtime: 'openclaw' } }),
      admin.put(worker('coder'), { body: { model: 'x' } }),
      admin.delete(worker('scout')),
      admin.post(worker('night-owl', 'wake')),
      admin.post(worker('scout', 'sleep')),
      admin.post(worker('night-owl', 'ensure-ready')),
    ]) {
      const reply = await pending;
      expect(reply.status).toBe(502);
      expect(reply.body).toEqual(CONTROLLER_DOWN);
    }
    expect(mock.ctx.state.resources.workers.scout?.phase).toBe('Running');
  });

  it('seed=empty：空集合；PATCH 成数组的主表会被修回按名字索引的行', async () => {
    await control('/__mock/reset', { seed: 'empty' });
    expect(await bodyOf(admin.get(WORKERS))).toEqual({ workers: [], total: 0 });

    await patchResources({ workers: [{ name: 'a' }, { name: 'b', team: 7 }] });
    const reply = await admin.get(WORKERS);
    expect(at(reply.body, 'total')).toBe(2);
    expect(list(reply.body, 'workers')[1]).toMatchObject({
      name: 'b',
      phase: 'Running',
      runtime: 'openclaw',
      team: '',
      matrixUserID: mxid('b'),
    });
    expect(await statusOf(admin.post(worker('a', 'sleep')))).toBe(200);
  });
});

describe('workers：创建（POST /workers）', () => {
  it('201 → Pending，随后各处可见；到点转 Running；广播 worker.created', async () => {
    const created: unknown[] = [];
    mock.ctx.events.on('worker.created', (payload) => created.push(payload));

    const reply = await admin.post(WORKERS, {
      body: {
        name: 'fresh-one',
        runtime: 'hermes',
        model: 'qwen3-max',
        soul: '# SOUL',
        skills: ['coding-cli', 7],
        mcpServers: [{ name: 'ctx7', url: 'http://mcp', transport: 'http' }],
        llmMaxRetries: '3',
        env: { DEBUG: '1' },
      },
    });
    expect(reply.status).toBe(201);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.body).toMatchObject({
      name: 'fresh-one',
      phase: 'Pending',
      state: 'Running',
      runtime: 'hermes',
      image: 'agentteams/hermes-worker:1.4.1',
      version: '1.4.1',
      containerState: 'created',
      matrixUserID: mxid('fresh-one'),
      roomID: roomId('fresh-one'),
      team: '',
      role: '',
      skills: ['coding-cli'],
      mcpServers: [{ name: 'ctx7', url: 'http://mcp', transport: 'http' }],
      llmMaxRetries: '3',
      env: { DEBUG: '1' },
      envEditable: true,
      stateStartedAt: '2026-01-15T08:00:00.000Z',
    });
    // SOUL 只写不回读。
    expect(at(reply.body, 'soul')).toBeUndefined();
    expect(mock.ctx.state.resources.souls['fresh-one']).toBe('# SOUL');
    expect(created).toEqual([{ name: 'fresh-one', runtime: 'hermes' }]);

    expect(await names()).toEqual([...SEED_NAMES, 'fresh-one']);
    expect(await phaseOf('fresh-one')).toBe('Pending');
    expect(await clusterWorkers()).toBe(13);

    await advance(3999);
    expect(await phaseOf('fresh-one')).toBe('Pending');
    await advance(1);
    expect(await bodyOf(admin.get(worker('fresh-one')))).toMatchObject({
      phase: 'Running',
      containerState: 'running',
    });
  });

  it('期望状态 Sleeping：创建窗口过后直接落到 Sleeping', async () => {
    await patchResources({ timing: { createMs: 10 } });
    const reply = await admin.post(WORKERS, {
      body: { name: 'sleepy', runtime: 'openclaw', state: 'Sleeping' },
    });
    expect(reply.status).toBe(201);
    expect(at(reply.body, 'phase')).toBe('Pending');
    // 不拨时钟：受管定时器按真实时间到点。
    await waitFor(
      () => mock.ctx.state.resources.workers.sleepy?.phase === 'Sleeping',
    );
    expect(await bodyOf(admin.get(worker('sleepy')))).toMatchObject({
      phase: 'Sleeping',
      state: 'Sleeping',
      containerState: 'exited',
    });
  });

  it('请求体校验：逐条 400 / 409，均不落库', async () => {
    const cases: [unknown, number, string][] = [
      ['not json', 400, 'invalid request body'],
      [{ runtime: 'openclaw' }, 400, 'name is required'],
      [{ name: 'fresh-one' }, 400, 'runtime is required'],
      [{ name: '-bad', runtime: 'openclaw' }, 400, 'invalid worker name: -bad'],
      [
        { name: 'ab', runtime: 'openclaw' },
        400,
        'failed to provision worker ab: access key length should be between 3 and 20',
      ],
      [
        { name: 'a-very-long-worker-name', runtime: 'openclaw' },
        400,
        'failed to provision worker a-very-long-worker-name: access key length should be between 3 and 20',
      ],
      [
        { name: 'fresh-one', runtime: 'openclaw', state: 'Paused' },
        400,
        'state must be Running, Sleeping or Stopped',
      ],
      [
        { name: 'coder', runtime: 'openclaw' },
        409,
        'worker coder already exists',
      ],
    ];
    for (const [body, status, message] of cases) {
      const reply = await admin.post(WORKERS, { body });
      expect(reply.status).toBe(status);
      expect(reply.body).toEqual({ message });
    }
    expect(await names()).toEqual(SEED_NAMES);
  });

  it('权限：带 env 的非 3 级请求先撞 env 门；其余按等级 403', async () => {
    const alice = await loginAs(mock.app, 'alice');
    const observer = await loginAs(mock.app, 'observer');
    const body = { name: 'fresh-one', runtime: 'openclaw' };

    const gated = await alice.post(WORKERS, { body: { ...body, env: {} } });
    expect(gated.status).toBe(403);
    expect(gated.body).toEqual({ error: '环境变量仅允许管理员修改' });

    const second = await alice.post(WORKERS, { body });
    expect(second.status).toBe(403);
    expect(second.body).toEqual(denied(2, 'create', '*'));

    const first = await observer.post(WORKERS, { body });
    expect(first.status).toBe(403);
    expect(first.body).toEqual(denied(1, 'create', '*'));

    expect(await names()).toEqual(SEED_NAMES);
  });
});

describe('workers：更新（PUT /workers/:name）', () => {
  it('合并写入：缺省键不动，空串清除 modelProvider 与 llm*，数组整体替换，SOUL 只写', async () => {
    const reply = await admin.put(worker('alpha-lead'), {
      body: {
        model: 'glm-5.2',
        modelProvider: '',
        llmMaxRetries: '',
        llmMaxQpm: '60',
        skills: ['web-research'],
        mcpServers: [],
        agents: '# AGENTS v2',
        env: { ONLY: 'this' },
        soul: '# NEW SOUL',
      },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      name: 'alpha-lead',
      model: 'glm-5.2',
      runtime: 'qwenpaw',
      team: 'alpha',
      phase: 'Running',
      llmMaxQpm: '60',
      skills: ['web-research'],
      mcpServers: [],
      agents: '# AGENTS v2',
      env: { ONLY: 'this' },
    });
    expect(at(reply.body, 'modelProvider')).toBeUndefined();
    expect(at(reply.body, 'llmMaxRetries')).toBeUndefined();
    expect(at(reply.body, 'soul')).toBeUndefined();
    expect(mock.ctx.state.resources.souls['alpha-lead']).toBe('# NEW SOUL');

    // 后续读一致。
    expect(await bodyOf(admin.get(worker('alpha-lead')))).toEqual(reply.body);
    const row = list(await bodyOf(admin.get(WORKERS)), 'workers')[0];
    expect(row).toEqual(reply.body);
  });

  it('改期望状态等价 sleep / wake；非法 state 400', async () => {
    const slept = await admin.put(worker('scout'), {
      body: { state: 'Stopped' },
    });
    expect(slept.body).toMatchObject({
      state: 'Stopped',
      phase: 'Stopped',
      containerState: 'exited',
    });

    const woken = await admin.put(worker('scout'), {
      body: { state: 'Running' },
    });
    expect(woken.body).toMatchObject({ state: 'Running', phase: 'Pending' });
    await advance(4000);
    expect(await phaseOf('scout')).toBe('Running');

    const bad = await admin.put(worker('scout'), { body: { state: 'Nope' } });
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({
      message: 'state must be Running, Sleeping or Stopped',
    });
  });

  it('运行中的 Worker 换镜像：Updating → 到点 Running，version 跟着镜像 tag', async () => {
    const reply = await admin.put(worker('coder'), {
      body: { image: 'agentteams/openclaw-worker:1.5.0' },
    });
    expect(reply.body).toMatchObject({
      phase: 'Updating',
      containerState: 'restarting',
      image: 'agentteams/openclaw-worker:1.5.0',
      version: '1.4.1',
    });
    await advance(4000);
    expect(await bodyOf(admin.get(worker('coder')))).toMatchObject({
      phase: 'Running',
      containerState: 'running',
      version: '1.5.0',
    });
  });

  it('换 runtime 不带镜像 → 该 runtime 的默认镜像；休眠中的 Worker 不进 Updating', async () => {
    const running = await admin.put(worker('tester'), {
      body: { runtime: 'copaw' },
    });
    expect(running.body).toMatchObject({
      runtime: 'copaw',
      image: 'agentteams/copaw-worker:1.4.1',
      phase: 'Updating',
    });

    const sleeping = await admin.put(worker('night-owl'), {
      body: { image: 'agentteams/qwenpaw-worker:2.0.0' },
    });
    expect(sleeping.body).toMatchObject({
      phase: 'Sleeping',
      image: 'agentteams/qwenpaw-worker:2.0.0',
      version: '2.0.0',
    });
  });

  it('404 / 请求体 400 / 权限 403（env 门在前）', async () => {
    const missing = await admin.put(worker('ghost'), { body: { model: 'x' } });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'worker not found' });

    const invalid = await admin.put(worker('coder'), { body: 'oops' });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ message: 'invalid request body' });

    const alice = await loginAs(mock.app, 'alice');
    const gated = await alice.put(worker('coder'), { body: { env: {} } });
    expect(gated.status).toBe(403);
    expect(gated.body).toEqual({ error: '环境变量仅允许管理员修改' });
    const refused = await alice.put(worker('coder'), { body: { model: 'x' } });
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual(denied(2, 'update', 'coder'));
    expect(await bodyOf(admin.get(worker('coder')))).toMatchObject({
      model: 'qwen3-max',
    });
  });
});

describe('workers：删除（DELETE /workers/:name）', () => {
  it('团队成员删不掉：409，行原样保留', async () => {
    const reply = await admin.delete(worker('coder'));
    expect(reply.status).toBe(409);
    expect(reply.body).toEqual({
      message:
        'worker coder is a member of team alpha; remove it from the team first',
    });
    expect(await names()).toEqual(SEED_NAMES);
  });

  it('204 空体 → 删除窗口内仍可见、不可改 → 到点各处消失并广播 worker.deleted', async () => {
    const deleted: unknown[] = [];
    mock.ctx.events.on('worker.deleted', (payload) => deleted.push(payload));

    const reply = await admin.delete(worker('night-owl'));
    expect(reply.status).toBe(204);
    expect(reply.text).toBe('');
    expect(reply.headers.get('cache-control')).toBeNull();

    // 窗口内：还在列表里；重复删除幂等；写操作 409。
    expect(await names()).toContain('night-owl');
    expect(await statusOf(admin.delete(worker('night-owl')))).toBe(204);
    for (const pending of [
      admin.put(worker('night-owl'), { body: { model: 'x' } }),
      admin.post(worker('night-owl', 'wake')),
      admin.post(worker('night-owl', 'sleep')),
      admin.post(worker('night-owl', 'ensure-ready')),
    ]) {
      const refused = await pending;
      expect(refused.status).toBe(409);
      expect(refused.body).toEqual({
        message: 'worker night-owl is being deleted',
      });
    }
    expect(deleted).toEqual([]);

    await advance(3000);
    expect(await names()).not.toContain('night-owl');
    expect(await statusOf(admin.get(worker('night-owl')))).toBe(404);
    expect(await clusterWorkers()).toBe(11);
    expect(deleted).toEqual([{ name: 'night-owl', roomID: '' }]);
    expect(mock.ctx.state.resources.souls['night-owl']).toBeUndefined();
    // 名字可以重新使用。
    expect(
      await statusOf(
        admin.post(WORKERS, {
          body: { name: 'night-owl', runtime: 'openclaw' },
        }),
      ),
    ).toBe(201);
  });

  it('不拨时钟也会到点消失（受管定时器）；404 与权限 403', async () => {
    await patchResources({ timing: { deleteMs: 10 } });
    expect(await statusOf(admin.delete(worker('scout')))).toBe(204);
    await waitFor(() => mock.ctx.state.resources.workers.scout === undefined);
    expect(await names()).not.toContain('scout');

    const missing = await admin.delete(worker('ghost'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'worker not found' });

    const alice = await loginAs(mock.app, 'alice');
    const refused = await alice.delete(worker('night-owl'));
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual(denied(2, 'delete', 'night-owl'));
    expect(await names()).toContain('night-owl');
  });
});

describe('workers：wake / sleep / ensure-ready', () => {
  it('wake：Sleeping → Pending → Running；运行中幂等；Failed 粘住', async () => {
    const reply = await admin.post(worker('night-owl', 'wake'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.body).toEqual({ name: 'night-owl', phase: 'Pending' });
    expect(await bodyOf(admin.get(worker('night-owl')))).toMatchObject({
      phase: 'Pending',
      state: 'Running',
      containerState: 'created',
    });
    await advance(4000);
    expect(await phaseOf('night-owl')).toBe('Running');

    expect(await bodyOf(admin.post(worker('scout', 'wake')))).toEqual({
      name: 'scout',
      phase: 'Running',
    });
    expect(await bodyOf(admin.post(worker('deployer', 'wake')))).toEqual({
      name: 'deployer',
      phase: 'Failed',
    });
  });

  it('sleep：立即 Sleeping，并取消还没到点的唤醒', async () => {
    expect(await bodyOf(admin.post(worker('scout', 'sleep')))).toEqual({
      name: 'scout',
      phase: 'Sleeping',
    });
    expect(await bodyOf(admin.get(worker('scout')))).toMatchObject({
      phase: 'Sleeping',
      state: 'Sleeping',
      containerState: 'exited',
      agentStatus: 'idle',
      runningTaskCount: 0,
    });

    await admin.post(worker('scout', 'wake'));
    await admin.post(worker('scout', 'sleep'));
    await advance(10_000);
    expect(await phaseOf('scout')).toBe('Sleeping');

    // Failed 不会被 sleep 改写。
    expect(await bodyOf(admin.post(worker('deployer', 'sleep')))).toEqual({
      name: 'deployer',
      phase: 'Failed',
    });
  });

  it('ensure-ready：等价 wake；旧 Controller 开关打开后 404', async () => {
    expect(
      await bodyOf(admin.post(worker('legacy-bot', 'ensure-ready'))),
    ).toEqual({ name: 'legacy-bot', phase: 'Pending' });

    await patchResources({ toggles: { ensureReadyUnsupported: true } });
    const reply = await admin.post(worker('night-owl', 'ensure-ready'));
    expect(reply.status).toBe(404);
    expect(reply.body).toEqual({ message: '404 page not found' });
    expect(await phaseOf('night-owl')).toBe('Sleeping');
  });

  it('未知 Worker 404；2 级可操作，1 级 403', async () => {
    for (const action of ['wake', 'sleep', 'ensure-ready']) {
      const missing = await admin.post(worker('ghost', action));
      expect(missing.status).toBe(404);
      expect(missing.body).toEqual({ message: 'worker not found' });
    }

    const alice = await loginAs(mock.app, 'alice');
    expect(await statusOf(alice.post(worker('night-owl', 'wake')))).toBe(200);
    expect(await statusOf(alice.post(worker('scout', 'sleep')))).toBe(200);
    expect(await statusOf(alice.post(worker('reviewer', 'ensure-ready')))).toBe(
      200,
    );

    const observer = await loginAs(mock.app, 'observer');
    for (const action of ['wake', 'sleep', 'ensure-ready']) {
      const refused = await observer.post(worker('tester', action));
      expect(refused.status).toBe(403);
      expect(refused.body).toEqual(denied(1, action, 'tester'));
    }
    expect(await phaseOf('tester')).toBe('Running');
  });
});

describe('workers：restart（BFF 本地编排）', () => {
  beforeEach(async () => {
    await patchResources({ timing: { restartMs: 5 } });
  });

  it('成功：200，Worker 回到 Running，version 对齐镜像 tag', async () => {
    await admin.put(worker('night-owl'), {
      body: { image: 'agentteams/qwenpaw-worker:2.0.0' },
    });
    const reply = await admin.post(worker('night-owl', 'restart'));
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      success: true,
      note: 'Worker 已重启并确认就绪',
      phase: 'Running',
    });
    expect(await bodyOf(admin.get(worker('night-owl')))).toMatchObject({
      phase: 'Running',
      state: 'Running',
      containerState: 'running',
      version: '2.0.0',
    });
  });

  it('名字校验在权限之前；权限按 wake 判（2 级可用，1 级 403）', async () => {
    const observer = await loginAs(mock.app, 'observer');
    const invalid = await observer.post(worker('bad%20name', 'restart'));
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ error: '非法 Worker 名' });

    const refused = await observer.post(worker('coder', 'restart'));
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual(denied(1, 'wake', 'coder'));

    const alice = await loginAs(mock.app, 'alice');
    expect(await statusOf(alice.post(worker('coder', 'restart')))).toBe(200);
  });

  it('失败出口：仍 Failed / Worker 不存在 / Controller 不可达，都是 502', async () => {
    const failed = await admin.post(worker('deployer', 'restart'));
    expect(failed.status).toBe(502);
    expect(failed.body).toEqual({
      error: 'Worker 重启后仍未就绪 (phase=Failed)',
      phase: 'Failed',
    });

    const missing = await admin.post(worker('ghost', 'restart'));
    expect(missing.status).toBe(502);
    expect(missing.body).toEqual({
      error:
        '重启后未能唤醒 Worker: wake 失败 HTTP 404; ensure-ready: ensure-ready 失败 HTTP 404; final-wake: wake 失败 HTTP 404',
      phase: null,
    });

    await control('/__mock/deployment', { controllerHealthy: false });
    const down = await admin.post(worker('coder', 'restart'));
    expect(down.status).toBe(502);
    expect(down.body).toEqual({
      error:
        '重启后未能唤醒 Worker: wake 失败 HTTP 502; ensure-ready: ensure-ready 失败 HTTP 502; final-wake: wake 失败 HTTP 502',
      phase: null,
    });
  });

  it('等待期间 reset：挂起的请求被放行并回 502，不留定时器', async () => {
    await patchResources({ timing: { restartMs: 60_000 } });
    const pending = admin.post(worker('coder', 'restart'));
    await sleep(20);
    mock.ctx.reset();
    const reply = await pending;
    expect(reply.status).toBe(502);
    expect(reply.body).toEqual({ error: 'Worker 重启失败', phase: null });
  });
});

describe('workers：外部 Higress 模式的模型别名守卫', () => {
  beforeEach(async () => {
    await control('/__mock/deployment', { higressAdapterMode: 'external' });
  });

  it('创建 / 更新：带 modelProvider 409；别名没有可用绑定 409；可用别名放行', async () => {
    const legacy = await admin.post(WORKERS, {
      body: { name: 'fresh-one', runtime: 'openclaw', modelProvider: 'qwen' },
    });
    expect(legacy.status).toBe(409);
    expect(legacy.body).toEqual({
      error:
        'External Higress mode uses the request model alias. Remove modelProvider and configure the model alias on an available Higress AI Route.',
    });

    const unbound = await admin.put(worker('coder'), {
      body: { model: 'no-such-alias' },
    });
    expect(unbound.status).toBe(409);
    expect(unbound.body).toEqual({
      error:
        'Request model alias "no-such-alias" has no available external Higress binding',
    });
    expect(await bodyOf(admin.get(worker('coder')))).toMatchObject({
      model: 'qwen3-max',
    });

    expect(
      await statusOf(
        admin.post(WORKERS, {
          body: { name: 'fresh-one', runtime: 'openclaw', model: 'gpt-4o' },
        }),
      ),
    ).toBe(201);
    // 不带 model 的更新不查别名。
    expect(
      await statusOf(admin.put(worker('coder'), { body: { agents: 'x' } })),
    ).toBe(200);
  });

  it('wake / ensure-ready：读不到 Worker 503；遗留 modelProvider 409；没有别名 409；可用别名放行', async () => {
    const unreadable = await admin.post(worker('ghost', 'wake'));
    expect(unreadable.status).toBe(503);
    expect(unreadable.body).toEqual({
      error:
        'Worker model alias could not be read before external runtime startup',
    });

    const legacy = await admin.post(worker('alpha-lead', 'ensure-ready'));
    expect(legacy.status).toBe(409);
    expect(legacy.body).toEqual({
      error:
        'This Worker still references modelProvider. Remove the legacy modelProvider and configure its request model alias on an available Higress AI Route.',
    });

    const unbound = await admin.post(worker('night-owl', 'wake'));
    expect(unbound.status).toBe(409);
    expect(unbound.body).toEqual({
      error:
        'Request model alias "qwen3-coder-plus" has no available external Higress binding',
    });
    expect(await phaseOf('night-owl')).toBe('Sleeping');

    mock.ctx.state.resources.workers['night-owl'] = {
      ...mock.ctx.state.resources.workers.scout,
      name: 'night-owl',
      phase: 'Sleeping',
      state: 'Sleeping',
      model: '',
    } as (typeof mock.ctx.state.resources.workers)[string];
    const empty = await admin.post(worker('night-owl', 'wake'));
    expect(empty.status).toBe(409);
    expect(empty.body).toEqual({
      error:
        'Worker requires a request model alias before external runtime startup',
    });

    await admin.call('PATCH', '/__mock/state/resources', {
      body: { workers: { 'night-owl': { model: 'gpt-4o' } } },
    });
    expect(await bodyOf(admin.post(worker('night-owl', 'wake')))).toEqual({
      name: 'night-owl',
      phase: 'Pending',
    });
  });
});

describe('workers：代理审计', () => {
  it('到达上游的写请求各记一条；env 门 / 守卫拦下的不记；restart 按编排的三步各记一条', async () => {
    await patchResources({ timing: { restartMs: 5 } });
    await admin.post(WORKERS, {
      body: { name: 'fresh-one', runtime: 'openclaw' },
    });
    await admin.post(WORKERS, { body: { runtime: 'openclaw' } });
    await admin.put(worker('fresh-one'), { body: { model: 'glm-5.2' } });
    await admin.post(worker('fresh-one', 'sleep'));
    await admin.post(worker('fresh-one', 'wake'));
    await admin.post(worker('fresh-one', 'restart'));
    await admin.delete(worker('fresh-one'));
    expect(auditDetails()).toEqual([
      'create | POST /api/v1/workers → upstream 201',
      'create | POST /api/v1/workers → upstream 400',
      'update | PUT /api/v1/workers/fresh-one → upstream 200',
      'sleep | POST /api/v1/workers/fresh-one/sleep → upstream 200',
      'wake | POST /api/v1/workers/fresh-one/wake → upstream 200',
      // restart 路由自己不记，但它编排的三步各是一次代理调用，各记一条。
      'sleep | POST /api/v1/workers/fresh-one/sleep → upstream 200',
      'wake | POST /api/v1/workers/fresh-one/wake → upstream 200',
      'ensure-ready | POST /api/v1/workers/fresh-one/ensure-ready → upstream 200',
      'delete | DELETE /api/v1/workers/fresh-one → upstream 204',
    ]);

    const alice = await loginAs(mock.app, 'alice');
    await alice.post(WORKERS, {
      body: { name: 'other-one', runtime: 'openclaw', env: {} },
    });
    await control('/__mock/deployment', { higressAdapterMode: 'external' });
    await admin.post(worker('ghost', 'wake'));
    expect(auditDetails()).toHaveLength(9);
  });
});
