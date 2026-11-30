import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  bodyOf,
  createTestApp,
  eventIds,
  list,
  loginAs,
  mxid,
  roomId,
  roomPath,
  send,
  text,
  timeline,
  waitFor,
} from './helpers';

const LOBBY = roomId('lobby');
const CODER_DM = roomId('coder');
const ALPHA = roomId('alpha-team');
const PROJ = roomId('proj-login');
const BETA = roomId('beta-team');

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  // 清掉机器人 / typing 的定时器，避免串到下一个用例。
  mock.ctx.reset();
});

async function nextBatch(client: Client): Promise<string> {
  return text(await bodyOf(client.sync()), 'next_batch');
}

async function inject(room: string, events: unknown[]): Promise<void> {
  const reply = await admin.post('/__mock/matrix/inject', {
    body: { room_id: room, events },
  });
  expect(reply.status).toBe(200);
}

describe('初始 sync', () => {
  it('返回全量快照：已加入房间、未处理邀请、未读数与 next_batch', async () => {
    const reply = await admin.sync();
    expect(reply.status).toBe(200);
    expect(text(reply.body, 'next_batch')).toMatch(/^s\d+$/);

    const joined = Object.keys(at(reply.body, 'rooms', 'join') as object);
    expect(joined.toSorted()).toEqual(
      [
        roomId('ops'),
        roomId('alpha-lead-dm'),
        ALPHA,
        PROJ,
        CODER_DM,
        roomId('alice-notes'),
        LOBBY,
      ].toSorted(),
    );
    expect(Object.keys(at(reply.body, 'rooms', 'invite') as object)).toEqual([
      BETA,
    ]);
    expect(
      at(reply.body, 'rooms', 'join', PROJ, 'unread_notifications'),
    ).toEqual({ notification_count: 3, highlight_count: 1 });

    // 大房间的初始 timeline 只给最近 20 条，其余走 /messages 翻页。
    const lobby = at(reply.body, 'rooms', 'join', LOBBY);
    expect(list(lobby, 'timeline', 'events')).toHaveLength(20);
    expect(at(lobby, 'timeline', 'limited')).toBe(true);
    expect(text(lobby, 'timeline', 'prev_batch')).toMatch(/^t\d+$/);
    // 房间名只从 state 里取。
    const name = list(lobby, 'state', 'events').find(
      (event) => at(event, 'type') === 'm.room.name',
    );
    expect(at(name, 'content', 'name')).toBe('公共大厅');
  });

  it('无法识别的 since 按初始 sync 处理', async () => {
    const reply = await admin.sync('garbage');
    expect(Object.keys(at(reply.body, 'rooms', 'join') as object)).toHaveLength(
      7,
    );
  });
});

describe('增量 sync 与长轮询', () => {
  it('没有变化且 timeout=0：只回 next_batch', async () => {
    const since = await nextBatch(admin);
    const reply = await admin.sync(since);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ next_batch: since });
  });

  it('长轮询超时：挂满 timeout 后回空增量，游标不变', async () => {
    const since = await nextBatch(admin);
    const started = Date.now();
    const reply = await admin.sync(since, 80);
    expect(Date.now() - started).toBeGreaterThanOrEqual(70);
    expect(reply.body).toEqual({ next_batch: since });
  });

  it('挂起中的 sync 被新事件立即唤醒', async () => {
    const since = await nextBatch(admin);
    const pending = admin.sync(since, 5000);
    await waitFor(() => mock.ctx.matrix.pendingSyncs.size === 1);
    const started = Date.now();
    await inject(LOBBY, [
      { sender: mxid('alice'), content: { msgtype: 'm.text', body: 'wake' } },
    ]);
    const reply = await pending;
    expect(Date.now() - started).toBeLessThan(1000);
    const events = timeline(reply.body, LOBBY);
    expect(events).toHaveLength(1);
    expect(at(events[0], 'content', 'body')).toBe('wake');
    expect(mock.ctx.matrix.pendingSyncs.size).toBe(0);
  });

  it('[协议 1] 增量永不截断：任何旧 since 都能拿到其后的全部事件', async () => {
    const since = await nextBatch(admin);
    // 60 条 > syncTimelineLimit(20)。
    await inject(
      LOBBY,
      Array.from({ length: 60 }, (_, i) => ({
        sender: mxid('alice'),
        event_id: `$burst_${i}`,
        content: { msgtype: 'm.text', body: `burst ${i}` },
      })),
    );
    const expected = Array.from({ length: 60 }, (_, i) => `$burst_${i}`);

    const first = await admin.sync(since);
    expect(eventIds(timeline(first.body, LOBBY))).toEqual(expected);
    expect(at(first.body, 'rooms', 'join', LOBBY, 'timeline', 'limited')).toBe(
      false,
    );

    // 客户端不读 limited / prev_batch，响应丢了就拿旧 since 重试：结果只多不少。
    await inject(LOBBY, [
      {
        sender: mxid('alice'),
        event_id: '$burst_tail',
        content: { msgtype: 'm.text', body: 'tail' },
      },
    ]);
    const retry = await admin.sync(since);
    expect(eventIds(timeline(retry.body, LOBBY))).toEqual([
      ...expected,
      '$burst_tail',
    ]);
  });
});

