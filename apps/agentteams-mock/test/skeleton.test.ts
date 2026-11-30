import type { MockAppInstance } from '../src/app';

import { afterEach, describe, expect, it } from 'vitest';

import { json } from '../src/http/respond';
import {
  at,
  bodyOf,
  Client,
  createTestApp,
  list,
  loginAs,
  mxid,
  roomId,
  roomPath,
  send,
  statusOf,
  text,
  waitFor,
} from './helpers';

const LOBBY = roomId('lobby');
const CODER_DM = roomId('coder');

let mock: MockAppInstance;

afterEach(() => {
  mock.ctx.reset();
});

// 用 `zz-…` 这种任何盘点文档里都没有的路径：后续任务往 resources / platform 里补路由时，
// 这里的断言不会跟着失效。
describe('未实现的路径', () => {
  it('回 501 + 可识别的 JSON（含方法与路径），并记进 /__mock/unimplemented', async () => {
    mock = createTestApp();
    const viewer = await loginAs(mock.app, 'viewer');

    const first = await viewer.get(
      '/api/agentteams/zz-not-implemented/?fields=spec',
    );
    expect(first.status).toBe(501);
    expect(first.body).toEqual({
      error: 'mock: GET /api/agentteams/zz-not-implemented is not implemented',
      code: 'MOCK_UNIMPLEMENTED',
      method: 'GET',
      path: '/api/agentteams/zz-not-implemented',
    });
    await viewer.get('/api/agentteams/zz-not-implemented');
    const post = await viewer.post(
      '/api/agentteams/zz-not-implemented/alpha/members/',
      {
        body: { name: 'coder' },
      },
    );
    expect(post.status).toBe(501);
    expect(at(post.body, 'method')).toBe('POST');

    // 不需要登录也是 501（先于登录守卫，方便一眼看出是 mock 没做）。
    const anonymous = await new Client(mock.app).get(
      '/api/agentteams/zz-other/',
    );
    expect(anonymous.status).toBe(501);
    // 已实现路径上用了源里没导出的方法：405 空体（Next 的行为），不算「mock 没做」。
    const wrongMethod = await viewer.delete('/api/dashboard/runtime/');
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.text).toBe('');

    const report = await viewer.get('/__mock/unimplemented');
    expect(at(report.body, 'count')).toBe(3);
    const entries = list(report.body, 'unimplemented');
    expect(entries[0]).toMatchObject({
      method: 'GET',
      path: '/api/agentteams/zz-not-implemented',
      count: 2,
    });
    expect(
      entries.map((entry) => `${at(entry, 'method')} ${at(entry, 'path')}`),
    ).toEqual([
      'GET /api/agentteams/zz-not-implemented',
      'POST /api/agentteams/zz-not-implemented/alpha/members',
      'GET /api/agentteams/zz-other',
    ]);

    // /api 之外的路径不归 mock 管。
    expect(await statusOf(viewer.get('/not-api'))).toBe(404);
  });
});

