import type { MockAppInstance } from '../src/app';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { at, Client, createTestApp, loginAs } from './helpers';

/**
 * 接缝 8：免登录路径与源 `src/middleware.ts` 逐条对照。
 *
 * 源的规则：`PUBLIC_PATHS.some((p) => pathname.startsWith(p))`，四条前缀是
 * `/api/agentteams/setup/ensure-ai`、`/api/agentteams/setup/backends`、
 * `/api/agentteams/mode`、`/api/agentteams/healthz`。
 * `startsWith` 没有按路径段截断，所以 `/api/agentteams/mode` 这一条顺带放行了
 * `/api/agentteams/models/probe` 与 `/api/agentteams/model-access-tables`
 * （源的行为，不是 mock 的简化）；`setup/status` 与 `POST /setup` 不在其中。
 * 公开判定排在「关闭鉴权」与「无状态降级 501」之前。
 */
const API = '/api/agentteams';
const HOMESERVER = 'http://agentteams-controller:6167';

let mock: MockAppInstance;
let anonymous: Client;

beforeEach(() => {
  mock = createTestApp();
  anonymous = new Client(mock.app);
});

afterEach(() => {
  mock.ctx.reset();
});

async function deployment(body: Record<string, unknown>): Promise<void> {
  const reply = await anonymous.post('/__mock/deployment', { body });
  expect(reply.status).toBe(200);
}

/** 匿名打一遍「公开前缀下的路由 + 对照组」，返回 `METHOD path → status`。 */
async function sweep(
  headers: Record<string, string> = {},
): Promise<Record<string, number>> {
  const calls: [string, string, unknown?][] = [
    ['GET', '/mode/'],
    ['GET', '/healthz/'],
    ['GET', '/setup/backends/'],
    ['POST', '/setup/backends/', {}],
    ['POST', '/setup/backends/test/', {}],
    ['POST', '/models/probe/', { token: 'sk-1' }],
    ['GET', '/model-access-tables/'],
    // 对照组：不以四条前缀开头。
    ['GET', '/setup/status/'],
    ['POST', '/setup/', {}],
    ['GET', '/sglang-models/'],
    ['GET', '/gateway/ai-routes/'],
    ['GET', '/workers/'],
    ['GET', '/version/'],
  ];
  const out: Record<string, number> = {};
  for (const [method, path, body] of calls) {
    const reply = await anonymous.call(method, `${API}${path}`, {
      headers,
      ...(body === undefined ? {} : { body }),
    });
    out[`${method} ${path}`] = reply.status;
  }
  return out;
}

const PUBLIC = {
  'GET /mode/': 200,
  'GET /healthz/': 200,
  'GET /setup/backends/': 200,
  // 过了守卫，由路由自己的校验 / setup token 门回答。
  'POST /setup/backends/': 400,
  'POST /setup/backends/test/': 403,
  'POST /models/probe/': 200,
  'GET /model-access-tables/': 200,
};