describe('发送', () => {
  it('[协议 2] /send 返回前事件已可从 /messages 读到，且唤醒发送者自己挂起的 sync', async () => {
    const since = await nextBatch(admin);
    const pending = admin.sync(since, 5000);
    await waitFor(() => mock.ctx.matrix.pendingSyncs.size === 1);

    const eventId = await send(admin, CODER_DM, '第一条');
    const messages = await admin.matrix('GET', roomPath(CODER_DM, 'messages'), {
      query: { dir: 'b', limit: 1 },
    });
    expect(eventIds(list(messages.body, 'chunk'))).toEqual([eventId]);

    const woken = await pending;
    expect(eventIds(timeline(woken.body, CODER_DM))).toContain(eventId);

    // 没有事务 id：同样的请求再发一次就是另一条消息。
    const again = await send(admin, CODER_DM, '第一条');
    expect(again).not.toBe(eventId);
  });

  it('发送后机器人先 typing，再以流式修订回复，后续 sync 能看到（内容确定）', async () => {
    const since = await nextBatch(admin);
    const eventId = await send(admin, CODER_DM, '帮我看一下登录页');

    // 像客户端那样一轮轮增量 sync，直到看到不带流式标记的终稿。
    const seen: unknown[] = [];
    let sawTyping = false;
    let cursor = since;
    for (let round = 0; round < 50; round += 1) {
      const reply = await admin.sync(cursor, 500);
      cursor = text(reply.body, 'next_batch');
      seen.push(...timeline(reply.body, CODER_DM));
      for (const event of list(
        reply.body,
        'rooms',
        'join',
        CODER_DM,
        'ephemeral',
        'events',
      )) {
        if (
          at(event, 'type') === 'm.typing' &&
          list(event, 'content', 'user_ids').includes(mxid('coder'))
        ) {
          sawTyping = true;
        }
      }
      const last = seen.at(-1);
      if (
        at(last, 'content', 'm.relates_to', 'rel_type') === 'm.replace' &&
        at(last, 'content', 'm.new_content', 'org.agentteams.streaming') ===
          undefined
      ) {
        break;
      }
    }

    expect(sawTyping).toBe(true);
    // 不丢不重：自己的消息 + 占位 + 3 次修订，各出现一次。
    const ids = eventIds(seen);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe(eventId);
    expect(seen).toHaveLength(5);

    const [, placeholder, ...revisions] = seen;
    expect(at(placeholder, 'sender')).toBe(mxid('coder'));
    expect(at(placeholder, 'content')).toEqual({
      msgtype: 'm.notice',
      body: '处理中...',
    });
    expect(revisions).toHaveLength(3);
    const final = revisions.at(-1);
    expect(at(final, 'content', 'm.new_content')).toEqual({
      msgtype: 'm.text',
      body: '已收到：帮我看一下登录页',
    });
    expect(at(final, 'content', 'body')).toBe('* 已收到：帮我看一下登录页');

    // 结束后 typing 清空。
    const after = await admin.sync(since);
    const typing = list(
      after.body,
      'rooms',
      'join',
      CODER_DM,
      'ephemeral',
      'events',
    ).find((event) => at(event, 'type') === 'm.typing');
    expect(at(typing, 'content', 'user_ids')).toEqual([]);
  });

  it('[协议 3] 编辑与流式都是独立的 m.replace 事件，时间戳严格递增，终稿不带流式标记', async () => {
    const started = await admin.post(
      `/__mock/rooms/${encodeURIComponent(CODER_DM)}/stream`,
      {
        body: {
          sender: mxid('coder'),
          chunks: ['第', '第一段', '第一段，第二段。'],
          interval_ms: 5,
        },
      },
    );
    expect(started.status).toBe(200);
    const rootId = text(started.body, 'root_event_id');
    const room = mock.ctx.state.matrix.rooms[CODER_DM];
    await waitFor(() => mock.ctx.bot.listStreams().every((s) => !s.open));

    // 用户编辑自己的消息：经 /send 发 m.replace。
    const original = await send(admin, CODER_DM, '原文');
    const edit = await send(admin, CODER_DM, '* 改后', {
      'm.new_content': { msgtype: 'm.text', body: '改后' },
      'm.relates_to': { rel_type: 'm.replace', event_id: original },
    });
    expect(edit).not.toBe(original);

    const relations = await admin.matrix(
      'GET',
      `/api/matrix/rooms/${encodeURIComponent(CODER_DM)}/relations/${encodeURIComponent(rootId)}/m.replace/`,
    );
    const revisions = list(relations.body, 'chunk').toReversed();
    expect(revisions).toHaveLength(3);
    expect(new Set(eventIds(revisions)).size).toBe(3);
    for (const revision of revisions) {
      expect(at(revision, 'content', 'm.relates_to')).toEqual({
        rel_type: 'm.replace',
        event_id: rootId,
      });
    }
    expect(
      revisions.map((r) =>
        at(r, 'content', 'm.new_content', 'org.agentteams.streaming'),
      ),
    ).toEqual([true, true, undefined]);
    expect(at(revisions.at(-1), 'content', 'm.new_content', 'body')).toBe(
      '第一段，第二段。',
    );

    // 固定时钟下也严格递增（同一毫秒内的事件不会同 ts）。
    const stamps = (room?.timeline ?? []).map((e) => e.origin_server_ts);
    const tail = stamps.slice(-6);
    expect(tail).toHaveLength(6);
    for (let i = 1; i < tail.length; i += 1) {
      expect(tail[i]).toBeGreaterThan(tail[i - 1] ?? 0);
    }

    // 编辑不触发机器人回复，也不计未读。
    const editEvent = room?.timeline.at(-1);
    expect(editEvent?.event_id).toBe(edit);
  });
});

