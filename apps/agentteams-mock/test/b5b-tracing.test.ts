import type { MockAppInstance } from '../src/app';
import type { Reply } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  bodyOf,
  Client,
  createTestApp,
  list,
  loginAs,
  text,
} from './helpers';

const TRACES = '/api/agentteams/traces/';
const OBSERVABILITY = '/api/agentteams/observability/';
const NO_STORE = 'no-store, no-cache, must-revalidate, proxy-revalidate';

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => mock.ctx.reset());

const controllerDown = () =>
  admin.call('PATCH', '/__mock/state/system/', {
    body: { controller: { healthy: false } },
  });

const patchObservability = (observability: Record<string, unknown>) =>
  admin.call('PATCH', '/__mock/state/governance/', {
    body: { observability },
  });

const traceIds = async (client: Client, search = ''): Promise<string[]> => {
  const body = await bodyOf(client.get(`${TRACES}${search}`));
  return list(body, 'data').map((trace) => text(trace, 'id'));
};

const auditTail = (count: number) =>
  mock.ctx.state.governance.audit.events
    .slice(-count)
    .map((event) => `${event.action} ${event.entity_name} ${event.severity}`);

const AGENTLOOP = {
  backend: 'agentloop',
  agentloop: {
    region: 'cn-hangzhou',
    workspace: 'ws-prod',
    project: 'proj-trace',
    logstore: 'trace_store',
  },
};

describe('#65 trace 列表', () => {
  it('缺省 24 小时：新 → 旧，摘要字段与分页信封', async () => {
    const reply = await admin.get(TRACES);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toBe('application/json');
    expect(reply.headers.get('cache-control')).toBe(NO_STORE);
    expect(at(reply.body, 'meta')).toEqual({
      page: 1,
      totalPages: 1,
      totalItems: 3,
    });
    const rows = list(reply.body, 'data');
    expect(rows.map((row) => at(row, 'id'))).toEqual([
      'tr-0002',
      'tr-0001',
      'tr-0003',
    ]);
    expect(rows[1]).toEqual({
      id: 'tr-0001',
      name: 'worker-turn',
      timestamp: new Date(mock.ctx.clock.now() - 40 * 60_000).toISOString(),
      userId: 'coder',
      sessionId: 'sess-login-01',
      tags: ['agentteams', 'worker-turn', 'team:alpha'],
      metadata: {
        'agentteams.task.id': 't2',
        'agentteams.project.id': 'proj-login',
        'agentteams.upstream.trace_id': '4bf92f3577b34da6a3ce929d0e0e4736',
      },
      latency: 12.4,
      totalCost: 0.0183,
    });
    expect(at(rows[0], 'totalCost')).toBeNull();
  });

  it('时间窗 hours：1 / 24 / 168', async () => {
    expect(await traceIds(admin, '?hours=1')).toEqual(['tr-0002', 'tr-0001']);
    expect(await traceIds(admin, '?hours=24')).toHaveLength(3);
    expect(await traceIds(admin, '?hours=168')).toEqual([
      'tr-0002',
      'tr-0001',
      'tr-0003',
      'tr-0004',
    ]);
  });

  it('过滤：worker / team / session / task / project / runtime', async () => {
    expect(await traceIds(admin, '?worker=tester')).toEqual(['tr-0003']);
    expect(await traceIds(admin, '?team=beta&hours=168')).toEqual(['tr-0004']);
    expect(await traceIds(admin, '?team=beta')).toEqual([]);
    expect(await traceIds(admin, '?task=t9')).toEqual(['tr-0003']);
    expect(await traceIds(admin, '?project=proj-login&hours=1')).toHaveLength(
      2,
    );
    expect(await traceIds(admin, '?runtime=hermes')).toEqual(['tr-0003']);
    expect(await traceIds(admin, '?runtime=openclaw&hours=1')).toEqual([
      'tr-0002',
      'tr-0001',
    ]);
  });

  it('按 session 查不截时间窗', async () => {
    expect(await traceIds(admin, '?session=sess-qa-01&hours=1')).toEqual([
      'tr-0003',
    ]);
    expect(await traceIds(admin, '?session=sess-login-01')).toHaveLength(2);
  });

  it('等级 2 / 1：只看到自己团队成员的 trace；别的团队 / Worker 一律 404', async () => {
    const operator = await loginAs(mock.app, 'operator');
    expect(await traceIds(operator, '?hours=168')).toEqual([
      'tr-0002',
      'tr-0001',
      'tr-0003',
    ]);
    const viewer = await loginAs(mock.app, 'viewer');
    expect(await traceIds(viewer, '?hours=168')).toHaveLength(3);
    const team = await operator.get(`${TRACES}?team=beta`);
    expect(team.status).toBe(404);
    expect(team.body).toEqual({ error: '资源不存在或无权访问' });
    const worker = await viewer.get(`${TRACES}?worker=beta-lead`);
    expect(worker.status).toBe(404);
    const ghost = await admin.get(`${TRACES}?worker=ghost`);
    expect(ghost.status).toBe(404);
  });

  it('不在任何团队的账号：空页，totalPages 0', async () => {
    const observer = await loginAs(mock.app, 'observer');
    const reply = await observer.get(TRACES);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      data: [],
      meta: { page: 1, totalPages: 0, totalItems: 0 },
    });
  });

  it('参数非法 → 400；翻过头是空页', async () => {
    const page = await admin.get(`${TRACES}?page=0`);
    expect(page.status).toBe(400);
    expect(page.body).toEqual({ error: '无效页码' });
    const hours = await admin.get(`${TRACES}?hours=2`);
    expect(hours.status).toBe(400);
    expect(hours.body).toEqual({ error: '无效时间范围' });
    const beyond = await admin.get(`${TRACES}?page=3`);
    expect(beyond.status).toBe(200);
    expect(at(beyond.body, 'data')).toEqual([]);
    expect(at(beyond.body, 'meta', 'page')).toBe(3);
  });

  it('controller 不可达 → 503；未登录 → 401', async () => {
    await controllerDown();
    const reply = await admin.get(TRACES);
    expect(reply.status).toBe(503);
    expect(reply.body).toEqual({ error: '无法确认当前账号的资源访问范围' });
    const anonymous = await new Client(mock.app).get(TRACES);
    expect(anonymous.status).toBe(401);
  });

  it('userId 不是现存 Worker 的 trace 不可见（列表与详情）', async () => {
    const seed = mock.ctx.state.governance.traces[0];
    mock.ctx.state.governance.traces.push({
      id: 'tr-ghost',
      name: 'worker-turn',
      timestamp: seed?.timestamp ?? '',
      userId: 'ghost',
      sessionId: null,
      tags: ['agentteams', 'worker-turn', 'team:alpha'],
      metadata: {},
      latency: null,
      totalCost: null,
      observations: [],
    });
    expect(await traceIds(admin, '?hours=1')).toEqual(['tr-0002', 'tr-0001']);
    const detail = await admin.get(`${TRACES}tr-ghost/`);
    expect(detail.status).toBe(404);
  });

  it('空种子：空页', async () => {
    await admin.post('/__mock/reset', { body: { seed: 'empty' } });
    const again = await loginAs(mock.app, 'admin');
    const reply = await again.get(`${TRACES}?hours=168`);
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'data')).toEqual([]);
  });
});

