import type { MockAppInstance } from '../src/app';

import { afterEach, describe, expect, it } from 'vitest';

import { at, Client, createTestApp, list, loginAs } from './helpers';

/**
 * 接缝 7：源（Next.js App Router）里 route 文件存在、但没导出这个方法 → 405 空 body。
 * mock 里这类请求以前落到 501 兜底（被当成「mock 没做」）；现在已注册路径上的其它方法统一回 405，
 * 只有 mock 里根本没有的路径才是 501。
 *
 * 依据：`app/api/agentteams/millforge/[...path]/route.ts`（GET / PUT / POST）、
 * `millforge/index/route.ts`（GET）、`teams/[name]/route.ts`（PUT / DELETE）、
 * `mcps/test/route.ts`（POST）、`mcps/[name]/route.ts`（GET / PUT / DELETE）。
 */
const API = '/api/agentteams';

let mock: MockAppInstance;

afterEach(() => {
  mock.ctx.reset();
});

async function unimplementedCount(client: Client): Promise<unknown> {
  const report = await client.get('/__mock/unimplemented');
  return at(report.body, 'count');
}

describe('源没导出的方法 → 405 空 body', () => {
  it('millforge 的 DELETE / PATCH、teams/:name 的 GET、只读端点上的写：405，body 为空，不计入未实现', async () => {
    mock = createTestApp();
    const admin = await loginAs(mock.app, 'admin');
    const replies = await Promise.all([
      admin.delete(`${API}/millforge/source/`),
      admin.call('PATCH', `${API}/millforge/source/`, { body: {} }),
      admin.call('PATCH', `${API}/millforge/packs/millforge/file/`, {
        body: {},
      }),
      admin.delete(`${API}/millforge/index/`),
      admin.get(`${API}/teams/alpha/`),
      admin.call('PATCH', `${API}/teams/alpha/`, { body: {} }),
      admin.post(`${API}/version/`, { body: {} }),
      admin.delete(`${API}/workers/`),
      admin.put(`${API}/workers/coder/sleep/`, { body: {} }),
      admin.get(`${API}/workers/coder/sleep/`),
    ]);
    expect(replies.map((reply) => [reply.status, reply.text])).toEqual(
      replies.map(() => [405, '']),
    );
    expect(await unimplementedCount(admin)).toBe(0);
    // 请求日志里按 `method-not-allowed` 记，可以和真正的业务路由区分开。
    const log = await admin.get('/__mock/requests?route=method-not-allowed');
    expect(list(log.body, 'requests')).toHaveLength(replies.length);
  });

  it('静态段压过动态段：mcps/test 只有 POST，millforge/index 只有 GET', async () => {
    mock = createTestApp();
    const admin = await loginAs(mock.app, 'admin');
    const refused = await Promise.all([
      admin.get(`${API}/mcps/test/`),
      admin.put(`${API}/mcps/test/`, { body: { url: 'http://x/mcp' } }),
      admin.delete(`${API}/mcps/test/`),
      admin.post(`${API}/millforge/index/`, { body: {} }),
      admin.put(`${API}/millforge/index/`, { body: {} }),
    ]);
    expect(refused.map((reply) => [reply.status, reply.text])).toEqual(
      refused.map(() => [405, '']),
    );
    // 各自导出的那个方法照常工作。
    const probe = await admin.post(`${API}/mcps/test/`, {
      body: { url: 'http://mcp.internal/sse', transport: 'sse' },
    });
    expect(probe.status).not.toBe(405);
    expect(probe.status).toBeLessThan(500);
    const index = await admin.get(`${API}/millforge/index/`);
    expect(index.status).toBe(200);
    // 405 没有写审计（请求没到上游）。
    expect(
      mock.ctx.state.governance.audit.events.filter(
        (event) => !event.id.startsWith('audit-seed-'),
      ),
    ).toEqual([]);
  });

  it('登录守卫先于 405（源的 middleware 先于路由）；/api/agentteams 之外不需要登录', async () => {
    mock = createTestApp();
    const anonymous = new Client(mock.app);
    const guarded = await anonymous.get(`${API}/teams/alpha/`);
    expect(guarded.status).toBe(401);
    const open = await anonymous.delete('/api/dashboard/runtime/');
    expect([open.status, open.text]).toEqual([405, '']);
  });

  it('mock 里没有的路径仍是 501；拆开注册的通配子路径不受影响', async () => {
    mock = createTestApp();
    const admin = await loginAs(mock.app, 'admin');
    const unknown = await admin.get(`${API}/zz-nope/`);
    expect(unknown.status).toBe(501);
    expect(at(unknown.body, 'code')).toBe('MOCK_UNIMPLEMENTED');
    expect(await unimplementedCount(admin)).toBe(1);

    // 源 `channels/[...rest]` 导出 GET / PUT / POST 并自己做白名单：
    // mock 把 `:ch/health` 单独注册成了 GET，POST 仍由通配路由按白名单回 400，而不是 405。
    const health = await admin.post(
      `${API}/workers/alpha-lead/channels/qq/health/`,
      {
        body: {},
      },
    );
    expect(health.status).toBe(400);
    // 源 `workspace-files/[sub]` 导出 GET / PUT：`tree` 只注册了 GET，PUT 由 `:sub` 接住。
    const tree = await admin.put(
      `${API}/workers/alpha-lead/workspace-files/tree/`,
      { body: {} },
    );
    expect(tree.status).not.toBe(405);
    expect(tree.status).not.toBe(501);
    // HEAD 不受影响（按 GET 处理）。
    const head = await admin.call('HEAD', `${API}/version/`);
    expect([head.status, head.text]).toEqual([200, '']);
  });

  it('base path 下同样是 405', async () => {
    mock = createTestApp({ basePath: '/dashboard/' });
    const client = new Client(mock.app);
    const login = await client.post('/dashboard/api/auth/login/', {
      body: { username: 'admin', password: 'admin123' },
    });
    expect(login.status).toBe(200);
    const reply = await client.delete(
      '/dashboard/api/agentteams/millforge/source/',
    );
    expect([reply.status, reply.text]).toEqual([405, '']);
    expect(await unimplementedCount(client)).toBe(0);
  });
});