describe('回执 / 已读 / typing', () => {
  it('[协议 4] /receipt 之后未读数真的归零，之后的全量与增量都是 0', async () => {
    const before = await admin.sync();
    const since = text(before.body, 'next_batch');
    expect(
      at(before.body, 'rooms', 'join', PROJ, 'unread_notifications'),
    ).toEqual({ notification_count: 3, highlight_count: 1 });
    const lastId = text(timeline(before.body, PROJ).at(-1), 'event_id');

    const receipt = await admin.matrix('POST', roomPath(PROJ, 'receipt'), {
      body: { eventId: lastId },
    });
    expect(receipt.status).toBe(200);
    expect(receipt.body).toEqual({});

    const zero = { notification_count: 0, highlight_count: 0 };
    const delta = await admin.sync(since);
    expect(
      at(delta.body, 'rooms', 'join', PROJ, 'unread_notifications'),
    ).toEqual(zero);
    const receipts = list(
      delta.body,
      'rooms',
      'join',
      PROJ,
      'ephemeral',
      'events',
    ).find((event) => at(event, 'type') === 'm.receipt');
    expect(
      at(receipts, 'content', lastId, 'm.read', mxid('admin')),
    ).toBeDefined();

    // 30 秒宽限期过后客户端信任服务端的数：全量快照也必须是 0。
    const full = await admin.sync();
    expect(
      at(full.body, 'rooms', 'join', PROJ, 'unread_notifications'),
    ).toEqual(zero);
    // 之后没有新消息 → 没有任何增量把未读再带回来。
    const quiet = await admin.sync(text(delta.body, 'next_batch'));
    expect(at(quiet.body, 'rooms')).toBeUndefined();

    // 别人再发一条才重新 +1。
    await inject(PROJ, [
      { sender: mxid('coder'), content: { msgtype: 'm.text', body: 'new' } },
    ]);
    const bumped = await admin.sync(text(delta.body, 'next_batch'));
    expect(
      at(bumped.body, 'rooms', 'join', PROJ, 'unread_notifications'),
    ).toEqual({ notification_count: 1, highlight_count: 0 });
  });

  it('read-marker 写入后可读回，并出现在全量快照的 account_data', async () => {
    const lastId = text(
      timeline(await bodyOf(admin.sync()), ALPHA).at(-1),
      'event_id',
    );
    const put = await admin.matrix('PUT', roomPath(ALPHA, 'read-marker'), {
      query: { userId: mxid('admin') },
      body: { event_id: lastId },
    });
    expect(put.status).toBe(200);
    const get = await admin.matrix('GET', roomPath(ALPHA, 'read-marker'), {
      query: { userId: mxid('admin') },
    });
    expect(get.body).toEqual({ event_id: lastId });
    const full = await admin.sync();
    expect(
      at(full.body, 'rooms', 'join', ALPHA, 'account_data', 'events', 0),
    ).toEqual({ type: 'm.fully_read', content: { event_id: lastId } });
  });

  it('typing 开 / 关都会通过 sync 推给房间里的其他人', async () => {
    const alice = await loginAs(mock.app, 'alice');
    const since = await nextBatch(alice);
    const path = `/api/matrix/rooms/${encodeURIComponent(ALPHA)}/typing/${encodeURIComponent(mxid('admin'))}/`;

    const typingOf = (body: unknown) =>
      at(
        list(body, 'rooms', 'join', ALPHA, 'ephemeral', 'events').find(
          (event) => at(event, 'type') === 'm.typing',
        ),
        'content',
        'user_ids',
      );

    const on = await admin.matrix('PUT', path, {
      body: { typing: true, timeout: 30_000 },
    });
    expect(on.status).toBe(200);
    const first = await alice.sync(since);
    expect(typingOf(first.body)).toEqual([mxid('admin')]);

    await admin.matrix('PUT', path, { body: { typing: false } });
    const second = await alice.sync(text(first.body, 'next_batch'));
    expect(typingOf(second.body)).toEqual([]);

    // 不能替别人 typing。
    const other = await alice.matrix('PUT', path, { body: { typing: true } });
    expect(other.status).toBe(403);
    expect(at(other.body, 'errcode')).toBe('M_FORBIDDEN');
  });
});

