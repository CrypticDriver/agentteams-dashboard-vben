import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  createTestApp,
  list,
  loginAs,
  mxid,
  roomId,
  roomPath,
  send,
  statusOf,
  text,
  timeline,
} from './helpers';

/**
 * 接缝 2：新建的 Worker / Team 有聊天房间（资源事件 → Matrix 切片），删除后成员离开。
 * 规则见 `src/matrix/provision.ts`。
 */
const WORKERS = '/api/agentteams/workers/';
const TEAMS = '/api/agentteams/teams/';
const worker = (name: string): string => `/api/agentteams/workers/${name}/`;
const team = (name: string): string => `/api/agentteams/teams/${name}/`;

const SEED_ROOMS = [
  roomId('ops'),
  roomId('alpha-lead-dm'),
  roomId('alpha-team'),
  roomId('proj-login'),
  roomId('coder'),
  roomId('alice-notes'),
  roomId('lobby'),
  roomId('beta-team'),
];

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
  // 删除、创建的延迟迁移立即落地。
  Object.assign(mock.ctx.state.resources.timing, {
    createMs: 0,
    deleteMs: 0,
    teamPendingMs: 0,
  });
});

afterEach(() => {
  mock.ctx.reset();
});

async function joinedRooms(client: Client): Promise<unknown[]> {
  const reply = await client.matrix('GET', '/api/matrix/joined-rooms/');
  expect(reply.status).toBe(200);
  return list(reply.body, 'joined_rooms');
}

/** 房间里的成员 → membership（经 `/members` 接口读）。 */
async function membersOf(room: string): Promise<Record<string, unknown>> {
  const reply = await admin.matrix('GET', roomPath(room, 'members'));
  expect(reply.status).toBe(200);
  const out: Record<string, unknown> = {};
  for (const event of list(reply.body, 'chunk')) {
    out[text(event, 'state_key')] = at(event, 'content', 'membership');
  }
  return out;
}

function memberships(room: string): Record<string, string> {
  const out: Record<string, string> = {};
  const members = mock.ctx.state.matrix.rooms[room]?.members ?? {};
  for (const [userId, entry] of Object.entries(members)) {
    out[userId] = entry.membership;
  }
  return out;
}

async function createWorker(name: string, runtime = 'qwenpaw'): Promise<void> {
  const reply = await admin.post(WORKERS, { body: { name, runtime } });
  expect(reply.status).toBe(201);
}

describe('新建 Worker → Matrix 房间', () => {
  it('建好就有房间：roomID 指向它，admin 与 Worker 已加入，joined-rooms 与 sync 都能看到', async () => {
    const before = await admin.sync();
    const since = text(before.body, 'next_batch');

    const reply = await admin.post(WORKERS, {
      body: { name: 'fresh-one', runtime: 'hermes' },
    });
    expect(reply.status).toBe(201);
    const room = roomId('fresh-one');
    expect(at(reply.body, 'roomID')).toBe(room);
    expect(at(reply.body, 'matrixUserID')).toBe(mxid('fresh-one'));

    // Matrix 身份与种子同一套命名，带 runtime。
    expect(mock.ctx.state.matrix.users[mxid('fresh-one')]).toEqual({
      user_id: mxid('fresh-one'),
      displayname: 'fresh-one',
      kind: 'worker',
      runtime: 'hermes',
    });
    expect(mock.ctx.state.matrix.rooms[room]?.creator).toBe(mxid('manager'));
    expect(await membersOf(room)).toEqual({
      [mxid('admin')]: 'join',
      [mxid('fresh-one')]: 'join',
    });
    expect(await joinedRooms(admin)).toContain(room);

    // 增量 sync 把新房间作为 join 带出来；能在里面发消息。
    const delta = await admin.sync(since);
    expect(Object.keys(at(delta.body, 'rooms', 'join') ?? {})).toContain(room);
    const eventId = await send(admin, room, '你好');
    const after = await admin.sync(text(delta.body, 'next_batch'));
    expect(timeline(after.body, room).map((e) => text(e, 'event_id'))).toEqual([
      eventId,
    ]);

    // Controller 侧单读与列表给出同一个 roomID。
    expect(at(await admin.get(worker('fresh-one')), 'body', 'roomID')).toBe(
      room,
    );
  });

  it('不是房间成员的账号看不到它', async () => {
    await createWorker('fresh-one');
    const alice = await loginAs(mock.app, 'alice');
    expect(await joinedRooms(alice)).not.toContain(roomId('fresh-one'));
  });

  it('名字撞上已有房间（ops）时换一个 ID，不并进别人的房间', async () => {
    const reply = await admin.post(WORKERS, {
      body: { name: 'ops', runtime: 'qwenpaw' },
    });
    expect(reply.status).toBe(201);
    expect(at(reply.body, 'roomID')).toBe(roomId('worker-ops'));
    expect(memberships(roomId('ops'))).toEqual({
      [mxid('admin')]: 'join',
      [mxid('manager')]: 'join',
    });
    expect(memberships(roomId('worker-ops'))).toEqual({
      [mxid('admin')]: 'join',
      [mxid('ops')]: 'join',
    });
  });

  it('种子房间清单不因联动而变（没有新建资源时一个房间都不多）', () => {
    expect(mock.ctx.state.matrix.roomOrder).toEqual(SEED_ROOMS);
  });
});

