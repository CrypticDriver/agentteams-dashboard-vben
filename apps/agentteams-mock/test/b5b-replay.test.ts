import type { MockAppInstance } from '../src/app';
import type { Reply } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  Client,
  createTestApp,
  HOMESERVER,
  list,
  loginAs,
  roomId,
  statusOf,
} from './helpers';

const REPLAY = '/api/agentteams/replay/export/';
const ROOM = roomId('alpha-lead-dm');
const SEED_ID = '9f2c4a7e1b3d5f60718293a4b5c6d7e8';
const FILE_KEY = 'matrix-messages/_alpha-lead-dm_agentteams.local.jsonl';

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => mock.ctx.reset());

const exportRoom = (
  client: Client,
  body: unknown,
  token = client.matrixToken,
): Promise<Reply> =>
  client.post(REPLAY, {
    body,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });

const lookup = (client: Client, room: string): Promise<Reply> =>
  client.get(`${REPLAY}?room=${encodeURIComponent(room)}`);

describe('#64 回放读取（种子）', () => {
  it('按房间查到种子回放，再凭 id 读出整个回放包', async () => {
    const found = await lookup(admin, ROOM);
    expect(found.status).toBe(200);
    expect(found.headers.get('content-type')).toBe('application/json');
    expect(found.body).toEqual({
      found: true,
      replayId: SEED_ID,
      url: `/replay/${SEED_ID}`,
    });

    const bundle = await admin.get(`${REPLAY}?id=${SEED_ID}`);
    expect(bundle.status).toBe(200);
    expect(at(bundle.body, 'replayId')).toBe(SEED_ID);
    expect(at(bundle.body, 'room')).toBe(ROOM);
    expect(at(bundle.body, 'exportedBy')).toBe('admin');
    expect(at(bundle.body, 'messages')).toBe(9);
    const files = at(bundle.body, 'files');
    expect(Object.keys(files ?? {})).toEqual([FILE_KEY]);
    // 该房间的 HITL 审计（种子 5 条）随包存档，新 → 旧。
    expect(
      list(bundle.body, 'auditEvents').map((event) => at(event, 'id')),
    ).toEqual([
      'audit-seed-0010',
      'audit-seed-0007',
      'audit-seed-0006',
      'audit-seed-0005',
      'audit-seed-0004',
    ]);
  });

  it('房间没有回放 → 404 found:false', async () => {
    const reply = await lookup(admin, roomId('ops'));
    expect(reply.status).toBe(404);
    expect(reply.body).toEqual({ found: false, room: roomId('ops') });
  });

  it('按房间查要等级 2；凭 id 读不看等级', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const allowed = await lookup(operator, ROOM);
    expect(allowed.status).toBe(200);
    const viewer = await loginAs(mock.app, 'viewer');
    const denied = await lookup(viewer, ROOM);
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({
      success: false,
      error: '需要审计权限',
      requiredLevel: 2,
    });
    const byId = await viewer.get(`${REPLAY}?id=${SEED_ID}`);
    expect(byId.status).toBe(200);
  });

  it('没登录也能凭 id 读回放包（链接即凭据）；按房间查仍要登录', async () => {
    const anonymous = new Client(mock.app);
    const byId = await anonymous.get(`${REPLAY}?id=${SEED_ID}`);
    expect(byId.status).toBe(200);
    expect(at(byId.body, 'room')).toBe(ROOM);
    // 路径不带尾斜杠（页面实际发的写法）同样放行。
    expect(
      await statusOf(
        anonymous.get(`/api/agentteams/replay/export?id=${SEED_ID}`),
      ),
    ).toBe(200);
    expect(
      await statusOf(anonymous.get(`${REPLAY}?id=${'0'.repeat(32)}`)),
    ).toBe(404);
    expect(await statusOf(lookup(anonymous, ROOM))).toBe(401);
    expect(
      await statusOf(anonymous.get(`${REPLAY}?id=${SEED_ID}&room=${ROOM}`)),
    ).toBe(401);
    expect(
      await statusOf(
        exportRoom(anonymous, { homeserver: HOMESERVER, room: ROOM }),
      ),
    ).toBe(401);
  });

  it('publicReplayRead 关掉 = 原版 middleware：没登录凭 id 读也是 401', async () => {
    const anonymous = new Client(mock.app);
    await anonymous.post('/__mock/deployment', {
      body: { publicReplayRead: false },
    });
    expect(await statusOf(anonymous.get(`${REPLAY}?id=${SEED_ID}`))).toBe(401);
    expect(await statusOf(admin.get(`${REPLAY}?id=${SEED_ID}`))).toBe(200);
  });

  it('id 不合法 400；不存在 404', async () => {
    const missing = await admin.get(REPLAY);
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({ error: 'invalid replay id' });
    const upper = await admin.get(`${REPLAY}?id=${SEED_ID.toUpperCase()}`);
    expect(upper.status).toBe(400);
    const unknown = await admin.get(`${REPLAY}?id=${'0'.repeat(32)}`);
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({ error: 'replay not found' });
  });

  it('空种子：没有任何回放', async () => {
    await admin.post('/__mock/reset', { body: { seed: 'empty' } });
    const again = await loginAs(mock.app, 'admin');
    const reply = await lookup(again, ROOM);
    expect(reply.status).toBe(404);
  });
});

