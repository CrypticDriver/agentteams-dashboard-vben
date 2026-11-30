import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { findWorker } from '../src/state/resource-lookup';
import {
  at,
  bodyOf,
  Client as Browser,
  createTestApp,
  list,
  loginAs,
  statusOf,
  text,
  waitFor,
} from './helpers';

const API = '/api/agentteams';
const NOW = '2026-01-15T08:00:00.000Z';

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

async function patchAssets(body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/assets', { body });
  expect(reply.status).toBe(200);
}

function denial(
  level: number,
  action: string,
  resourceName: string,
): Record<string, unknown> {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "${action}" mcp 操作`,
    action,
    resourceType: 'mcp',
    resourceName,
  };
}

/** 种子里 Worker 的接入关系：团队取自资源域（不在这里写死）。 */
function workerRef(name: string): { name: string; team?: string } {
  const worker = findWorker(mock.ctx.state, name);
  return worker?.team ? { name, team: worker.team } : { name };
}

const names = (body: unknown): string[] =>
  list(body, 'servers').map((server) => text(server, 'name'));

const catalogEntry = async (name: string): Promise<unknown> => {
  const reply = await admin.get(`${API}/mcp-catalog/`);
  return list(reply.body, 'servers').find(
    (server) => text(server, 'name') === name,
  );
};

describe('mCP 登记表 CRUD (#10–#14)', () => {
  it('种子：三个 Server，按名字排序，字段原样', async () => {
    const reply = await admin.get(`${API}/mcps/`);
    expect(reply.status).toBe(200);
    expect(names(reply.body)).toEqual([
      'filesystem-sse',
      'flaky-search',
      'github-mcp',
    ]);
    expect(at(reply.body, 'servers', 0)).toMatchObject({
      name: 'filesystem-sse',
      url: 'http://mcp-fs.internal:9000/sse',
      transport: 'sse',
      type: 'sse-proxy',
      timeout: 30,
      headers: { Authorization: 'Bearer fs-token' },
      description: '团队共享盘只读访问',
    });
    const detail = await admin.get(`${API}/mcps/github-mcp/`);
    expect(detail.status).toBe(200);
    expect(detail.body).toEqual(at(reply.body, 'servers', 2));
  });

  it('新建 → 列表 / 详情 / 目录 / 桶对象都能读到；更新、删除同样处处生效', async () => {
    const created = await admin.post(`${API}/mcps/`, {
      body: {
        name: 'jira',
        url: 'https://mcp.example.com/jira',
        transport: 'streaminghttp',
        timeout: 20,
        headers: { Authorization: 'Bearer j' },
        description: '工单',
      },
    });
    expect(created.status).toBe(201);
    expect(created.body).toEqual({
      success: true,
      name: 'jira',
      url: 'https://mcp.example.com/jira',
      transport: 'streaminghttp',
      timeout: 20,
      headers: { Authorization: 'Bearer j' },
      description: '工单',
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(names(await bodyOf(admin.get(`${API}/mcps/`)))).toEqual([
      'filesystem-sse',
      'flaky-search',
      'github-mcp',
      'jira',
    ]);
    const stored = {
      name: 'jira',
      url: 'https://mcp.example.com/jira',
      transport: 'streaminghttp',
      timeout: 20,
      headers: { Authorization: 'Bearer j' },
      description: '工单',
      createdAt: NOW,
      updatedAt: NOW,
    };
    expect(await bodyOf(admin.get(`${API}/mcps/jira/`))).toEqual(stored);
    expect(await catalogEntry('jira')).toEqual({
      name: 'jira',
      source: 'registry',
      transport: 'streaminghttp',
      url: 'https://mcp.example.com/jira',
      timeout: 20,
      workers: [],
    });
    // 登记表就是主桶里的对象：桶浏览器里能看到、下载到同一份 JSON。
    const object = await admin.get(
      `${API}/storage/download/?bucket=agentteams-fs&key=mcp-servers%2Fjira.json`,
    );
    expect(object.status).toBe(200);
    expect(object.body).toEqual(stored);

    await control('/__mock/clock', { advance_ms: 60_000 });
    const updated = await admin.put(`${API}/mcps/jira/`, {
      body: { url: 'http://jira.internal/sse', transport: 'sse', timeout: 45 },
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toEqual({
      success: true,
      ...stored,
      url: 'http://jira.internal/sse',
      transport: 'sse',
      timeout: 45,
      updatedAt: '2026-01-15T08:01:00.000Z',
    });
    expect(await bodyOf(admin.get(`${API}/mcps/jira/`))).toMatchObject({
      url: 'http://jira.internal/sse',
      transport: 'sse',
      timeout: 45,
      description: '工单',
      createdAt: NOW,
      updatedAt: '2026-01-15T08:01:00.000Z',
    });
    expect(await catalogEntry('jira')).toMatchObject({
      transport: 'sse',
      url: 'http://jira.internal/sse',
      timeout: 45,
    });

    const removed = await admin.delete(`${API}/mcps/jira/`);
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ success: true });
    expect(names(await bodyOf(admin.get(`${API}/mcps/`)))).not.toContain(
      'jira',
    );
    const gone = await admin.get(`${API}/mcps/jira/`);
    expect(gone.status).toBe(404);
    expect(gone.body).toEqual({ error: 'MCP 服务器不存在' });
    expect(await catalogEntry('jira')).toBeUndefined();
    // 再删一次仍是 200（S3 语义）。
    expect(await statusOf(admin.delete(`${API}/mcps/jira/`))).toBe(200);
  });

  it('同名再建直接覆盖，不报冲突', async () => {
    const reply = await admin.post(`${API}/mcps/`, {
      body: {
        name: 'github-mcp',
        url: 'https://new.example.com/gh',
        transport: 'sse',
      },
    });
    expect(reply.status).toBe(201);
    expect(await bodyOf(admin.get(`${API}/mcps/github-mcp/`))).toEqual({
      name: 'github-mcp',
      url: 'https://new.example.com/gh',
      transport: 'sse',
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(
      list(await bodyOf(admin.get(`${API}/mcps/`)), 'servers'),
    ).toHaveLength(3);
  });

  it('校验错误：请求体、名字、URL、transport、不存在', async () => {
    const post = (body: unknown) => admin.post(`${API}/mcps/`, { body });
    const invalid = await post('nope');
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ error: '请求体格式错误' });

    const badName = await post({
      name: 'a b',
      url: 'http://x',
      transport: 'sse',
    });
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({
      error: 'MCP 服务器名称不合法（仅允许字母、数字、点、下划线、连字符）',
    });
    const badUrl = await post({ name: 'x', url: 'ftp://x', transport: 'sse' });
    expect(badUrl.status).toBe(400);
    expect(badUrl.body).toEqual({
      error: 'MCP 服务器 URL 须为有效的 HTTP(S) 地址',
    });
    const badTransport = await post({
      name: 'x',
      url: 'http://x',
      transport: 'ws',
    });
    expect(badTransport.status).toBe(400);
    expect(badTransport.body).toEqual({
      error: 'transport 须为 "sse" 或 "streaminghttp"',
    });

    const put = (name: string, body: unknown) =>
      admin.put(`${API}/mcps/${name}/`, { body });
    expect(await bodyOf(put('github-mcp', 'nope'))).toEqual({
      error: '请求体格式错误',
    });
    const missing = await put('nope', { url: 'http://x' });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: 'MCP 服务器不存在' });
    const putUrl = await put('github-mcp', { url: 'ftp://x' });
    expect(putUrl.status).toBe(400);
    expect(putUrl.body).toEqual({ error: 'URL 须为有效的 HTTP(S) 地址' });
    const putTransport = await put('github-mcp', { transport: 'ws' });
    expect(putTransport.status).toBe(400);
    expect(putTransport.body).toEqual({
      error: 'transport 须为 "sse" 或 "streaminghttp"',
    });

    const badParam = await admin.get(
      `${API}/mcps/${encodeURIComponent('a b')}/`,
    );
    expect(badParam.status).toBe(400);
    expect(badParam.body).toEqual({ error: 'Invalid MCP server name' });
    expect(names(await bodyOf(admin.get(`${API}/mcps/`)))).toHaveLength(3);
  });

  it('等级 1 / 2 可读不可写，拒绝体与源一致且登记表不变', async () => {
    for (const [name, level] of [
      ['viewer', 1],
      ['operator', 2],
    ] as const) {
      const client = await loginAs(mock.app, name);
      expect(await statusOf(client.get(`${API}/mcps/`))).toBe(200);
      expect(await statusOf(client.get(`${API}/mcps/github-mcp/`))).toBe(200);
      expect(await statusOf(client.get(`${API}/mcp-catalog/`))).toBe(200);

      const create = await client.post(`${API}/mcps/`, {
        body: { name: 'sneaky', url: 'http://x', transport: 'sse' },
      });
      expect(create.status).toBe(403);
      expect(create.body).toEqual(denial(level, 'create', 'sneaky'));
      const unnamed = await client.post(`${API}/mcps/`, { body: {} });
      expect(unnamed.body).toEqual(denial(level, 'create', 'new-mcp'));
      const update = await client.put(`${API}/mcps/github-mcp/`, {
        body: { timeout: 1 },
      });
      expect(update.status).toBe(403);
      expect(update.body).toEqual(denial(level, 'update', 'github-mcp'));
      const remove = await client.delete(`${API}/mcps/github-mcp/`);
      expect(remove.status).toBe(403);
      expect(remove.body).toEqual(denial(level, 'delete', 'github-mcp'));
    }
    expect(names(await bodyOf(admin.get(`${API}/mcps/`)))).toEqual([
      'filesystem-sse',
      'flaky-search',
      'github-mcp',
    ]);
    const anonymous = new Browser(mock.app);
    expect(await statusOf(anonymous.get(`${API}/mcps/`))).toBe(401);
  });

  it('对象存储没配：503；空种子：空列表', async () => {
    await patchAssets({ storage: { configured: false } });
    for (const pending of [
      admin.get(`${API}/mcps/`),
      admin.get(`${API}/mcps/github-mcp/`),
      admin.post(`${API}/mcps/`, { body: {} }),
      admin.put(`${API}/mcps/github-mcp/`, { body: {} }),
      admin.delete(`${API}/mcps/github-mcp/`),
    ]) {
      const reply = await pending;
      expect(reply.status).toBe(503);
      expect(reply.body).toEqual({ error: 'MinIO 未配置' });
    }

    await control('/__mock/reset', { seed: 'empty' });
    const fresh = await loginAs(mock.app, 'admin');
    expect(await bodyOf(fresh.get(`${API}/mcps/`))).toEqual({ servers: [] });
    expect(await bodyOf(fresh.get(`${API}/mcp-catalog/`))).toEqual({
      servers: [],
    });
  });
});

describe('mCP 部署目录 GET /mcp-catalog (#9)', () => {
  it('种子：登记表 ∪ 仅在 Worker spec 里的 Server，带接入的 Worker', async () => {
    const reply = await admin.get(`${API}/mcp-catalog/`);
    expect(reply.status).toBe(200);
    const servers = list(reply.body, 'servers');
    // 接入关系现在从 Worker spec 派生：alpha-lead 的 spec 里另有 `ctx7`、`github` 两个
    // 只在 spec 里的 Server，排在目录里（按名字排序）。
    expect(servers.map((server) => text(server, 'name'))).toEqual([
      'ctx7',
      'filesystem-sse',
      'flaky-search',
      'github',
      'github-mcp',
      'legacy-search',
    ]);
    expect(servers[0]).toEqual({
      name: 'ctx7',
      source: 'worker-spec',
      transport: 'http',
      url: 'http://mcp',
      workers: [workerRef('alpha-lead')],
    });
    expect([servers[1], servers[2], servers[4]]).toEqual([
      {
        name: 'filesystem-sse',
        source: 'both',
        transport: 'sse',
        url: 'http://mcp-fs.internal:9000/sse',
        timeout: 30,
        workers: [workerRef('beta-lead')],
      },
      {
        name: 'flaky-search',
        source: 'registry',
        transport: 'streaminghttp',
        url: 'http://mcp-unreachable.internal:8080/mcp',
        timeout: 5,
        workers: [],
      },
      {
        name: 'github-mcp',
        source: 'both',
        transport: 'streaminghttp',
        url: 'https://mcp.example.com/github',
        trusted: true,
        workers: [workerRef('coder'), workerRef('reviewer')],
      },
    ]);
    expect(workerRef('coder')).toEqual({ name: 'coder', team: 'alpha' });
    // legacy-search 只在 Worker spec 里；引用它的 Worker 存在时才列出。
    const legacyWorker = findWorker(mock.ctx.state, 'night-owl');
    const legacy = servers.find(
      (server) => text(server, 'name') === 'legacy-search',
    );
    expect(Boolean(legacy)).toBe(Boolean(legacyWorker));
    expect(legacy).toEqual({
      name: 'legacy-search',
      source: 'worker-spec',
      transport: 'sse',
      url: 'http://search.internal:8080/sse',
      timeout: 30,
      workers: [workerRef('night-owl')],
    });
  });

  it('worker 的 spec 去掉 MCP 或 Worker 被删除后，接入关系从目录里消失', async () => {
    // 接入关系从 Worker spec 派生：改 spec 立刻反映。
    await admin.put(`${API}/workers/coder/`, { body: { mcpServers: [] } });
    await admin.put(`${API}/workers/beta-lead/`, { body: { mcpServers: [] } });
    expect(await catalogEntry('github-mcp')).toMatchObject({
      source: 'both',
      workers: [workerRef('reviewer')],
    });
    expect(await catalogEntry('filesystem-sse')).toMatchObject({
      source: 'registry',
      workers: [],
    });

    // 开关里额外加的接入关系（spec 之外）随 `worker.deleted` 清掉；
    // 只在 spec 里的 Server 在最后一个引用它的 Worker 删除后不再列出。
    await patchAssets({
      mcp: { workerRefs: { 'flaky-search': ['night-owl'] } },
    });
    expect(await catalogEntry('flaky-search')).toMatchObject({
      source: 'both',
      workers: [workerRef('night-owl')],
    });
    const timing = await admin.call('PATCH', '/__mock/state/resources', {
      body: { timing: { deleteMs: 5 } },
    });
    expect(timing.status).toBe(200);
    expect(await statusOf(admin.delete(`${API}/workers/night-owl/`))).toBe(204);
    await waitFor(() => findWorker(mock.ctx.state, 'night-owl') === undefined);
    expect(await catalogEntry('legacy-search')).toBeUndefined();
    expect(await catalogEntry('flaky-search')).toMatchObject({
      source: 'registry',
      workers: [],
    });
    const assets = await admin.get('/__mock/state/assets');
    expect(at(assets.body, 'state', 'mcp', 'workerRefs')).toEqual({
      'flaky-search': [],
    });
  });

  it('旧 Controller 没有这个端点：纯文本 404；controller 不可达：502', async () => {
    await patchAssets({ mcp: { catalogSupported: false } });
    const missing = await admin.get(`${API}/mcp-catalog/`);
    expect(missing.status).toBe(404);
    expect(missing.text).toBe('404 page not found\n');

    await control('/__mock/deployment', { controllerHealthy: false });
    const down = await admin.get(`${API}/mcp-catalog/`);
    expect(down.status).toBe(502);
    expect(text(down.body, 'error')).toContain('后端地址全部不可达');
    // 登记表是 BFF 直连对象存储，不受 Controller 影响。
    expect(await statusOf(admin.get(`${API}/mcps/`))).toBe(200);
  });
});

describe('mCP 连接测试 POST /mcps/test (#15)', () => {
  const probe = (body: unknown) => admin.post(`${API}/mcps/test/`, { body });

  it('种子端点：成功 / 鉴权失败 / transport 不匹配 / 连不上', async () => {
    const github = await probe({
      url: 'https://mcp.example.com/github',
      transport: 'streaminghttp',
    });
    expect(github.status).toBe(200);
    expect(github.body).toEqual({
      success: true,
      message: '连接成功: github-mcp-server (协议 2025-03-26)',
      statusCode: 200,
      latencyMs: 132,
    });

    const fsUrl = 'http://mcp-fs.internal:9000/sse';
    expect(
      await bodyOf(
        probe({
          url: fsUrl,
          transport: 'sse',
          headers: { authorization: 'Bearer fs-token' },
        }),
      ),
    ).toEqual({
      success: true,
      message: 'SSE 通道已打开: filesystem (协议 2025-03-26)',
      statusCode: 200,
      latencyMs: 86,
    });
    expect(await bodyOf(probe({ url: fsUrl, transport: 'sse' }))).toEqual({
      success: false,
      message: '鉴权失败 (401)：请检查登记配置中的 Authorization 等请求头',
      statusCode: 401,
      latencyMs: 86,
    });
    expect(
      await bodyOf(
        probe({ url: fsUrl, headers: { Authorization: 'Bearer fs-token' } }),
      ),
    ).toEqual({
      success: false,
      message:
        '方法不被允许 (405)：端点不接受 POST 握手，请检查 transport 类型（sse / streaminghttp）',
      statusCode: 405,
      latencyMs: 86,
    });
    expect(
      await bodyOf(probe({ url: 'http://mcp-unreachable.internal:8080/mcp' })),
    ).toEqual({
      success: false,
      message: '无法连接: fetch failed',
      latencyMs: 35,
    });
  });

  it('没登记行为的地址按主机名关键字；超时按请求里的 timeout（上限 30s）', async () => {
    expect(
      await bodyOf(probe({ url: 'https://tools.example.com/mcp' })),
    ).toEqual({
      success: true,
      message: '连接成功: mock-mcp-server (协议 2025-03-26)',
      statusCode: 200,
      latencyMs: 120,
    });
    expect(
      await bodyOf(
        probe({ url: 'http://timeout.example.com/mcp', timeout: 2500 }),
      ),
    ).toEqual({
      success: false,
      message: '连接超时（2500ms）',
      latencyMs: 2500,
    });
    expect(
      await bodyOf(
        probe({ url: 'http://timeout.example.com/mcp', timeout: 99_000 }),
      ),
    ).toEqual({
      success: false,
      message: '连接超时（30000ms）',
      latencyMs: 30_000,
    });
    expect(
      at(
        await bodyOf(probe({ url: 'http://timeout.example.com/mcp' })),
        'message',
      ),
    ).toBe('连接超时（10000ms）');
    expect(
      at(
        await bodyOf(probe({ url: 'http://unauthorized.example.com/mcp' })),
        'statusCode',
      ),
    ).toBe(401);
  });

  it('端点行为改了之后，测试结果跟着变', async () => {
    const url = 'https://mcp.example.com/github';
    await patchAssets({
      mcp: { endpoints: { [url]: { mode: 'status', status: 404 } } },
    });
    expect(await bodyOf(probe({ url }))).toEqual({
      success: false,
      message: '端点不存在 (404)：请检查 MCP Server 地址路径',
      statusCode: 404,
      latencyMs: 132,
    });
    await patchAssets({
      mcp: {
        endpoints: {
          [url]: { mode: 'ok', handshakeError: 'missing serverInfo' },
        },
      },
    });
    expect(await bodyOf(probe({ url }))).toEqual({
      success: false,
      message: '连接成功但 MCP 握手失败: missing serverInfo',
      statusCode: 200,
      latencyMs: 132,
    });
  });

  it('请求体或地址不合法 400；只读账号可用（view 权限）', async () => {
    const invalid = await probe('nope');
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({
      success: false,
      message: '请求体不是合法 JSON',
    });
    const badUrl = await probe({ url: 'mcp.example.com' });
    expect(badUrl.status).toBe(400);
    expect(badUrl.body).toEqual({
      success: false,
      message: 'MCP Server 地址不合法（需以 http:// 或 https:// 开头）',
    });
    const viewer = await loginAs(mock.app, 'viewer');
    expect(
      await statusOf(
        viewer.post(`${API}/mcps/test/`, {
          body: { url: 'https://mcp.example.com/github' },
        }),
      ),
    ).toBe(200);
  });
});
