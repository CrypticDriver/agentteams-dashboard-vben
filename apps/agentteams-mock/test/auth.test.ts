import type { MockAppInstance } from '../src/app';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { json } from '../src/http/respond';
import {
  at,
  bodyOf,
  Client,
  createTestApp,
  HOMESERVER,
  loginAs,
  mxid,
  statusOf,
} from './helpers';

let mock: MockAppInstance;

beforeEach(() => {
  mock = createTestApp({
    // 自己的路由里没有用到两个 RBAC 助手（那是 B4 / B5 的资源路由用的），这里挂两条临时路由验证 403 体。
    extend: (ctx) => {
      ctx.api.put('/api/agentteams/__test/level-only/:name', (c) => {
        const denied = ctx.rbac.levelOnly(
          c,
          'update',
          'gateway.consumer',
          c.req.param('name') ?? '',
        );
        if (denied) return denied;
        return json(c, { ok: true });
      });
      ctx.api.post('/api/agentteams/__test/workers/:name/wake', (c) => {
        const denied = ctx.rbac.serverSide(
          c,
          'wake',
          'worker',
          c.req.param('name') ?? '',
        );
        if (denied) return denied;
        return json(c, { ok: true });
      });
      // 守卫只对已注册的路由生效（未实现的路径先回 501 MOCK_UNIMPLEMENTED），所以给降级前缀也挂一条。
      ctx.api.get('/api/agentteams/storage/__test', (c) =>
        json(c, { ok: true }),
      );
      ctx.api.delete('/api/agentteams/__test/workers/:name', (c) => {
        const denied = ctx.rbac.serverSide(
          c,
          'delete',
          'worker',
          c.req.param('name') ?? '',
        );
        if (denied) return denied;
        return json(c, { ok: true });
      });
    },
  });
});

afterEach(() => {
  mock.ctx.reset();
});

async function control(path: string, body: unknown): Promise<void> {
  const reply = await new Client(mock.app).post(path, { body });
  expect(reply.status).toBe(200);
}