describe('#63 回放导出', () => {
  it('导出 → 按房间查到新回放 → 凭 id 读出消息与审计', async () => {
    // 先写一条带 room_id 的 HITL 审计：它应当出现在新回放包里。
    await admin.post('/api/agentteams/hitl/audit/', {
      body: { action: 'request', confirmation_id: 'conf-new', room_id: ROOM },
    });
    const reply = await exportRoom(admin, {
      homeserver: HOMESERVER,
      room: ROOM,
    });
    expect(reply.status).toBe(200);
    const replayId = String(at(reply.body, 'replayId'));
    expect(replayId).toMatch(/^[a-f0-9]{32}$/);
    expect(replayId).not.toBe(SEED_ID);
    expect(reply.body).toEqual({
      replayId,
      url: `/replay/${replayId}`,
      messages: 9,
    });

    const found = await lookup(admin, ROOM);
    expect(found.body).toEqual({
      found: true,
      replayId,
      url: `/replay/${replayId}`,
    });

    const bundle = await admin.get(`${REPLAY}?id=${replayId}`);
    expect(bundle.status).toBe(200);
    expect(at(bundle.body, 'createdAt')).toBe(
      new Date(mock.ctx.clock.now()).toISOString(),
    );
    expect(at(bundle.body, 'exportedBy')).toBe('admin');
    const jsonl = String(at(bundle.body, 'files', FILE_KEY));
    const lines = jsonl.trim().split('\n');
    expect(lines).toHaveLength(9);
    const first: unknown = JSON.parse(lines[0] ?? '{}');
    expect(at(first, 'type')).toBe('m.room.message');
    expect(Object.keys(first ?? {}).slice(0, 5)).toEqual([
      'event_id',
      'type',
      'sender',
      'timestamp',
      'time',
    ]);
    const audit = list(bundle.body, 'auditEvents');
    expect(audit).toHaveLength(6);
    expect(at(audit[0], 'entity_name')).toBe('conf-new');
  });

  it('同一串操作得到同一个 replayId（计数器派生，reset 后归零）', async () => {
    const first = await exportRoom(admin, {
      homeserver: HOMESERVER,
      room: ROOM,
    });
    await admin.post('/__mock/reset', { body: {} });
    const again = await loginAs(mock.app, 'admin');
    const second = await exportRoom(again, {
      homeserver: HOMESERVER,
      room: ROOM,
    });
    expect(at(second.body, 'replayId')).toBe(at(first.body, 'replayId'));
  });

  it('sinceEpochSec 只导出起点之后的消息', async () => {
    const since = mock.ctx.clock.now() / 1000 - 1000;
    const reply = await exportRoom(admin, {
      homeserver: HOMESERVER,
      room: ROOM,
      sinceEpochSec: since,
    });
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'messages')).toBeLessThan(9);
    expect(at(reply.body, 'messages')).toBeGreaterThan(0);
  });

  it('等级 1 也能导出自己加入的房间（只要求登录）', async () => {
    const alice = await loginAs(mock.app, 'alice');
    const reply = await exportRoom(alice, {
      homeserver: HOMESERVER,
      room: roomId('alice-notes'),
    });
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'messages')).toBe(2);
  });

  it('没加入的房间 / 起点之后没有消息 → 502', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const foreign = await exportRoom(operator, {
      homeserver: HOMESERVER,
      room: roomId('beta-team'),
    });
    expect(foreign.status).toBe(502);
    expect(foreign.body).toEqual({
      error: 'no messages exported for the given room filter',
    });
    const future = await exportRoom(admin, {
      homeserver: HOMESERVER,
      room: ROOM,
      sinceEpochSec: mock.ctx.clock.now() / 1000 + 60,
    });
    expect(future.status).toBe(502);
  });

  it('homeserver 不可达 / token 无效 → 502 带上游错误', async () => {
    const down = await exportRoom(admin, {
      homeserver: 'http://down',
      room: ROOM,
    });
    expect(down.status).toBe(502);
    expect(down.body).toEqual({ error: 'fetch failed' });
    const bad = await exportRoom(
      admin,
      { homeserver: HOMESERVER, room: ROOM },
      'not-a-token',
    );
    expect(bad.status).toBe(502);
    expect(bad.body).toEqual({
      error:
        'Matrix API 401 on joined_rooms: {"errcode":"M_UNKNOWN_TOKEN","error":"Invalid access token","soft_logout":false}',
    });
    const bundles = mock.ctx.state.governance.replay.bundles;
    expect(bundles).toHaveLength(1);
  });

  it('请求体 / 凭据校验', async () => {
    const broken = await exportRoom(admin, '{oops');
    expect(broken.status).toBe(400);
    expect(broken.body).toEqual({ error: 'Invalid JSON body' });
    const noRoom = await exportRoom(admin, { homeserver: HOMESERVER });
    expect(noRoom.status).toBe(400);
    expect(noRoom.body).toEqual({ error: 'homeserver and room are required' });
    const noServer = await exportRoom(admin, { room: ROOM });
    expect(noServer.status).toBe(400);
    const noToken = await exportRoom(
      admin,
      { homeserver: HOMESERVER, room: ROOM },
      '',
    );
    expect(noToken.status).toBe(401);
    expect(noToken.body).toEqual({ error: 'Missing Matrix access token' });
  });
});