describe('#65 ?options=resources', () => {
  it('等级 3：全部 Worker / 团队（按名字排序），canConfigure', async () => {
    const reply = await admin.get(`${TRACES}?options=resources`);
    expect(reply.status).toBe(200);
    const teams = list(reply.body, 'teams');
    expect(teams.slice(0, 2)).toEqual([
      { name: 'alpha', label: 'Alpha 团队' },
      { name: 'beta', label: 'Beta 团队' },
    ]);
    const workers = list(reply.body, 'workers');
    const names = workers.map((worker) => text(worker, 'name'));
    expect(names).toEqual(names.toSorted((a, b) => a.localeCompare(b)));
    expect(workers).toContainEqual({
      name: 'coder',
      team: 'alpha',
      runtime: 'openclaw',
    });
    expect(workers).toContainEqual({
      name: 'beta-lead',
      team: 'beta',
      runtime: 'openclaw',
    });
    expect(at(reply.body, 'canConfigure')).toBe(true);
    expect(at(reply.body, 'tracingConfigured')).toBe(true);
    expect(at(reply.body, 'tracingEnabled')).toBe(true);
  });

  it('等级 2：只有自己的团队，canConfigure=false', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const body = await bodyOf(operator.get(`${TRACES}?options=resources`));
    expect(at(body, 'teams')).toEqual([{ name: 'alpha', label: 'Alpha 团队' }]);
    expect(list(body, 'workers').map((worker) => at(worker, 'name'))).toEqual([
      'alpha-lead',
      'coder',
      'reviewer',
      'tester',
    ]);
    expect(at(body, 'canConfigure')).toBe(false);
  });
});