describe('撤回与邀请', () => {
  it('[协议 5] 撤回只有重新拉 /messages 才生效：sync 只下发 redaction 事件', async () => {
    const target = await send(admin, LOBBY, '说错了');
    const since = await nextBatch(admin);

    const redact = await admin.matrix(
      'PUT',
      `/api/matrix/rooms/${encodeURIComponent(LOBBY)}/redact/${encodeURIComponent(target)}/`,
      { body: { reason: '撤回' } },
    );
    expect(redact.status).toBe(200);
    const redactionId = text(redact.body, 'event_id');

    // sync 里是一条独立的 m.room.redaction；不会重发被撤回的原事件。
    const delta = await admin.sync(since);
    const events = timeline(delta.body, LOBBY);
    expect(eventIds(events)).toEqual([redactionId]);
    expect(events[0]).toMatchObject({
      type: 'm.room.redaction',
      redacts: target,
      content: { reason: '撤回' },
    });

    // 重新拉 /messages：原事件还在（同一个 event_id），内容已被清空。
    const messages = await admin.matrix('GET', roomPath(LOBBY, 'messages'), {
      query: { dir: 'b', limit: 5 },
    });
    const original = list(messages.body, 'chunk').find(
      (event) => at(event, 'event_id') === target,
    );
    expect(at(original, 'content')).toEqual({});
    expect(at(original, 'type')).toBe('m.room.message');
  });

  it('[协议 6] 邀请：接受后房间出现在 sync 的 rooms.join（全量快照），不再出现在 invite', async () => {
    const first = await admin.sync();
    const since = text(first.body, 'next_batch');
    expect(
      at(first.body, 'rooms', 'invite', BETA, 'invite_state'),
    ).toBeDefined();
    expect(at(first.body, 'rooms', 'join', BETA)).toBeUndefined();

    // 没接受之前，增量里不会重复推邀请，也不会出现在 join。
    expect(await bodyOf(admin.sync(since))).toEqual({ next_batch: since });

    const join = await admin.matrix('POST', roomPath(BETA, 'join'));
    expect(join.status).toBe(200);
    expect(join.body).toEqual({ room_id: BETA });

    const delta = await admin.sync(since);
    const joined = at(delta.body, 'rooms', 'join', BETA);
    expect(joined).toBeDefined();
    expect(at(delta.body, 'rooms', 'invite', BETA)).toBeUndefined();
    // 新加入的房间给的是全量快照：带房间名，带自己的 join 成员事件。
    const all = [
      ...list(joined, 'state', 'events'),
      ...list(joined, 'timeline', 'events'),
    ];
    expect(
      all.some(
        (event) =>
          at(event, 'type') === 'm.room.name' &&
          at(event, 'content', 'name') === 'beta 团队房间',
      ),
    ).toBe(true);
    expect(
      all.some(
        (event) =>
          at(event, 'type') === 'm.room.member' &&
          at(event, 'state_key') === mxid('admin') &&
          at(event, 'content', 'membership') === 'join',
      ),
    ).toBe(true);

    const full = await admin.sync();
    expect(at(full.body, 'rooms', 'invite')).toEqual({});
    const rooms = await admin.matrix('GET', '/api/matrix/joined-rooms/');
    expect(list(rooms.body, 'joined_rooms')).toContain(BETA);

    // 离开 → 增量里出现在 rooms.leave。
    const cursor = text(delta.body, 'next_batch');
    const leave = await admin.matrix('POST', roomPath(BETA, 'leave'));
    expect(leave.status).toBe(200);
    const after = await admin.sync(cursor);
    expect(at(after.body, 'rooms', 'leave', BETA)).toEqual({});
  });

  it('运行期新邀请只在增量里推一次；拒绝（leave）后消失', async () => {
    const since = await nextBatch(admin);
    const created = await admin.post('/__mock/rooms', {
      body: {
        room_id: roomId('new-room'),
        name: '新房间',
        creator: mxid('manager'),
        members: [mxid('manager')],
        invites: [mxid('admin')],
      },
    });
    expect(created.status).toBe(200);
    const delta = await admin.sync(since);
    expect(Object.keys(at(delta.body, 'rooms', 'invite') as object)).toEqual([
      roomId('new-room'),
    ]);
    const cursor = text(delta.body, 'next_batch');
    expect(await bodyOf(admin.sync(cursor))).toEqual({ next_batch: cursor });

    await admin.matrix('POST', roomPath(roomId('new-room'), 'leave'));
    const full = await admin.sync();
    expect(
      at(full.body, 'rooms', 'invite', roomId('new-room')),
    ).toBeUndefined();
  });
});

