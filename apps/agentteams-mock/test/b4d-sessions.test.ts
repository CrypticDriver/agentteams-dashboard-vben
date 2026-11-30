import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SEED_DIRECTORY } from '../src/state/seed/directory';
import {
  at,
  bodyOf,
  createTestApp,
  list,
  loginAs,
  statusOf,
  text,
} from './helpers';

const PROXY_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';

const worker = (name: string, rest: string): string =>
  `/api/agentteams/workers/${name}/${rest}`;

let mock: MockAppInstance;
let admin: Client;
let viewer: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
  viewer = await loginAs(mock.app, 'viewer');
});

afterEach(() => {
  mock.ctx.reset();
});

async function patchRuntime(body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/workerRuntime', {
    body,
  });
  expect(reply.status).toBe(200);
}

async function controllerDown(): Promise<void> {
  await admin.post('/__mock/deployment', {
    body: { controllerHealthy: false },
  });
}

describe('chats（仅 qwenpaw）', () => {
  it('列表：主会话挂在 Leader 私聊房间上，子会话指回主会话', async () => {
    const reply = await viewer.get(worker('alpha-lead', 'chats/'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    const chats = list(reply.body);
    expect(chats.map((chat) => text(chat, 'id'))).toEqual(['c1', 'sub-7f3a']);

    const team = SEED_DIRECTORY.teams.find(
      (item) => item.leaderName === 'alpha-lead',
    );
    const session = `matrix:${team?.leaderDMRoomID ?? ''}`;
    expect(text(chats[0], 'session_id')).toBe(session);
    expect(session).toMatch(/^matrix:!.+:.+$/);
    expect(text(chats[1], 'source')).toBe('spawn');
    expect(text(chats[1], 'parent_session_id')).toBe(session);
    expect(text(chats[0], 'created_at')).toBe('2026-01-15T06:00:00.000Z');
  });

  it('详情带 messages 与 status；status 端点只回状态', async () => {
    const detail = await admin.get(worker('alpha-lead', 'chats/c1/'));
    expect(detail.status).toBe(200);
    expect(text(detail.body, 'status')).toBe('running');
    expect(list(detail.body, 'messages')).toHaveLength(2);
    expect(at(detail.body, 'messages', 1, 'content', 1)).toEqual({
      type: 'tool_call',
      name: 'execute_shell_command',
    });
    expect(
      await bodyOf(admin.get(worker('alpha-lead', 'chats/c1/status/'))),
    ).toEqual({ status: 'running' });
    expect(
      await bodyOf(admin.get(worker('alpha-lead', 'chats/sub-7f3a/status/'))),
    ).toEqual({ status: 'idle' });
  });

  it('非法会话 ID 400（BFF 本地），不存在的会话 404（上游）', async () => {
    const illegal = await admin.get(worker('alpha-lead', 'chats/Bad_ID/'));
    expect(illegal.status).toBe(400);
    expect(illegal.body).toEqual({ error: '非法会话 ID' });
    expect(
      await bodyOf(admin.get(worker('alpha-lead', 'chats/-x/status/'))),
    ).toEqual({ error: '非法会话 ID' });

    const missing = await admin.get(worker('alpha-lead', 'chats/nope/'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ detail: 'Chat not found: nope' });
    expect(
      await statusOf(admin.get(worker('alpha-lead', 'chats/nope/status/'))),
    ).toBe(404);
  });

  it('错误分支：非法名、非 qwenpaw、未知 Worker、Controller 不可达', async () => {
    const badName = await admin.get(
      '/api/agentteams/workers/bad%20name/chats/',
    );
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({ error: '非法 Worker 名' });

    const coder = await admin.get(worker('coder', 'chats/'));
    expect(coder.status).toBe(404);
    expect(coder.body).toEqual({ detail: 'Not Found' });

    const ghost = await admin.get(worker('ghost', 'chats/c1/'));
    expect(ghost.status).toBe(404);
    expect(ghost.body).toEqual({ message: 'worker not found' });

    await controllerDown();
    expect(await statusOf(admin.get(worker('alpha-lead', 'chats/')))).toBe(502);
  });

  it('没在运行的 Worker：列表为空、running 读成 idle；新 Worker 缺省无会话', async () => {
    expect(await bodyOf(admin.get(worker('night-owl', 'chats/')))).toEqual([]);
    await patchRuntime({ offline: { 'alpha-lead': true } });
    expect(await bodyOf(admin.get(worker('alpha-lead', 'chats/')))).toEqual([]);
    expect(
      await bodyOf(admin.get(worker('alpha-lead', 'chats/c1/status/'))),
    ).toEqual({ status: 'idle' });
  });
});

describe('checkpoints（仅 qwenpaw）', () => {
  it('status 与 graph', async () => {
    const status = await viewer.get(
      worker('alpha-lead', 'checkpoints/status/'),
    );
    expect(status.status).toBe(200);
    expect(status.body).toEqual({
      auto_enabled: true,
      has_checkpoints: true,
      workspace_dir: '/root/.qwenpaw/workspace',
    });

    const graph = await viewer.get(worker('alpha-lead', 'checkpoints/graph/'));
    expect(graph.status).toBe(200);
    expect(list(graph.body, 'nodes').map((node) => text(node, 'ref'))).toEqual([
      'r3',
      'r2',
      'r1',
    ]);
    expect(at(graph.body, 'summary')).toEqual({
      total: 3,
      auto: 1,
      snapshots: 1,
      safety: 1,
      heads: 1,
    });
    expect(at(graph.body, 'truncated')).toBeUndefined();
    expect(at(graph.body, 'nodes', 0, 'is_head')).toBe(true);
  });

  it('limit 截断时才带 truncated', async () => {
    const cut = await admin.get(
      worker('alpha-lead', 'checkpoints/graph/?limit=2'),
    );
    expect(list(cut.body, 'nodes')).toHaveLength(2);
    expect(at(cut.body, 'truncated')).toBe(true);
    const whole = await admin.get(
      worker('alpha-lead', 'checkpoints/graph/?limit=200'),
    );
    expect(list(whole.body, 'nodes')).toHaveLength(3);
    expect(at(whole.body, 'truncated')).toBeUndefined();
  });

  it('错误分支：子路径、非 qwenpaw、未运行、新 Worker 的空图', async () => {
    const sub = await admin.get(worker('alpha-lead', 'checkpoints/restore/'));
    expect(sub.status).toBe(400);
    expect(sub.body).toEqual({ error: '不支持的子路径：restore' });

    expect(
      await statusOf(admin.get(worker('coder', 'checkpoints/status/'))),
    ).toBe(404);
    expect(
      await statusOf(admin.get(worker('ghost', 'checkpoints/graph/'))),
    ).toBe(404);

    // night-owl 在种子里是 Sleeping；「未运行」现在跟 phase 走，这里用显式覆盖把它当作在跑。
    await patchRuntime({ offline: { 'night-owl': false } });
    const fresh = await admin.get(worker('night-owl', 'checkpoints/graph/'));
    expect(fresh.body).toEqual({
      nodes: [],
      summary: { total: 0, auto: 0, snapshots: 0, safety: 0, heads: 0 },
    });
    expect(
      at(
        await bodyOf(admin.get(worker('night-owl', 'checkpoints/status/'))),
        'has_checkpoints',
      ),
    ).toBe(false);

    await patchRuntime({ offline: { 'alpha-lead': true } });
    const offline = await admin.get(
      worker('alpha-lead', 'checkpoints/status/'),
    );
    expect(offline.status).toBe(502);
    expect(offline.body).toEqual({ error: 'worker not running' });
  });
});

describe('worker 自注册 MCP', () => {
  it('qwenpaw：available + worker + items（名字复用 MCP 登记表）', async () => {
    const reply = await viewer.get(worker('alpha-lead', 'mcp/'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toContain('application/json');
    // 200 是 BFF 自己拼的，不带代理头。
    expect(reply.headers.get('cache-control')).not.toBe(PROXY_CACHE);
    expect(at(reply.body, 'available')).toBe(true);
    expect(at(reply.body, 'worker')).toBe('alpha-lead');
    expect(list(reply.body, 'items').map((item) => text(item, 'name'))).toEqual(
      ['github-mcp', 'teamharness'],
    );
    expect(at(reply.body, 'items', 0, 'headerKeys')).toEqual(['Authorization']);
    expect(at(reply.body, 'items', 1, 'transport')).toBe('stdio');
  });

  it('新 Worker 为空；未运行为空；其它 runtime 原样透传上游 400', async () => {
    expect(await bodyOf(admin.get(worker('night-owl', 'mcp/')))).toEqual({
      available: true,
      worker: 'night-owl',
      items: [],
    });
    const coder = await admin.get(worker('coder', 'mcp/'));
    expect(coder.status).toBe(400);
    expect(coder.body).toEqual({
      message: 'mcp listing is not supported for runtime openclaw',
    });
    await patchRuntime({ offline: { 'alpha-lead': true } });
    expect(
      at(await bodyOf(admin.get(worker('alpha-lead', 'mcp/'))), 'items'),
    ).toEqual([]);
  });

  it('非法名 400、未知 Worker 404、Controller 不可达 502', async () => {
    const badName = await admin.get('/api/agentteams/workers/bad%20name/mcp/');
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({ error: '非法 Worker 名' });
    expect(await statusOf(admin.get(worker('ghost', 'mcp/')))).toBe(404);
    await controllerDown();
    expect(await statusOf(admin.get(worker('alpha-lead', 'mcp/')))).toBe(502);
  });
});