describe('#66 trace 详情', () => {
  it('等级 3：摘要 + observations + 观测后台深链', async () => {
    const reply = await admin.get(`${TRACES}tr-0002/`);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(NO_STORE);
    const url = 'https://langfuse.example.com/project/p-1/traces/tr-0002';
    expect(at(reply.body, 'backend')).toBe('langfuse');
    expect(at(reply.body, 'backendUrl')).toBe(url);
    expect(at(reply.body, 'langfuseUrl')).toBe(url);
    const observations = list(reply.body, 'observations');
    expect(observations).toHaveLength(4);
    expect(at(observations[3], 'level')).toBe('ERROR');
    expect(at(observations[3], 'statusMessage')).toBe('upstream 502');
    expect(at(observations[3], 'parentObservationId')).toBe('ob-2-3');
    const start = mock.ctx.clock.now() - 35 * 60_000;
    expect(at(observations[1], 'startTime')).toBe(
      new Date(start + 100).toISOString(),
    );
    expect(at(observations[1], 'endTime')).toBe(
      new Date(start + 1900).toISOString(),
    );
  });

  it('等级 2 能看本团队的 trace，但拿不到深链', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const reply = await operator.get(`${TRACES}tr-0001/`);
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'backendUrl')).toBeNull();
    expect(at(reply.body, 'langfuseUrl')).toBeNull();
    expect(list(reply.body, 'observations')).toHaveLength(3);
  });

  it('不存在 / 别的团队的 trace → 同一个 404', async () => {
    const missing = await admin.get(`${TRACES}tr-9999/`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: 'Trace 不存在或无权访问' });
    const operator = await loginAs(mock.app, 'operator');
    const foreign = await operator.get(`${TRACES}tr-0004/`);
    expect(foreign.status).toBe(404);
    expect(foreign.body).toEqual({ error: 'Trace 不存在或无权访问' });
    const allowed = await admin.get(`${TRACES}tr-0004/`);
    expect(allowed.status).toBe(200);
    expect(at(allowed.body, 'observations')).toEqual([]);
  });

  it('publicUrl 留空时深链落到 langfuseUrl', async () => {
    await admin.put(OBSERVABILITY, { body: { publicUrl: '' } });
    const body = await bodyOf(admin.get(`${TRACES}tr-0001/`));
    expect(at(body, 'backendUrl')).toBe(
      'http://langfuse.internal:3000/project/p-1/traces/tr-0001',
    );
  });
});

describe('#67 可观测配置读取', () => {
  it('等级 3：密钥只回「是否已配置」', async () => {
    const reply = await admin.get(OBSERVABILITY);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(NO_STORE);
    expect(reply.body).toEqual({
      backend: 'langfuse',
      agentloop: { region: '', workspace: '', project: '', logstore: '' },
      enabled: true,
      captureContent: false,
      mode: 'collector',
      langfuseUrl: 'http://langfuse.internal:3000',
      publicUrl: 'https://langfuse.example.com',
      projectId: 'p-1',
      publicKey: 'pk-lf-1234',
      collectorEndpoint: 'http://otel-collector.internal:4318',
      revision: '7',
      secretKeyConfigured: true,
      collectorHeadersConfigured: false,
    });
  });

  it('等级 2 / 1 → 403（三个方法都拦）；controller 不可达 → 502', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const viewer = await loginAs(mock.app, 'viewer');
    const replies: Reply[] = [
      await operator.get(OBSERVABILITY),
      await viewer.get(OBSERVABILITY),
      await operator.put(OBSERVABILITY, { body: { enabled: false } }),
      await operator.post(OBSERVABILITY, { body: { action: 'test' } }),
    ];
    expect(replies.map((reply) => reply.status)).toEqual([403, 403, 403, 403]);
    expect(replies[0]?.body).toEqual({ error: '仅管理员可以配置可观测' });
    expect(mock.ctx.state.governance.observability.config.enabled).toBe(true);
    await controllerDown();
    const down = await admin.get(OBSERVABILITY);
    expect(down.status).toBe(502);
    expect(text(down.body, 'error')).toContain('后端地址全部不可达');
  });
});