describe('路径形式（尾斜杠 / base path / 跨域）', () => {
  it('尾斜杠：两种写法的响应逐字节相同', async () => {
    mock = createTestApp();
    const admin = await loginAs(mock.app, 'admin');
    for (const path of [
      '/api/auth/session',
      '/api/agentteams/mode',
      '/api/agentteams/version',
      '/api/agentteams/cluster-status',
      '/api/dashboard/runtime',
      '/api/dashboard/latest-versions',
      '/api/dashboard-build',
      '/api/higress/ai-providers',
      '/api/higress/ai-routes',
    ]) {
      const bare = await admin.get(path);
      const slashed = await admin.get(`${path}/`);
      expect(bare.status).toBe(200);
      expect(slashed.status).toBe(200);
      expect(slashed.text).toBe(bare.text);
    }
  });

  it('base path：带前缀与不带前缀都能访问，/__mock 不带前缀', async () => {
    mock = createTestApp({ basePath: '/dashboard/' });
    const client = new Client(mock.app);
    const login = await client.post('/dashboard/api/auth/login/', {
      body: { username: 'admin', password: 'admin123' },
    });
    expect(login.status).toBe(200);
    expect(
      await statusOf(client.get('/dashboard/api/agentteams/version/')),
    ).toBe(200);
    expect(await statusOf(client.get('/api/agentteams/version/'))).toBe(200);

    const unimplemented = await client.get(
      '/dashboard/api/agentteams/zz-not-implemented/',
    );
    expect(unimplemented.status).toBe(501);
    expect(at(unimplemented.body, 'path')).toBe(
      '/api/agentteams/zz-not-implemented',
    );

    const plugins = await client.get('/dashboard/api/dashboard/plugins/');
    // 缺省种子预装的示例插件：manifestUrl 带 basePath。
    expect(plugins.body).toEqual({
      plugins: [
        {
          id: 'mock-sample',
          manifestUrl: '/dashboard/plugins/mock-sample/plugin.json',
        },
      ],
    });
    expect(await statusOf(client.get('/__mock/state'))).toBe(200);
    expect(await statusOf(client.get('/dashboard/__mock/state'))).toBe(404);
  });

  it('跨域预检：回显 Origin 并允许凭据', async () => {
    mock = createTestApp();
    const reply = await mock.app.request('/api/auth/login/', {
      method: 'OPTIONS',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'POST',
        'access-control-request-headers':
          'authorization,content-type,x-agentteams-homeserver',
      },
    });
    expect(reply.status).toBe(204);
    // 请求头原样放行（无状态模式的 x-agentteams-homeserver 也在内）。
    expect(reply.headers.get('access-control-allow-headers')).toBe(
      'authorization,content-type,x-agentteams-homeserver',
    );
    expect(reply.headers.get('access-control-allow-origin')).toBe(
      'http://localhost:5173',
    );
    expect(reply.headers.get('access-control-allow-credentials')).toBe('true');
  });
});