describe('登录：三个级别', () => {
  it('admin / operator / viewer 分别得到级别 3 / 2 / 1，会话接口读回同样的身份', async () => {
    const admin = new Client(mock.app);
    const adminLogin = await admin.login('admin', 'admin123');
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body).toEqual({
      success: true,
      user: { username: 'admin', level: 3 },
      mode: 'higress',
      matrix: {
        accessToken: 'mx-admin',
        userId: mxid('admin'),
        deviceId: 'D-admin',
        homeserver: HOMESERVER,
      },
    });
    expect(adminLogin.headers.get('cache-control')).toContain('no-store');
    const cookies = adminLogin.headers.getSetCookie();
    expect(cookies[0]).toBe(
      'at_dash_sess=mock-sess-0001; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800',
    );
    expect(cookies[1]).toMatch(/^_hi_sess=/);
    expect(await bodyOf(admin.get('/api/auth/session/'))).toEqual({
      authenticated: true,
      username: 'admin',
      level: 3,
      mode: 'higress',
      higressSession: true,
    });

    const operator = new Client(mock.app);
    const operatorLogin = await operator.login('operator', 'operator123');
    expect(operatorLogin.status).toBe(200);
    expect(at(operatorLogin.body, 'user')).toEqual({
      username: 'operator',
      level: 2,
    });
    expect(at(operatorLogin.body, 'mode')).toBe('matrix');
    expect(at(operatorLogin.body, 'matrix', 'userId')).toBe(mxid('operator'));
    expect(await bodyOf(operator.get('/api/auth/session/'))).toEqual({
      authenticated: true,
      username: 'operator',
      level: 2,
      mode: 'matrix',
      higressSession: false,
    });

    const viewer = new Client(mock.app);
    const viewerLogin = await viewer.login('viewer', 'viewer123');
    expect(at(viewerLogin.body, 'user')).toEqual({
      username: 'viewer',
      level: 1,
    });
    expect(at(await bodyOf(viewer.get('/api/auth/session')), 'level')).toBe(1);
  });

  it('controller 管理员 token 登录', async () => {
    const client = new Client(mock.app);
    const ok = await client.post('/api/auth/login/', {
      body: { controllerToken: 'mock-controller-token' },
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({
      success: true,
      user: { username: 'controller-admin', level: 3 },
      mode: 'controller-token',
    });
    expect(at(await bodyOf(client.get('/api/auth/session/')), 'username')).toBe(
      'controller-admin',
    );

    const wrong = await new Client(mock.app).post('/api/auth/login/', {
      body: { controllerToken: 'nope' },
    });
    expect(wrong.status).toBe(401);
    expect(wrong.body).toEqual({
      success: false,
      error: 'Controller 管理员 token 无效',
    });
  });
});

describe('登录：错误场景', () => {
  it('400 缺字段 / 401 密码错 / 502 请求体不是 JSON', async () => {
    const client = new Client(mock.app);
    const missing = await client.post('/api/auth/login/', {
      body: { username: 'admin' },
    });
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({
      success: false,
      error: 'Username and password are required',
    });

    const wrong = await client.login('viewer', 'wrong');
    expect(wrong.status).toBe(401);
    expect(wrong.body).toEqual({
      success: false,
      error: 'Invalid username or password',
    });
    expect(client.cookie('at_dash_sess')).toBeUndefined();

    const garbage = await client.post('/api/auth/login/', {
      body: 'not json',
      headers: { 'content-type': 'application/json' },
    });
    expect(garbage.status).toBe(502);
    expect(garbage.body).toEqual({
      success: false,
      error: 'Login failed due to an internal server error',
    });
  });

  it('503 可重试（Matrix 不可达）：timeout 账号与全局开关', async () => {
    const client = new Client(mock.app);
    const expected = {
      success: false,
      error: '认证服务暂时不可用（Matrix 登录超时/不可达），请稍后重试',
      retryable: true,
    };
    const timeout = await client.login('timeout', 'timeout123');
    expect(timeout.status).toBe(503);
    expect(timeout.body).toEqual(expected);

    await control('/__mock/auth', { loginFault: 'matrix-unavailable' });
    const down = await client.login('viewer', 'viewer123');
    expect(down.status).toBe(503);
    expect(down.body).toEqual(expected);
    // Console 管理员不受 Matrix 故障影响，只是拿不到聊天 token。
    const admin = await client.login('admin', 'admin123');
    expect(admin.status).toBe(200);
    expect(at(admin.body, 'matrix')).toBeNull();

    await control('/__mock/auth', { loginFault: null });
    expect(await statusOf(client.login('viewer', 'viewer123'))).toBe(200);
  });

  it('旧版 Controller 账号必须由管理员背书', async () => {
    const client = new Client(mock.app);
    const bare = await client.login('legacy', 'legacy123');
    expect(bare.status).toBe(401);
    expect(String(at(bare.body, 'error'))).toContain('旧版 Controller');

    const badAdmin = await client.post('/api/auth/login/', {
      body: {
        username: 'legacy',
        password: 'legacy123',
        adminUsername: 'admin',
        adminPassword: 'wrong',
      },
    });
    expect(badAdmin.status).toBe(401);
    expect(at(badAdmin.body, 'error')).toBe(
      '管理员账号验证失败（账号或密码不正确）',
    );

    const endorsed = await client.post('/api/auth/login/', {
      body: {
        username: 'legacy',
        password: 'legacy123',
        adminUsername: 'admin',
        adminPassword: 'admin123',
      },
    });
    expect(endorsed.status).toBe(200);
    expect(at(endorsed.body, 'user')).toEqual({ username: 'legacy', level: 3 });
  });

  it('controller 不可达 / 无法验证 → 502；会话存储不可用 → 503；无级别账号不返回 level', async () => {
    const client = new Client(mock.app);
    await control('/__mock/auth', { loginFault: 'controller-unreachable' });
    const unreachable = await client.login('viewer', 'viewer123');
    expect(unreachable.status).toBe(502);
    expect(String(at(unreachable.body, 'error'))).toContain(
      'Controller 不可达',
    );

    await control('/__mock/auth', { loginFault: 'controller-unverified' });
    expect(await statusOf(client.login('viewer', 'viewer123'))).toBe(502);

    await control('/__mock/auth', { loginFault: 'session-store' });
    const store = await client.login('viewer', 'viewer123');
    expect(store.status).toBe(503);
    expect(at(store.body, 'retryable')).toBeUndefined();

    await control('/__mock/auth', { loginFault: null });
    const nolevel = await client.login('nolevel', 'nolevel123');
    expect(nolevel.status).toBe(200);
    expect(at(nolevel.body, 'user')).toEqual({ username: 'nolevel' });
    const session = await client.get('/api/auth/session/');
    expect(at(session.body, 'authenticated')).toBe(true);
    expect(at(session.body, 'level')).toBeUndefined();
  });
});

describe('会话与登出', () => {
  it('未登录：session 报 authenticated:false，/api/agentteams/* 回 401 Unauthorized', async () => {
    const client = new Client(mock.app);
    expect(await bodyOf(client.get('/api/auth/session/'))).toEqual({
      authenticated: false,
    });
    for (const path of [
      '/api/agentteams/version/',
      '/api/agentteams/cluster-status',
      '/api/agentteams/__test/workers/coder/wake/',
    ]) {
      const method = path.includes('wake') ? 'POST' : 'GET';
      const reply = await client.call(method, path);
      expect(reply.status).toBe(401);
      expect(reply.body).toEqual({ error: 'Unauthorized' });
    }
    // 公开前缀不需要登录。
    expect(await statusOf(client.get('/api/agentteams/mode/'))).toBe(200);
    expect(await statusOf(client.get('/api/agentteams/healthz/'))).toBe(200);
    expect(await statusOf(client.get('/api/agentteams/setup/backends/'))).toBe(
      200,
    );
  });

  it('登出后会话失效；过期会话（/__mock/sessions/expire）同样回 401', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    expect(await statusOf(viewer.get('/api/agentteams/version/'))).toBe(200);
    const logout = await viewer.post('/api/auth/logout/');
    expect(logout.body).toEqual({ success: true });
    expect(logout.headers.getSetCookie()[0]).toContain('Max-Age=0');
    expect(viewer.cookie('at_dash_sess')).toBeUndefined();
    expect(await statusOf(viewer.get('/api/agentteams/version/'))).toBe(401);

    const operator = await loginAs(mock.app, 'operator');
    const expired = await operator.post('/__mock/sessions/expire', {
      body: { username: 'operator' },
    });
    expect(at(expired.body, 'expired')).toBe(1);
    // cookie 还在，但服务端已经不认。
    expect(operator.cookie('at_dash_sess')).toBeDefined();
    expect(await statusOf(operator.get('/api/agentteams/version/'))).toBe(401);
    expect(await bodyOf(operator.get('/api/auth/session/'))).toEqual({
      authenticated: false,
    });
  });

  it('controller /me 查询失败时 Matrix 轨会话的 session 接口回 503', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    await control('/__mock/auth', { identityLookupDown: true });
    const reply = await viewer.get('/api/auth/session/');
    expect(reply.status).toBe(503);
    expect(reply.body).toEqual({ error: 'Controller identity lookup failed' });
  });
});