describe('#68 可观测配置保存', () => {
  it('保存 → revision 递增 → 再读一致 → 影响 #65 的资源开关', async () => {
    const saved = await admin.put(OBSERVABILITY, {
      body: {
        revision: '7',
        enabled: false,
        captureContent: true,
        collectorEndpoint: '',
        secretKey: '',
      },
    });
    expect(saved.status).toBe(200);
    expect(at(saved.body, 'revision')).toBe('8');
    expect(at(saved.body, 'enabled')).toBe(false);
    expect(at(saved.body, 'secretKeyConfigured')).toBe(true);
    expect(at(saved.body, 'secretKey')).toBeUndefined();

    const read = await admin.get(OBSERVABILITY);
    expect(read.body).toEqual(saved.body);
    // 空串的密钥表示「保留已保存的值」。
    expect(mock.ctx.state.governance.observability.config.secretKey).toBe(
      'sk-lf-seed-secret',
    );

    const resources = await bodyOf(admin.get(`${TRACES}?options=resources`));
    expect(at(resources, 'tracingEnabled')).toBe(false);
    expect(at(resources, 'tracingConfigured')).toBe(false);
  });

  it('先记代理审计，再记显式的 observability.configure', async () => {
    await admin.put(OBSERVABILITY, { body: { enabled: false } });
    expect(auditTail(2)).toEqual([
      'update /api/v1/observability/config info',
      'observability.configure observability info',
    ]);
    expect(mock.ctx.state.governance.audit.events.at(-2)?.details).toBe(
      'PUT /api/v1/observability/config → upstream 200',
    );
  });

  it('revision 过期 → 409，不保存，只记一条 warning 的代理审计', async () => {
    const before = mock.ctx.state.governance.audit.events.length;
    const reply = await admin.put(OBSERVABILITY, {
      body: { revision: '6', enabled: false },
    });
    expect(reply.status).toBe(409);
    expect(reply.body).toEqual({ error: 'configuration changed' });
    expect(mock.ctx.state.governance.observability.config.enabled).toBe(true);
    expect(mock.ctx.state.governance.audit.events).toHaveLength(before + 1);
    expect(auditTail(1)).toEqual([
      'update /api/v1/observability/config warning',
    ]);
  });

  it('切到 agentloop 后端：列表 / 详情由 BFF 自己查，深链换成 AgentLoop 控制台', async () => {
    const saved = await admin.put(OBSERVABILITY, { body: AGENTLOOP });
    expect(at(saved.body, 'backend')).toBe('agentloop');
    expect(at(saved.body, 'agentloop')).toEqual(AGENTLOOP.agentloop);
    const listed = await admin.get(`${TRACES}?hours=1`);
    expect(listed.status).toBe(200);
    expect(listed.headers.get('cache-control')).toBeNull();
    expect(list(listed.body, 'data')).toHaveLength(2);
    const detail = await bodyOf(admin.get(`${TRACES}tr-0001/`));
    expect(at(detail, 'backend')).toBe('agentloop');
    expect(at(detail, 'backendUrl')).toBe(
      'https://agentloop.console.aliyun.com/',
    );
    expect(at(detail, 'langfuseUrl')).toBeNull();
    const resources = await bodyOf(admin.get(`${TRACES}?options=resources`));
    expect(at(resources, 'tracingConfigured')).toBe(true);
  });

  it('只认类型正确的已知键；请求体不是对象 → 400', async () => {
    const saved = await admin.put(OBSERVABILITY, {
      body: { backend: 'jaeger', enabled: 'yes', projectId: 'p-2', extra: 1 },
    });
    expect(at(saved.body, 'backend')).toBe('langfuse');
    expect(at(saved.body, 'enabled')).toBe(true);
    expect(at(saved.body, 'projectId')).toBe('p-2');
    expect(at(saved.body, 'extra')).toBeUndefined();
    const array = await admin.put(OBSERVABILITY, { body: [1] });
    expect(array.status).toBe(400);
    expect(array.body).toEqual({ error: '请求须为 JSON 对象' });
    const broken = await admin.put(OBSERVABILITY, {
      body: '{oops',
      headers: { 'content-type': 'application/json' },
    });
    expect(broken.status).toBe(400);
  });

  it('controller 不可达 → 502，不保存、不记审计', async () => {
    await controllerDown();
    const before = mock.ctx.state.governance.audit.events.length;
    const reply = await admin.put(OBSERVABILITY, { body: { enabled: false } });
    expect(reply.status).toBe(502);
    expect(mock.ctx.state.governance.observability.config.enabled).toBe(true);
    expect(mock.ctx.state.governance.audit.events).toHaveLength(before);
  });
});