describe('删除 Worker → 成员离开', () => {
  it('新建的 Worker 删除后：房间从 joined-rooms 消失，sync 报 leave；同名重建沿用原房间', async () => {
    await createWorker('fresh-one');
    const room = roomId('fresh-one');
    await send(admin, room, '删除前的消息');
    const before = await admin.sync();

    expect(await statusOf(admin.delete(worker('fresh-one')))).toBe(204);
    expect(await statusOf(admin.get(worker('fresh-one')))).toBe(404);
    expect(memberships(room)).toEqual({
      [mxid('admin')]: 'leave',
      [mxid('fresh-one')]: 'leave',
    });
    expect(await joinedRooms(admin)).not.toContain(room);
    const delta = await admin.sync(text(before.body, 'next_batch'));
    expect(Object.keys(at(delta.body, 'rooms', 'leave') ?? {})).toContain(room);

    // 重建：同一个房间 ID，成员回来，历史还在。
    const again = await admin.post(WORKERS, {
      body: { name: 'fresh-one', runtime: 'qwenpaw' },
    });
    expect(at(again.body, 'roomID')).toBe(room);
    expect(memberships(room)).toEqual({
      [mxid('admin')]: 'join',
      [mxid('fresh-one')]: 'join',
    });
    expect(await joinedRooms(admin)).toContain(room);
    expect(mock.ctx.state.matrix.users[mxid('fresh-one')]?.runtime).toBe(
      'qwenpaw',
    );
    const messages = await admin.matrix('GET', roomPath(room, 'messages'), {
      query: { dir: 'b', limit: 50 },
    });
    expect(
      list(messages.body, 'chunk').map((e) => at(e, 'content', 'body')),
    ).toContain('删除前的消息');
  });

  it('没有房间的种子 Worker（night-owl）删除：不动任何房间', async () => {
    const seq = mock.ctx.state.matrix.seq;
    expect(await statusOf(admin.delete(worker('night-owl')))).toBe(204);
    expect(await statusOf(admin.get(worker('night-owl')))).toBe(404);
    expect(mock.ctx.state.matrix.seq).toBe(seq);
    expect(mock.ctx.state.matrix.roomOrder).toEqual(SEED_ROOMS);
  });
});