describe('403：两个 RBAC 助手的响应体', () => {
  it('levelOnly：级别不足时带 resourceType 的文案', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const denied = await viewer.put(
      '/api/agentteams/__test/level-only/team-a/',
      { body: {} },
    );
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({
      success: false,
      error: '权限等级 1 不允许 "update" gateway.consumer 操作',
      action: 'update',
      resourceType: 'gateway.consumer',
      resourceName: 'team-a',
    });

    const operator = await loginAs(mock.app, 'operator');
    const stillDenied = await operator.put(
      '/api/agentteams/__test/level-only/team-a/',
      { body: {} },
    );
    expect(at(stillDenied.body, 'error')).toBe(
      '权限等级 2 不允许 "update" gateway.consumer 操作',
    );

    const admin = await loginAs(mock.app, 'admin');
    const allowed = await admin.put(
      '/api/agentteams/__test/level-only/team-a/',
      {
        body: {},
      },
    );
    expect(allowed.status).toBe(200);
  });

  it('serverSide：级别 1 不能 wake，级别 2 能 wake 不能 delete，级别 3 都能', async () => {
    const wake = '/api/agentteams/__test/workers/coder/wake/';
    const remove = '/api/agentteams/__test/workers/coder/';

    const viewer = await loginAs(mock.app, 'viewer');
    const viewerWake = await viewer.post(wake);
    expect(viewerWake.status).toBe(403);
    expect(viewerWake.body).toEqual({
      success: false,
      error: '权限等级 1 不允许 "wake" 操作',
      action: 'wake',
      resourceType: 'worker',
      resourceName: 'coder',
    });

    const operator = await loginAs(mock.app, 'operator');
    expect(await statusOf(operator.post(wake))).toBe(200);
    const operatorDelete = await operator.delete(remove);
    expect(operatorDelete.status).toBe(403);
    expect(at(operatorDelete.body, 'error')).toBe(
      '权限等级 2 不允许 "delete" 操作',
    );

    const admin = await loginAs(mock.app, 'admin');
    expect(await statusOf(admin.delete(remove))).toBe(200);
  });
});