describe('历史分页', () => {
  it('/messages 向后翻页直到没有 end：不重不漏，新 → 旧', async () => {
    const total = mock.ctx.state.matrix.rooms[LOBBY]?.timeline.length ?? 0;
    expect(total).toBeGreaterThan(120);

    const ids: string[] = [];
    const stamps: number[] = [];
    let from: string | undefined;
    let pages = 0;
    for (;;) {
      const reply = await admin.matrix('GET', roomPath(LOBBY, 'messages'), {
        query: { dir: 'b', limit: 50, ...(from === undefined ? {} : { from }) },
      });
      expect(reply.status).toBe(200);
      pages += 1;
      for (const event of list(reply.body, 'chunk')) {
        ids.push(text(event, 'event_id'));
        stamps.push(at(event, 'origin_server_ts') as number);
        expect(at(event, 'room_id')).toBe(LOBBY);
      }
      const end = at(reply.body, 'end');
      if (typeof end !== 'string') break;
      from = end;
      expect(pages).toBeLessThan(20);
    }
    expect(pages).toBe(Math.ceil(total / 50));
    expect(ids).toHaveLength(total);
    expect(new Set(ids).size).toBe(total);
    expect(stamps).toEqual(stamps.toSorted((a, b) => b - a));

    // 用初始 sync 给的 prev_batch 接着往前翻，与 timeline 首条正好衔接。
    const first = await admin.sync();
    const lobby = at(first.body, 'rooms', 'join', LOBBY);
    const oldest = text(list(lobby, 'timeline', 'events')[0], 'event_id');
    const older = await admin.matrix('GET', roomPath(LOBBY, 'messages'), {
      query: {
        dir: 'b',
        limit: 3,
        from: text(lobby, 'timeline', 'prev_batch'),
      },
    });
    const olderIds = eventIds(list(older.body, 'chunk'));
    const position = ids.indexOf(oldest);
    expect(olderIds).toEqual(ids.slice(position + 1, position + 4));
  });

  it('非成员 403，未知房间 404', async () => {
    const observer = await loginAs(mock.app, 'observer');
    const forbidden = await observer.matrix('GET', roomPath(ALPHA, 'messages'));
    expect(forbidden.status).toBe(403);
    expect(at(forbidden.body, 'errcode')).toBe('M_FORBIDDEN');
    const missing = await admin.matrix(
      'GET',
      roomPath(roomId('nope'), 'messages'),
    );
    expect(missing.status).toBe(404);
    expect(at(missing.body, 'errcode')).toBe('M_NOT_FOUND');
  });
});