describe('免登录路径（源 middleware 的 PUBLIC_PATHS，startsWith 匹配）', () => {
  it('有状态部署、未登录：四条前缀下的路由放行（含 /models/probe 与 /model-access-tables），其余 401', async () => {
    expect(await sweep()).toEqual({
      ...PUBLIC,
      'GET /setup/status/': 401,
      'POST /setup/': 401,
      'GET /sglang-models/': 401,
      'GET /gateway/ai-routes/': 401,
      'GET /workers/': 401,
      'GET /version/': 401,
    });
    const refused = await anonymous.get(`${API}/workers/`);
    expect(refused.body).toEqual({ error: 'Unauthorized' });
  });

  it('未登录的 setup/backends 只给门的形状，不给已保存的拓扑；/model-access-tables 给出与登录后相同的清单', async () => {
    const gate = await anonymous.get(`${API}/setup/backends/`);
    expect(Object.keys(gate.body as object).toSorted()).toEqual([
      'configured',
      'embedded',
      'setupTokenRequired',
    ]);
    const admin = await loginAs(mock.app, 'admin');
    const full = await admin.get(`${API}/setup/backends/`);
    expect(Object.keys(full.body as object)).toContain('backends');

    const tables = await anonymous.get(`${API}/model-access-tables/`);
    const loggedIn = await admin.get(`${API}/model-access-tables/`);
    expect(tables.body).toEqual(loggedIn.body);
  });

  it('前缀下 mock 没有的路径不要求登录（源是 404，这里是 mock 的 501）；有路由但方法没导出的是 405', async () => {
    const replies = await Promise.all([
      anonymous.post(`${API}/setup/ensure-ai/`, { body: {} }),
      anonymous.get(`${API}/models/`),
      anonymous.get(`${API}/mode-x/`),
      anonymous.get(`${API}/models/probe/`),
      anonymous.call('DELETE', `${API}/mode/`),
    ]);
    expect(replies.map((reply) => reply.status)).toEqual([
      501, 501, 501, 405, 405,
    ]);
    expect(at(replies[0]?.body, 'code')).toBe('MOCK_UNIMPLEMENTED');
  });

  it('公开路径不注入身份：关闭鉴权 / 无状态下也不带 x-agentteams-auth-mode 头，setup/backends 仍按「没有会话」处理', async () => {
    await deployment({ authDisabled: true });
    const disabled = await sweep();
    expect(disabled).toEqual({
      ...PUBLIC,
      'GET /setup/status/': 200,
      // 过了守卫（local-admin），由路由的参数校验回答。
      'POST /setup/': 400,
      'GET /sglang-models/': 200,
      'GET /gateway/ai-routes/': 200,
      'GET /workers/': 200,
      'GET /version/': 200,
    });
    const open = await anonymous.get(`${API}/mode/`);
    expect(open.headers.get('x-agentteams-auth-mode')).toBeNull();
    const probe = await anonymous.post(`${API}/models/probe/`, {
      body: { token: 'sk-1' },
    });
    expect(probe.headers.get('x-agentteams-auth-mode')).toBeNull();
    const guarded = await anonymous.get(`${API}/version/`);
    expect(guarded.headers.get('x-agentteams-auth-mode')).toBe('disabled');
    // 源的 setup/backends 自己读会话 cookie，不认 middleware 注入的 local-admin。
    const gate = await anonymous.get(`${API}/setup/backends/`);
    expect(Object.keys(gate.body as object)).not.toContain('backends');
  });

  it('无状态部署：公开判定排在降级 501 之前——/models/probe 虽在降级清单里，实际永远不会 501', async () => {
    await deployment({ authMode: 'stateless' });
    expect(await sweep()).toEqual({
      ...PUBLIC,
      'GET /setup/status/': 401,
      'POST /setup/': 401,
      'GET /sglang-models/': 401,
      'GET /gateway/ai-routes/': 401,
      'GET /workers/': 401,
      'GET /version/': 401,
    });
    // 带合法 Bearer：非公开路径放行并带模式头，降级清单里的其它前缀是 501。
    const bearer = {
      authorization: `Bearer ${mock.ctx.state.auth.controllerToken}`,
      'x-agentteams-homeserver': HOMESERVER,
    };
    const version = await anonymous.get(`${API}/version/`, {
      headers: bearer,
    });
    expect(version.status).toBe(200);
    expect(version.headers.get('x-agentteams-auth-mode')).toBe('stateless');
    const storage = await anonymous.get(`${API}/storage/buckets/`, {
      headers: bearer,
    });
    expect([storage.status, at(storage.body, 'capability')]).toEqual([
      501,
      'storage',
    ]);
    const probe = await anonymous.post(`${API}/models/probe/`, {
      body: { token: 'sk-1' },
      headers: bearer,
    });
    expect(probe.status).toBe(200);
    // 失效的 Bearer 在公开路径上不被检查。
    const stale = await anonymous.get(`${API}/model-access-tables/`, {
      headers: { ...bearer, authorization: 'Bearer mx-expired' },
    });
    expect(stale.status).toBe(200);
    const rejected = await anonymous.get(`${API}/version/`, {
      headers: { ...bearer, authorization: 'Bearer mx-expired' },
    });
    expect(rejected.status).toBe(401);
  });

  it('basePath 部署下规则不变', async () => {
    const based = createTestApp({ basePath: '/dashboard' });
    const client = new Client(based.app);
    const statuses = await Promise.all([
      client.get('/dashboard/api/agentteams/mode/'),
      client.post('/dashboard/api/agentteams/models/probe/', {
        body: { token: 'sk-1' },
      }),
      client.get('/dashboard/api/agentteams/model-access-tables/'),
      client.get('/dashboard/api/agentteams/workers/'),
    ]);
    expect(statuses.map((reply) => reply.status)).toEqual([200, 200, 200, 401]);
    based.ctx.reset();
  });
});