describe('新建 Team → 团队房间与负责人私聊', () => {
  const NEW_TEAM = {
    name: 'omega',
    workerMembers: [
      { name: 'scout', role: 'team_leader' },
      { name: 'night-owl', role: 'worker' },
    ],
  };

  it('没有团队管理员：团队房间邀请 admin（接受后出现在 joined-rooms），私聊由 admin 与负责人组成', async () => {
    const before = await admin.sync();
    const reply = await admin.post(TEAMS, { body: NEW_TEAM });
    expect(reply.status).toBe(201);
    const teamRoom = roomId('omega-team');
    const dm = roomId('scout-dm');
    expect(at(reply.body, 'teamRoomID')).toBe(teamRoom);
    expect(at(reply.body, 'leaderDMRoomID')).toBe(dm);

    expect(mock.ctx.state.matrix.rooms[teamRoom]?.name).toBe('omega 团队房间');
    expect(memberships(teamRoom)).toEqual({
      [mxid('manager')]: 'join',
      [mxid('scout')]: 'join',
      [mxid('night-owl')]: 'join',
      [mxid('admin')]: 'invite',
    });
    expect(memberships(dm)).toEqual({
      [mxid('admin')]: 'join',
      [mxid('scout')]: 'join',
    });
    // 成员 Worker 之前没有 Matrix 身份，联动时补上。
    expect(mock.ctx.state.matrix.users[mxid('night-owl')]).toMatchObject({
      kind: 'worker',
      runtime: 'qwenpaw',
    });

    const rooms = await joinedRooms(admin);
    expect(rooms).toContain(dm);
    expect(rooms).not.toContain(teamRoom);
    const delta = await admin.sync(text(before.body, 'next_batch'));
    expect(Object.keys(at(delta.body, 'rooms', 'invite') ?? {})).toContain(
      teamRoom,
    );
    expect(Object.keys(at(delta.body, 'rooms', 'join') ?? {})).toContain(dm);

    // 接受邀请。
    const join = await admin.matrix('POST', roomPath(teamRoom, 'join'), {
      body: {},
    });
    expect(join.status).toBe(200);
    expect(await joinedRooms(admin)).toContain(teamRoom);
  });

  it('带团队管理员与 humanMembers：他们直接加入，admin 仍收到邀请；私聊归团队管理员', async () => {
    const reply = await admin.post(TEAMS, {
      body: {
        ...NEW_TEAM,
        admin: { name: 'alice' },
        humanMembers: ['alice', 'observer', 'nobody-like-this'],
      },
    });
    expect(reply.status).toBe(201);
    expect(memberships(roomId('omega-team'))).toEqual({
      [mxid('manager')]: 'join',
      [mxid('scout')]: 'join',
      [mxid('night-owl')]: 'join',
      [mxid('alice')]: 'join',
      [mxid('observer')]: 'join',
      [mxid('admin')]: 'invite',
    });
    expect(memberships(roomId('scout-dm'))).toEqual({
      [mxid('alice')]: 'join',
      [mxid('scout')]: 'join',
    });
    const alice = await loginAs(mock.app, 'alice');
    const rooms = await joinedRooms(alice);
    expect(rooms).toContain(roomId('omega-team'));
    expect(rooms).toContain(roomId('scout-dm'));
  });

  it('团队管理员就是 admin：直接加入，不再邀请', async () => {
    const reply = await admin.post(TEAMS, {
      body: { ...NEW_TEAM, admin: { name: 'admin' } },
    });
    expect(reply.status).toBe(201);
    expect(memberships(roomId('omega-team'))[mxid('admin')]).toBe('join');
    expect(await joinedRooms(admin)).toContain(roomId('omega-team'));
  });

  it('删除 Team：两个房间的成员全部离开；成员 Worker 还在', async () => {
    await admin.post(TEAMS, {
      body: { ...NEW_TEAM, admin: { name: 'admin' } },
    });
    expect(await statusOf(admin.delete(team('omega')))).toBe(204);

    for (const room of [roomId('omega-team'), roomId('scout-dm')]) {
      expect(new Set(Object.values(memberships(room)))).toEqual(
        new Set(['leave']),
      );
    }
    const rooms = await joinedRooms(admin);
    expect(rooms).not.toContain(roomId('omega-team'));
    expect(rooms).not.toContain(roomId('scout-dm'));
    expect(await statusOf(admin.get(worker('scout')))).toBe(200);
  });

  it('删除种子团队 alpha：团队房间与负责人私聊关闭，其它种子房间不受影响', async () => {
    expect(await statusOf(admin.delete(team('alpha')))).toBe(204);
    const rooms = await joinedRooms(admin);
    expect(rooms).not.toContain(roomId('alpha-team'));
    expect(rooms).not.toContain(roomId('alpha-lead-dm'));
    expect(rooms).toContain(roomId('coder'));
    expect(rooms).toContain(roomId('proj-login'));
    expect(rooms).toContain(roomId('ops'));
  });

  it('删除有房间的种子 Worker（coder，先解散团队）：离开所有房间，自己的房间关闭', async () => {
    // 团队成员不能直接删：先解散团队。
    expect(await statusOf(admin.delete(team('alpha')))).toBe(204);
    expect(await statusOf(admin.delete(worker('coder')))).toBe(204);
    expect(await statusOf(admin.get(worker('coder')))).toBe(404);
    expect(memberships(roomId('coder'))).toEqual({
      [mxid('admin')]: 'leave',
      [mxid('coder')]: 'leave',
    });
    expect(memberships(roomId('proj-login'))[mxid('coder')]).toBe('leave');
    expect(memberships(roomId('proj-login'))[mxid('admin')]).toBe('join');
    expect(await joinedRooms(admin)).not.toContain(roomId('coder'));
  });
});

describe('空种子', () => {
  it('seed: empty 下没有房间；新建 Worker / Team 照样建出房间', async () => {
    const reset = await admin.post('/__mock/reset', {
      body: { seed: 'empty' },
    });
    expect(reset.status).toBe(200);
    expect(mock.ctx.state.matrix.roomOrder).toEqual([]);
    await admin.call('PATCH', '/__mock/state/resources', {
      body: { timing: { createMs: 0, teamPendingMs: 0 } },
    });

    await createWorker('lead-1');
    await createWorker('dev-1');
    const reply = await admin.post(TEAMS, {
      body: {
        name: 'solo',
        workerMembers: [
          { name: 'lead-1', role: 'team_leader' },
          { name: 'dev-1', role: 'worker' },
        ],
      },
    });
    expect(reply.status).toBe(201);
    expect(mock.ctx.state.matrix.roomOrder).toEqual([
      roomId('lead-1'),
      roomId('dev-1'),
      roomId('solo-team'),
      roomId('lead-1-dm'),
    ]);
    expect(await joinedRooms(admin)).toEqual([
      roomId('lead-1'),
      roomId('dev-1'),
      roomId('lead-1-dm'),
    ]);
  });
});