describe('#69 可观测操作：test', () => {
  it('langfuse：用「已保存 + 草稿」试连，不改状态、不记审计', async () => {
    const before = mock.ctx.state.governance.audit.events.length;
    const reply = await admin.post(OBSERVABILITY, {
      body: { action: 'test', settings: { projectId: 'p-9' } },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      projectId: 'p-9',
      projectName: 'agentteams-prod',
      message: '连接成功',
    });
    expect(mock.ctx.state.governance.observability.config.projectId).toBe(
      'p-1',
    );
    expect(mock.ctx.state.governance.audit.events).toHaveLength(before);
  });

  it('地址里带 invalid → 502 连接失败（mock 规则）；projectName 可由开关改', async () => {
    const failed = await admin.post(OBSERVABILITY, {
      body: {
        action: 'test',
        settings: { langfuseUrl: 'http://invalid.example:3000' },
      },
    });
    expect(failed.status).toBe(502);
    expect(failed.body).toEqual({ error: '连接失败' });
    await patchObservability({ projectName: 'staging' });
    const ok = await bodyOf(
      admin.post(OBSERVABILITY, { body: { action: 'test' } }),
    );
    expect(at(ok, 'projectName')).toBe('staging');
  });

  it('agentloop：参数不全 400；齐了返回 dashboard 侧的认证结果', async () => {
    const incomplete = await admin.post(OBSERVABILITY, {
      body: { action: 'test', settings: { backend: 'agentloop' } },
    });
    expect(incomplete.status).toBe(400);
    expect(incomplete.body).toEqual({
      error:
        '请填写 AgentLoop 地域、CMS Workspace 和已定位的 Trace Project / Logstore',
    });
    const ok = await admin.post(OBSERVABILITY, {
      body: { action: 'test', settings: AGENTLOOP },
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({
      projectId: 'proj-trace',
      projectName: 'AgentLoop / ws-prod',
      source: 'dashboard',
      message:
        'Trace 数据源查询认证成功；Collector 可达不代表云上入库，需运行 Worker 任务验证。',
    });
    const collector = await admin.post(OBSERVABILITY, {
      body: {
        action: 'test',
        settings: { ...AGENTLOOP, collectorEndpoint: 'http://invalid:4318' },
      },
    });
    expect(collector.status).toBe(502);
    expect(collector.body).toEqual({ error: '连接失败' });
  });

  it('controller 不可达：langfuse 502 代理错误；agentloop 502 读不到配置', async () => {
    await controllerDown();
    const langfuse = await admin.post(OBSERVABILITY, {
      body: { action: 'test' },
    });
    expect(langfuse.status).toBe(502);
    expect(text(langfuse.body, 'error')).toContain('后端地址全部不可达');
    const agentloop = await admin.post(OBSERVABILITY, {
      body: { action: 'test', settings: AGENTLOOP },
    });
    expect(agentloop.status).toBe(502);
    expect(agentloop.body).toEqual({
      error: '无法读取 Controller 可观测配置',
    });
  });

  it('未知操作 / 请求体不是对象 → 400', async () => {
    const unknown = await admin.post(OBSERVABILITY, {
      body: { action: 'reload' },
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body).toEqual({ error: '未知可观测操作' });
    const scalar = await admin.post(OBSERVABILITY, {
      body: '7',
      headers: { 'content-type': 'application/json' },
    });
    expect(scalar.status).toBe(400);
    expect(scalar.body).toEqual({ error: '请求须为 JSON 对象' });
  });
});

describe('#69 可观测操作：apply', () => {
  it('逐个 Worker 给结果：成功 / 不存在 / 未运行；记一条代理审计', async () => {
    await patchObservability({ offlineWorkers: ['tester'] });
    const reply = await admin.post(OBSERVABILITY, {
      body: {
        action: 'apply',
        revision: '7',
        workers: ['coder', 'ghost', 'tester', 42],
      },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      results: [
        { name: 'coder', success: true, message: '已下发' },
        { name: 'ghost', success: false, message: 'worker not found' },
        { name: 'tester', success: false, message: 'worker not running' },
      ],
    });
    expect(mock.ctx.state.governance.observability.applied).toEqual({
      coder: '7',
    });
    expect(auditTail(1)).toEqual(['create /api/v1/observability/apply info']);
  });

  it('revision 过期 → 409；保存后按新 revision 下发', async () => {
    await admin.put(OBSERVABILITY, { body: { enabled: false } });
    const stale = await admin.post(OBSERVABILITY, {
      body: { action: 'apply', revision: '7', workers: ['coder'] },
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual({ error: 'configuration changed' });
    const ok = await admin.post(OBSERVABILITY, {
      body: { action: 'apply', revision: '8', workers: ['coder'] },
    });
    expect(ok.status).toBe(200);
    expect(mock.ctx.state.governance.observability.applied).toEqual({
      coder: '8',
    });
  });

  it('worker 被删后它的下发记录一并清掉', async () => {
    await admin.post(OBSERVABILITY, {
      body: { action: 'apply', workers: ['coder', 'tester'] },
    });
    mock.ctx.events.emit('worker.deleted', { name: 'tester' });
    expect(mock.ctx.state.governance.observability.applied).toEqual({
      coder: '7',
    });
  });
});