describe('无状态部署（DASHBOARD_STATELESS=1）', () => {
  beforeEach(async () => {
    await control('/__mock/deployment', { authMode: 'stateless' });
  });

  const bearer = (token: string): Record<string, string> => ({
    authorization: `Bearer ${token}`,
    'x-agentteams-homeserver': HOMESERVER,
  });

  it('l1 / l2 / l3 用 static-login 换 token，session 报级别 3 / 2 / 1 与 teams', async () => {
    const client = new Client(mock.app);
    const expected = { l1: 3, l2: 2, l3: 1 } as const;
    for (const [name, level] of Object.entries(expected)) {
      const login = await client.post('/api/matrix/static-login/', {
        body: {
          homeserver: HOMESERVER,
          username: name,
          password: `${name}pass`,
        },
      });
      expect(login.status).toBe(200);
      const token = String(at(login.body, 'access_token'));
      const session = await client.get('/api/auth/session/', {
        headers: bearer(token),
      });
      expect(session.body).toMatchObject({
        authenticated: true,
        username: name,
        level,
        mode: 'stateless',
      });
      expect(Array.isArray(at(session.body, 'teams'))).toBe(true);

      const version = await client.get('/api/agentteams/version/', {
        headers: bearer(token),
      });
      expect(version.status).toBe(200);
      expect(version.headers.get('x-agentteams-auth-mode')).toBe('stateless');
    }
  });

  it('session 的三种未认证原因', async () => {
    const client = new Client(mock.app);
    expect(await bodyOf(client.get('/api/auth/session/'))).toEqual({
      authenticated: false,
      reason: 'no-credential',
    });
    const invalid = await client.get('/api/auth/session/', {
      headers: bearer('mx-expired'),
    });
    expect(invalid.body).toEqual({
      authenticated: false,
      reason: 'invalid',
      detail:
        '该凭据在当前 Controller 上无可用权限（token 可能已过期或账号未创建 Human CR）',
    });
    const unreachable = await client.get('/api/auth/session/', {
      headers: bearer('mx-unreachable'),
    });
    expect(unreachable.body).toEqual({
      authenticated: false,
      reason: 'unreachable',
      detail: 'fetch failed',
    });
  });

  it('数据面：无凭据 401、凭据失效 401（带 detail）、后端不可达 503、服务端零凭据的能力 501', async () => {
    const client = new Client(mock.app);
    const none = await client.get('/api/agentteams/version/');
    expect(none.status).toBe(401);
    expect(none.body).toEqual({ error: 'Unauthorized' });

    const invalid = await client.get('/api/agentteams/version/', {
      headers: bearer('mx-expired'),
    });
    expect(invalid.status).toBe(401);
    expect(at(invalid.body, 'error')).toBe('凭据无效或已失效，请重新登录');

    const unreachable = await client.get('/api/agentteams/version/', {
      headers: bearer('mx-unreachable'),
    });
    expect(unreachable.status).toBe(503);
    expect(at(unreachable.body, 'error')).toBe('无法解析身份（后端不可达）');

    const degraded = await client.get('/api/agentteams/storage/__test/', {
      headers: bearer('mock-controller-token'),
    });
    expect(degraded.status).toBe(501);
    expect(degraded.body).toMatchObject({
      success: false,
      code: 'STATIC_MODE_UNAVAILABLE',
      capability: 'storage',
    });

    const mode = await client.get('/api/agentteams/mode/');
    expect(mode.body).toMatchObject({
      authMode: 'stateless',
      defaultHomeservers: [HOMESERVER],
    });
  });
});

describe('关闭鉴权（AGENTTEAMS_AUTH_DISABLED）', () => {
  it('不登录也能访问，身份为 local-admin（级别 3），并带 x-agentteams-auth-mode 头', async () => {
    await control('/__mock/deployment', { authDisabled: true });
    const client = new Client(mock.app);
    const reply = await client.delete('/api/agentteams/__test/workers/coder/');
    expect(reply.status).toBe(200);
    expect(reply.headers.get('x-agentteams-auth-mode')).toBe('disabled');
  });
});