describe('reset 的可重复性', () => {
  /** 一段覆盖登录、同步、发送、机器人回复、分页、搜索、控制面写入的固定脚本。 */
  async function script(app: MockAppInstance): Promise<string[]> {
    const out: string[] = [];
    const record = (reply: { status: number; text: string }) => {
      out.push(`${reply.status} ${reply.text}`);
    };
    const client = new Client(app.app);
    record(await client.login('admin', 'admin123'));
    record(await client.get('/api/auth/session/'));
    const initial = await client.sync();
    record(initial);
    const since = text(initial.body, 'next_batch');

    record(
      await client.matrix('PUT', roomPath(CODER_DM, 'send'), {
        body: { msgtype: 'm.text', body: '重复性测试' },
      }),
    );
    await waitFor(
      () =>
        app.ctx.bot.listStreams().length === 1 &&
        app.ctx.bot.listStreams().every((stream) => !stream.open),
    );
    record(await client.sync(since));
    record(
      await client.matrix('GET', roomPath(LOBBY, 'messages'), {
        query: { dir: 'b', limit: 30 },
      }),
    );
    record(
      await client.matrix('GET', '/api/matrix/search/', {
        query: { search_term: '登录' },
      }),
    );
    record(await client.matrix('GET', roomPath(CODER_DM, 'members')));
    record(
      await client.post('/api/higress/ai-providers/', {
        body: { name: 'p1', type: 'openai', tokens: ['sk-1'] },
      }),
    );
    record(await client.get('/api/higress/ai-providers/'));
    record(await client.get('/api/dashboard/runtime/'));
    record(await client.get('/api/dashboard-build'));
    record(await client.get('/api/agentteams/setup/backends/'));
    record(await client.get('/api/agentteams/zz-not-implemented/'));
    record(await client.get('/__mock/state'));
    record(await client.get('/__mock/requests'));
    return out;
  }

  it('reset 两次，同一请求序列的响应逐字节相同', async () => {
    mock = createTestApp();
    const control = new Client(mock.app);

    // 先把状态弄脏。
    const dirty = await loginAs(mock.app, 'alice');
    await send(dirty, LOBBY, '脏数据');
    await control.post('/__mock/fault', {
      body: { route: 'matrix.sync', preset: '5xx' },
    });
    await control.post('/__mock/deployment', { body: { mode: 'k8s' } });
    await control.post('/__mock/clock', { body: { advance_ms: 5000 } });

    const reset = { body: { dropSessions: true } };
    const firstReset = await control.post('/__mock/reset', reset);
    expect(firstReset.status).toBe(200);
    const first = await script(mock);

    const secondReset = await control.post('/__mock/reset', reset);
    expect(secondReset.text).toBe(firstReset.text);
    const second = await script(mock);

    expect(first).toHaveLength(16);
    expect(first.every((line) => !line.startsWith('5'))).toBe(false); // 含 501
    expect(second).toEqual(first);
    // 全新实例跑同一脚本也一样。
    const fresh = createTestApp();
    expect(await script(fresh)).toEqual(first);
    fresh.ctx.reset();
  });

  it('reset 清掉故障、请求日志、定时器与运行期数据；未实现记录保留', async () => {
    mock = createTestApp();
    const admin = await loginAs(mock.app, 'admin');
    const before = mock.ctx.state.matrix.rooms[CODER_DM]?.timeline.length ?? 0;

    await admin.get('/api/agentteams/zz-not-implemented/');
    await admin.post('/__mock/fault', {
      body: { route: 'matrix.sync', action: 'hang' },
    });
    const hung = admin.sync(undefined, 0);
    await send(admin, CODER_DM, '马上被 reset 的消息');
    expect(mock.ctx.timers.pending).toBeGreaterThan(0);

    const reset = await admin.post('/__mock/reset');
    expect(reset.status).toBe(200);
    // 挂起的请求被放行（会话默认保留，token 仍有效）。
    expect(await statusOf(hung)).toBe(200);
    expect(mock.ctx.timers.pending).toBe(0);
    expect(mock.ctx.faults.list()).toEqual([]);
    expect(mock.ctx.state.matrix.rooms[CODER_DM]?.timeline.length).toBe(before);
    // 机器人的回复不会在 reset 之后冒出来。
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(mock.ctx.state.matrix.rooms[CODER_DM]?.timeline.length).toBe(before);

    expect(await bodyOf(admin.get('/api/auth/session/'))).toMatchObject({
      authenticated: true,
      username: 'admin',
    });
    const unimplemented = await admin.get('/__mock/unimplemented');
    expect(at(unimplemented.body, 'count')).toBe(1);

    // dropSessions：会话与运行期签发的 token 一起清掉。
    await admin.post('/__mock/reset', { body: { dropSessions: true } });
    expect(await bodyOf(admin.get('/api/auth/session/'))).toEqual({
      authenticated: false,
    });
  });

  it('seed: "empty" 得到没有房间的环境', async () => {
    mock = createTestApp();
    const control = new Client(mock.app);
    await control.post('/__mock/reset', { body: { seed: 'empty' } });
    const admin = await loginAs(mock.app, 'admin');
    const sync = await admin.sync();
    expect(sync.status).toBe(200);
    expect(at(sync.body, 'rooms', 'join')).toEqual({});
    const bad = await control.post('/__mock/reset', { body: { seed: 'x' } });
    expect(bad.status).toBe(400);
  });
});

