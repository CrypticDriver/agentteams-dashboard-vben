import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  bodyOf,
  Client as Browser,
  createTestApp,
  list,
  loginAs,
  statusOf,
} from './helpers';

const API = '/api/agentteams';

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

async function control(path: string, body: unknown): Promise<void> {
  const reply = await admin.post(path, { body });
  expect(reply.status).toBe(200);
}

async function patchModels(body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/models', { body });
  expect(reply.status).toBe(200);
}

function denial(
  level: number,
  action: string,
  resourceType: string,
  resourceName: string,
): Record<string, unknown> {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "${action}" ${resourceType} 操作`,
    action,
    resourceType,
    resourceName,
  };
}

const CONTROLLER_DOWN = {
  error: '后端地址全部不可达 (all 1 backend address(es) unreachable)',
  details: [
    { url: 'http://agentteams-controller:8090', error: 'fetch failed' },
  ],
};

describe('模型探测 POST /models/probe (#1)', () => {
  const probe = (body: unknown) => admin.post(`${API}/models/probe/`, { body });

  it('正常的 key 连接成功，缺省按 openai 探测', async () => {
    const reply = await probe({ token: 'sk-good' });
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toContain('application/json');
    expect(reply.body).toEqual({
      success: true,
      message: '连接成功 (HTTP 200)',
      latencyMs: 148,
    });
  });

  it('按 token 前缀与主机名给出认证失败 / 超时 / 连接失败，状态码都是 200', async () => {
    const bad = await probe({ type: 'qwen', token: 'sk-bad-1' });
    expect(bad.status).toBe(200);
    expect(bad.body).toEqual({
      success: false,
      message: '认证失败 (HTTP 401)，请检查 API Key 是否正确',
      latencyMs: 212,
    });
    expect(await bodyOf(probe({ token: 'sk-timeout-1' }))).toEqual({
      success: false,
      message: '连接超时 (15s)，请检查网络或 API 端点地址',
      latencyMs: 15_000,
    });
    expect(
      await bodyOf(
        probe({ token: 'sk-x', baseUrl: 'https://llm-unreachable.example/v1' }),
      ),
    ).toEqual({
      success: false,
      message: '连接失败: connect ECONNREFUSED',
      latencyMs: 35,
    });
  });

  it('请求体不合法、缺 key、未知提供商都是 400', async () => {
    const invalid = await admin.post(`${API}/models/probe/`, { body: 'oops' });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ success: false, message: '请求体格式错误' });

    const noKey = await probe({ type: 'openai', token: '  ' });
    expect(noKey.status).toBe(400);
    expect(noKey.body).toEqual({ success: false, message: '请先输入 API Key' });

    const unknown = await probe({ type: 'acme', token: 'sk-1' });
    expect(unknown.status).toBe(400);
    expect(unknown.body).toEqual({
      success: false,
      message: '不支持的提供商类型: acme，请提供自定义 Base URL',
    });
    // 未知提供商只要给了自定义地址就能探。
    expect(
      await statusOf(
        probe({ type: 'acme', token: 'sk-1', baseUrl: 'https://acme.io/v1' }),
      ),
    ).toBe(200);
  });

  it('内网地址默认拒绝，放行开关改了之后立刻生效', async () => {
    const body = { token: 'sk-1', baseUrl: 'http://10.0.0.8:8000/v1' };
    const rejected = await probe(body);
    expect(rejected.status).toBe(400);
    expect(at(rejected.body, 'success')).toBe(false);
    expect(String(at(rejected.body, 'message'))).toMatch(
      /^Base URL rejected: 不允许探测内网或本地地址/,
    );
    expect(
      await bodyOf(probe({ token: 'sk-1', baseUrl: 'ftp://example.com' })),
    ).toEqual({
      success: false,
      message: 'Base URL rejected: 仅支持 http/https 协议',
    });
    expect(
      await bodyOf(probe({ token: 'sk-1', baseUrl: 'not a url' })),
    ).toEqual({
      success: false,
      message: 'Base URL rejected: URL 格式无效',
    });

    await patchModels({ probe: { allowHosts: ['10.0.0.8'] } });
    expect(at(await bodyOf(probe(body)), 'success')).toBe(true);
    expect(
      await statusOf(
        probe({ token: 'sk-1', baseUrl: 'http://vllm.svc.cluster.local/v1' }),
      ),
    ).toBe(400);

    await patchModels({ probe: { allowPrivateNetwork: true } });
    expect(
      await statusOf(
        probe({ token: 'sk-1', baseUrl: 'http://vllm.svc.cluster.local/v1' }),
      ),
    ).toBe(200);
  });

  it('只读账号也能探测（没有等级门槛）；未登录也放行（源 middleware 的 /mode 前缀匹配）', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    expect(
      await statusOf(
        viewer.post(`${API}/models/probe/`, { body: { token: 'sk-1' } }),
      ),
    ).toBe(200);
    const anonymous = new Browser(mock.app);
    expect(
      await statusOf(
        anonymous.post(`${API}/models/probe/`, { body: { token: 'sk-1' } }),
      ),
    ).toBe(200);
    // 对照：同组里不以 /mode 开头的路径未登录是 401。
    expect(await statusOf(anonymous.get(`${API}/sglang-models/`))).toBe(401);
  });
});

describe('sglang 模型 GET /sglang-models (#2)', () => {
  const get = () => admin.get(`${API}/sglang-models/`);

  it('种子：已启用并列出模型；模型表改了之后跟着变（去重、去空）', async () => {
    expect(await bodyOf(get())).toEqual({
      enabled: true,
      models: ['glm-5.2', 'qwen3-coder-plus'],
    });
    await patchModels({ sglang: { models: ['a', '', 'b', 'a'] } });
    expect(await bodyOf(get())).toEqual({ enabled: true, models: ['a', 'b'] });
  });

  it('上游不可达 503、上游报错 502、没配地址则 enabled=false', async () => {
    await patchModels({ sglang: { failure: 'unreachable' } });
    const unreachable = await get();
    expect(unreachable.status).toBe(503);
    expect(unreachable.body).toEqual({
      enabled: true,
      models: [],
      error: 'fetch failed',
    });

    await patchModels({ sglang: { failure: 'http', httpStatus: 503 } });
    const failed = await get();
    expect(failed.status).toBe(502);
    expect(failed.body).toEqual({
      enabled: true,
      models: [],
      error: 'SGLang responded with HTTP 503',
    });

    await patchModels({ sglang: { failure: 'none', envUrl: '' } });
    const system = await admin.get('/__mock/state/system');
    const envDefault = at(
      system.body,
      'state',
      'backends',
      'envDefaults',
      'sglang',
    );
    const disabled = await get();
    expect(disabled.status).toBe(200);
    // 系统 slice 里若另有 SGLang 地址，以它为准；否则就是未启用。
    expect(at(disabled.body, 'enabled')).toBe(Boolean(envDefault));
  });

  it('setup 页保存的 SGLang 地址优先于环境变量：存了连不上的地址就 503', async () => {
    const saved = await admin.call('PATCH', '/__mock/state/system', {
      body: {
        backends: {
          config: {
            addressMode: 'lan',
            backends: {
              sglang: { internal: 'http://sglang-unreachable.lan:30000' },
            },
          },
        },
      },
    });
    expect(saved.status).toBe(200);
    const unreachable = await get();
    expect(unreachable.status).toBe(503);
    expect(unreachable.body).toEqual({
      enabled: true,
      models: [],
      error: 'fetch failed',
    });

    // 换成能连上的地址，立刻恢复。
    await admin.call('PATCH', '/__mock/state/system', {
      body: {
        backends: {
          config: {
            backends: { sglang: { internal: 'http://sglang.lan:30000' } },
          },
        },
      },
    });
    expect(await bodyOf(get())).toEqual({
      enabled: true,
      models: ['glm-5.2', 'qwen3-coder-plus'],
    });
  });

  it('空种子：未启用', async () => {
    await control('/__mock/reset', { seed: 'empty' });
    const fresh = await loginAs(mock.app, 'admin');
    const system = await fresh.get('/__mock/state/system');
    const envDefault = at(
      system.body,
      'state',
      'backends',
      'envDefaults',
      'sglang',
    );
    const reply = await fresh.get(`${API}/sglang-models/`);
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'enabled')).toBe(Boolean(envDefault));
    expect(at(reply.body, 'models')).toEqual([]);
  });
});

describe('模型访问表 GET /model-access-tables (#3)', () => {
  it('返回表名数组；改表后读到新值；旧 Controller 是纯文本 404', async () => {
    const reply = await admin.get(`${API}/model-access-tables/`);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual(['default', 'restricted']);

    await patchModels({ modelAccessTables: { tables: ['default', 'vip'] } });
    expect(await bodyOf(admin.get(`${API}/model-access-tables/`))).toEqual([
      'default',
      'vip',
    ]);

    await patchModels({ modelAccessTables: { supported: false } });
    const missing = await admin.get(`${API}/model-access-tables/`);
    expect(missing.status).toBe(404);
    expect(missing.text).toBe('404 page not found\n');
  });

  it('controller 不可达时 502', async () => {
    await control('/__mock/deployment', { controllerHealthy: false });
    const reply = await admin.get(`${API}/model-access-tables/`);
    expect(reply.status).toBe(502);
    expect(reply.body).toEqual(CONTROLLER_DOWN);
  });
});

describe('网关路由与 consumer (#4–#8)', () => {
  const routes = () => admin.get(`${API}/gateway/ai-routes/`);
  const consumers = () => admin.get(`${API}/gateway/consumers/`);

  it('种子：ai-routes 由 Higress 路由派生，consumer 列表不带 api_key', async () => {
    const reply = await routes();
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      routes: [
        {
          name: 'onboarding-manager',
          upstreams: [{ provider: 'onboarding-manager', weight: 100 }],
          allowedConsumers: ['manager'],
        },
      ],
    });
    expect(await bodyOf(consumers())).toEqual([
      { name: 'manager', consumer_id: 'c-manager', status: 'bound' },
      { name: 'worker-coder', consumer_id: 'c-coder', status: 'bound' },
      { name: 'ci-bot', consumer_id: 'c-ci-bot', status: 'created' },
    ]);
  });

  it('ai-routes 的 403 / 404 开关', async () => {
    await patchModels({ gateway: { aiRoutesMode: 'forbidden' } });
    const forbidden = await routes();
    expect(forbidden.status).toBe(403);
    expect(forbidden.body).toEqual({
      message: 'forbidden: insufficient permission',
    });
    await patchModels({ gateway: { aiRoutesMode: 'unsupported' } });
    const missing = await routes();
    expect(missing.status).toBe(404);
    expect(missing.text).toBe('404 page not found\n');
  });

  it('在模型页（Higress）新建的路由立刻出现在 ai-routes 里', async () => {
    const before = list(await bodyOf(routes()), 'routes').length;
    const state = await admin.get('/__mock/state/higress');
    const existing = list(state.body, 'state', 'routes');
    const patched = await admin.call('PATCH', '/__mock/state/higress', {
      body: {
        routes: [
          ...existing,
          {
            name: 'glm-route',
            upstreams: [{ provider: 'glm', weight: 60, modelMapping: {} }],
            authConfig: { enabled: true, allowedConsumers: ['ci-bot'] },
          },
        ],
      },
    });
    expect(patched.status).toBe(200);
    const after = list(await bodyOf(routes()), 'routes');
    expect(after).toHaveLength(before + 1);
    expect(after.at(-1)).toEqual({
      name: 'glm-route',
      upstreams: [{ provider: 'glm', weight: 60 }],
      allowedConsumers: ['ci-bot'],
    });
  });

  it('创建 → 列表 → 绑定 → 路由授权 → 删除，全程读回一致', async () => {
    const created = await admin.post(`${API}/gateway/consumers/`, {
      body: { name: 'worker-tester' },
    });
    expect(created.status).toBe(201);
    expect(created.body).toEqual({
      name: 'worker-tester',
      consumer_id: 'c-worker-tester',
      status: 'created',
      api_key: 'sk-mock-consumer-0001',
    });
    expect(list(await bodyOf(consumers())).at(-1)).toEqual({
      name: 'worker-tester',
      consumer_id: 'c-worker-tester',
      status: 'created',
    });

    const bound = await admin.post(
      `${API}/gateway/consumers/c-worker-tester/bind/`,
    );
    expect(bound.status).toBe(200);
    expect(bound.body).toEqual({
      name: 'worker-tester',
      consumer_id: 'c-worker-tester',
      status: 'bound',
    });
    expect(at(list(await bodyOf(consumers())).at(-1), 'status')).toBe('bound');
    expect(at(await bodyOf(routes()), 'routes', 0, 'allowedConsumers')).toEqual(
      ['manager', 'worker-tester'],
    );
    // 同一份数据：Higress slice 里的路由也带上了这个 consumer。
    const higress = await admin.get('/__mock/state/higress');
    expect(
      at(higress.body, 'state', 'routes', 0, 'authConfig', 'allowedConsumers'),
    ).toEqual(['manager', 'worker-tester']);

    const removed = await admin.delete(
      `${API}/gateway/consumers/c-worker-tester/`,
    );
    expect(removed.status).toBe(204);
    expect(removed.text).toBe('');
    expect(list(await bodyOf(consumers()))).toHaveLength(3);
    expect(at(await bodyOf(routes()), 'routes', 0, 'allowedConsumers')).toEqual(
      ['manager'],
    );
  });

  it('自带 credential_key、重名 409、缺名字 400、找不到 404', async () => {
    const custom = await admin.post(`${API}/gateway/consumers/`, {
      body: { name: 'ext', credential_key: 'sk-own' },
    });
    expect(at(custom.body, 'api_key')).toBe('sk-own');
    const next = await admin.post(`${API}/gateway/consumers/`, {
      body: { name: 'ext-2' },
    });
    expect(at(next.body, 'api_key')).toBe('sk-mock-consumer-0001');

    const duplicate = await admin.post(`${API}/gateway/consumers/`, {
      body: { name: 'ext' },
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toEqual({ message: 'consumer already exists' });

    const unnamed = await admin.post(`${API}/gateway/consumers/`, { body: {} });
    expect(unnamed.status).toBe(400);
    expect(unnamed.body).toEqual({ message: 'name is required' });

    const missingBind = await admin.post(
      `${API}/gateway/consumers/c-nope/bind/`,
    );
    expect(missingBind.status).toBe(404);
    expect(missingBind.body).toEqual({ message: 'consumer not found' });
    expect(
      await statusOf(admin.delete(`${API}/gateway/consumers/c-nope/`)),
    ).toBe(404);
  });

  it('等级 1 / 2 只能读，写操作 403 且状态不变', async () => {
    for (const [name, level] of [
      ['viewer', 1],
      ['operator', 2],
    ] as const) {
      const client = await loginAs(mock.app, name);
      expect(await statusOf(client.get(`${API}/gateway/consumers/`))).toBe(200);
      expect(await statusOf(client.get(`${API}/gateway/ai-routes/`))).toBe(200);

      const create = await client.post(`${API}/gateway/consumers/`, {
        body: { name: 'sneaky' },
      });
      expect(create.status).toBe(403);
      expect(create.body).toEqual(
        denial(level, 'create', 'gateway.consumer', 'new'),
      );
      const bind = await client.post(`${API}/gateway/consumers/c-ci-bot/bind/`);
      expect(bind.status).toBe(403);
      expect(bind.body).toEqual(
        denial(level, 'update', 'gateway.consumer', 'c-ci-bot'),
      );
      const remove = await client.delete(`${API}/gateway/consumers/c-ci-bot/`);
      expect(remove.status).toBe(403);
      expect(remove.body).toEqual(
        denial(level, 'delete', 'gateway.consumer', 'c-ci-bot'),
      );
    }
    expect(await bodyOf(consumers())).toEqual([
      { name: 'manager', consumer_id: 'c-manager', status: 'bound' },
      { name: 'worker-coder', consumer_id: 'c-coder', status: 'bound' },
      { name: 'ci-bot', consumer_id: 'c-ci-bot', status: 'created' },
    ]);
  });

  it('controller 不可达：读写都是 502，权限拒绝仍先于 502', async () => {
    await control('/__mock/deployment', { controllerHealthy: false });
    for (const pending of [
      routes(),
      consumers(),
      admin.post(`${API}/gateway/consumers/`, { body: { name: 'x' } }),
      admin.post(`${API}/gateway/consumers/c-ci-bot/bind/`),
      admin.delete(`${API}/gateway/consumers/c-ci-bot/`),
    ]) {
      const reply = await pending;
      expect(reply.status).toBe(502);
      expect(reply.body).toEqual(CONTROLLER_DOWN);
    }
    const viewer = await loginAs(mock.app, 'viewer');
    expect(
      await statusOf(
        viewer.post(`${API}/gateway/consumers/`, { body: { name: 'x' } }),
      ),
    ).toBe(403);
  });

  it('写操作与权限拒绝都进本地审计', async () => {
    const eventsBefore = mock.ctx.state.governance.audit.events.length;
    await admin.post(`${API}/gateway/consumers/`, {
      body: { name: 'audited' },
    });
    const viewer = await loginAs(mock.app, 'viewer');
    await viewer.delete(`${API}/gateway/consumers/c-audited/`);
    const events = mock.ctx.state.governance.audit.events.slice(eventsBefore);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      actor: 'admin',
      entity_type: 'system',
      entity_name: '/api/v1/gateway/consumers',
      action: 'create',
      details: 'POST /api/v1/gateway/consumers → upstream 201',
      severity: 'info',
    });
    expect(events[1]).toMatchObject({
      actor: 'viewer',
      actor_level: 1,
      entity_type: 'system',
      entity_name: 'c-audited',
      action: 'rbac.deny.delete',
      severity: 'warning',
    });
  });

  it('空种子：没有 consumer', async () => {
    await control('/__mock/reset', { seed: 'empty' });
    const fresh = await loginAs(mock.app, 'admin');
    expect(await bodyOf(fresh.get(`${API}/gateway/consumers/`))).toEqual([]);
    expect(await bodyOf(fresh.get(`${API}/model-access-tables/`))).toEqual([]);
  });
});