describe('控制面', () => {
  it('/__mock/state：概览与分 slice 读写', async () => {
    mock = createTestApp();
    const admin = await loginAs(mock.app, 'admin');

    const overview = await admin.get('/__mock/state/');
    expect(overview.status).toBe(200);
    expect(at(overview.body, 'slices')).toEqual([
      'auth',
      'system',
      'matrix',
      'dashboard',
      'higress',
      'resources',
      'workerConfig',
      'workerRuntime',
      'people',
      'catalog',
      'models',
      'assets',
      'projects',
      'governance',
    ]);
    expect(
      list(overview.body, 'rooms').map((room) => at(room, 'room_id')),
    ).toContain(LOBBY);
    expect(list(overview.body, 'sessions')).toEqual([
      { id: 'mock-sess-0001', username: 'admin', level: 3, mode: 'higress' },
    ]);

    const slice = await admin.get('/__mock/state/system');
    expect(at(slice.body, 'state', 'deployment', 'mode')).toBe('embedded');
    expect(await statusOf(admin.get('/__mock/state/nope'))).toBe(404);

    // PATCH 深合并：写进去的值业务接口立刻读得到。
    const patched = await admin.call('PATCH', '/__mock/state/system', {
      body: { controller: { version: '9.9.9' } },
    });
    expect(patched.status).toBe(200);
    const version = await admin.get('/api/agentteams/version/');
    expect(version.body).toEqual({ controller: '9.9.9', kubeMode: 'embedded' });
  });

  it('/__mock/requests：记录方法、路由名、路径、用户、请求体与状态码', async () => {
    mock = createTestApp();
    const admin = await loginAs(mock.app, 'admin');
    await admin.sync();
    await send(admin, LOBBY, '记一笔');
    await admin.get('/__mock/state');

    const log = await admin.get('/__mock/requests');
    const requests = list(log.body, 'requests');
    // 控制面请求不进日志。
    expect(requests.map((entry) => at(entry, 'route'))).toEqual([
      'auth.login',
      'matrix.sync',
      'matrix.send',
    ]);
    expect(requests[2]).toMatchObject({
      n: 3,
      method: 'PUT',
      route: 'matrix.send',
      // 路径按请求原样记录（百分号编码不解码）；要按房间筛选用 room_id。
      path: `/api/matrix/rooms/${encodeURIComponent(LOBBY)}/send`,
      room_id: LOBBY,
      user_id: mxid('admin'),
      body: { msgtype: 'm.text', body: '记一笔' },
      status: 200,
    });

    const filtered = await admin.get('/__mock/requests?route=matrix.*&after=2');
    expect(at(filtered.body, 'count')).toBe(1);
    await admin.delete('/__mock/requests');
    expect(at(await bodyOf(admin.get('/__mock/requests')), 'count')).toBe(0);
  });

  it('/__mock/routes 列出已注册路由；/__mock/clock 拨表；未知控制端点 404', async () => {
    mock = createTestApp({
      extend: (ctx) => {
        ctx.api.get(
          '/api/agentteams/__test/ping',
          (c) => json(c, { ok: true }),
          {
            name: 'test.ping',
          },
        );
      },
    });
    const client = new Client(mock.app);
    const routes = await client.get('/__mock/routes');
    const names = list(routes.body, 'routes').map((route) => at(route, 'name'));
    expect(names).toContain('matrix.sync');
    expect(names).toContain('auth.login');
    expect(names).toContain('test.ping');
    expect(new Set(names).size).toBe(names.length);

    const before = await client.get('/__mock/clock');
    expect(at(before.body, 'clock', 'mode')).toBe('fixed');
    const start = at(before.body, 'clock', 'now') as number;
    expect(start).toBe(Date.UTC(2026, 0, 15, 8, 0, 0));
    const advanced = await client.post('/__mock/clock', {
      body: { advance_ms: 90_000 },
    });
    expect(at(advanced.body, 'clock', 'now')).toBe(start + 90_000);
    const runtime = await client.get('/api/dashboard/runtime/');
    expect(at(runtime.body, 'uptimeSeconds')).toBe(90);

    const unknown = await client.get('/__mock/nope');
    expect(unknown.status).toBe(404);
    expect(at(unknown.body, 'ok')).toBe(false);
    expect(list(unknown.body, 'endpoints').length).toBeGreaterThan(10);
  });
});
