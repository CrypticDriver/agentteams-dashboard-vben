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
  send,
  statusOf,
  text,
  timeline,
  waitFor,
} from './helpers';

const LOBBY = roomId('lobby');
const CODER_DM = roomId('coder');

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

async function fault(spec: Record<string, unknown>): Promise<string> {
  const reply = await admin.post('/__mock/fault', { body: spec });
  expect(reply.status).toBe(200);
  return text(reply.body, 'id');
}

async function injectText(room: string, id: string): Promise<void> {
  const reply = await admin.post('/__mock/matrix/inject', {
    body: {
      room_id: room,
      sender: mxid('alice'),
      event_id: id,
      content: { msgtype: 'm.text', body: id },
    },
  });
  expect(reply.status).toBe(200);
}

describe('故障注入与恢复补齐', () => {
  it('sync 连续 5xx 若干次后恢复：断线期间的事件一条不丢、一条不重', async () => {
    const since = text(await bodyOf(admin.sync()), 'next_batch');
    await injectText(LOBBY, '$before_outage');

    await fault({ route: 'matrix.sync', preset: '5xx', times: 3 });
    const delivered: string[] = [];
    const statuses: number[] = [];
    const failures: unknown[] = [];
    let cursor = since;
    // 客户端的重连循环：失败就拿同一个 since 重试；断线期间另一端还在发消息。
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await injectText(LOBBY, `$during_${attempt}`);
      const reply = await admin.sync(cursor);
      statuses.push(reply.status);
      if (reply.status !== 200) {
        failures.push(reply.body);
        continue;
      }
      delivered.push(...eventIds(timeline(reply.body, LOBBY)));
      cursor = text(reply.body, 'next_batch');
    }
    expect(statuses).toEqual([502, 502, 502, 200, 200, 200]);
    expect(failures).toEqual(
      Array.from({ length: 3 }, () => ({ error: 'Matrix request timeout' })),
    );
    expect(delivered).toEqual([
      '$before_outage',
      '$during_0',
      '$during_1',
      '$during_2',
      '$during_3',
      '$during_4',
      '$during_5',
    ]);
    // 规则用完即自动移除。
    const rules = await admin.get('/__mock/faults');
    expect(list(rules.body, 'faults')).toEqual([]);
  });

  it('按时长的故障：到期自动恢复', async () => {
    const since = text(await bodyOf(admin.sync()), 'next_batch');
    await fault({ path: '/api/matrix/sync', status: 503, for_ms: 60 });
    expect(await statusOf(admin.sync(since))).toBe(503);
    await injectText(LOBBY, '$while_down');
    await waitFor(() => mock.ctx.faults.list().length === 0);
    const reply = await admin.sync(since);
    expect(reply.status).toBe(200);
    expect(eventIds(timeline(reply.body, LOBBY))).toEqual(['$while_down']);
  });

  it('预设 unknown-token（M_UNKNOWN_TOKEN）与 401；只影响匹配的用户', async () => {
    const alice = await loginAs(mock.app, 'alice');
    await fault({
      match: { route: 'matrix.sync', user_id: mxid('admin') },
      action: 'unknown-token',
      times: 1,
    });
    expect(await statusOf(alice.sync())).toBe(200);
    const denied = await admin.sync();
    expect(denied.status).toBe(401);
    expect(denied.body).toEqual({
      errcode: 'M_UNKNOWN_TOKEN',
      error: 'Invalid access token',
      soft_logout: false,
    });
    expect(await statusOf(admin.sync())).toBe(200);

    await fault({ route: 'matrix.*', preset: 'unauthorized', times: 1 });
    const plain = await admin.matrix('GET', '/api/matrix/joined-rooms/');
    expect(plain.status).toBe(401);
    expect(plain.body).toEqual({ error: 'Unauthorized' });
  });

  it('hang：请求挂住直到规则被删除，然后按正常逻辑返回（含挂起期间的事件）', async () => {
    const since = text(await bodyOf(admin.sync()), 'next_batch');
    const id = await fault({ route: 'matrix.sync', action: 'hang' });

    let settled = false;
    const pending = admin.sync(since).then((reply) => {
      settled = true;
      return reply;
    });
    await injectText(LOBBY, '$while_hung');
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(settled).toBe(false);

    const removed = await admin.delete(`/__mock/faults/${id}`);
    expect(removed.status).toBe(200);
    const reply = await pending;
    expect(reply.status).toBe(200);
    expect(eventIds(timeline(reply.body, LOBBY))).toEqual(['$while_hung']);

    const unknown = await admin.delete('/__mock/faults/f999');
    expect(unknown.status).toBe(404);
  });

  it('drop：连接被掐断（app.request 下表现为 599 + x-mock-fault），重试后补齐', async () => {
    const since = text(await bodyOf(admin.sync()), 'next_batch');
    await fault({ route: 'matrix.sync', action: 'drop', times: 1 });
    await injectText(LOBBY, '$dropped_window');
    const dropped = await admin.sync(since);
    expect(dropped.status).toBe(599);
    expect(dropped.headers.get('x-mock-fault')).toBe('drop');
    const retry = await admin.sync(since);
    expect(eventIds(timeline(retry.body, LOBBY))).toEqual(['$dropped_window']);
  });

  it('lost-response：/send 已落库但响应丢失，客户端重发会产生第二条（没有事务 id）', async () => {
    const before = mock.ctx.state.matrix.rooms[LOBBY]?.timeline.length ?? 0;
    await fault({ route: 'matrix.send', action: 'lost-response', times: 1 });
    const lost = await admin.matrix(
      'PUT',
      `/api/matrix/rooms/${encodeURIComponent(LOBBY)}/send/`,
      { body: { msgtype: 'm.text', body: '重发测试' } },
    );
    expect(lost.status).toBe(599);
    expect(mock.ctx.state.matrix.rooms[LOBBY]?.timeline.length).toBe(
      before + 1,
    );
    await send(admin, LOBBY, '重发测试');
    expect(mock.ctx.state.matrix.rooms[LOBBY]?.timeline.length).toBe(
      before + 2,
    );
  });

  it('断线期间机器人的流式回复在恢复后的第一次增量里完整补齐', async () => {
    const since = text(await bodyOf(admin.sync()), 'next_batch');
    await fault({ route: 'matrix.sync', preset: 'server-error' });
    const sent = await send(admin, CODER_DM, '断线时发的');
    // 等机器人把占位 + 3 次修订全部写完。
    await waitFor(
      () =>
        mock.ctx.bot.listStreams().length === 1 &&
        mock.ctx.bot.listStreams().every((stream) => !stream.open),
    );
    expect(await statusOf(admin.sync(since))).toBe(500);

    await admin.delete('/__mock/faults');
    const reply = await admin.sync(since);
    expect(reply.status).toBe(200);
    const events = timeline(reply.body, CODER_DM);
    expect(events).toHaveLength(5);
    expect(text(events[0], 'event_id')).toBe(sent);
    expect(at(events.at(-1), 'content', 'm.new_content', 'body')).toBe(
      '已收到：断线时发的',
    );
    // 再用新游标同步：没有重复。
    const next = await admin.sync(text(reply.body, 'next_batch'));
    expect(timeline(next.body, CODER_DM)).toEqual([]);
  });

  it('可以对任意路径前缀注入（含尚未实现的业务路径），并支持延迟', async () => {
    await fault({
      path: '/api/agentteams/zz-not-implemented',
      status: 503,
      body: { message: 'controller down' },
      times: 1,
    });
    const reply = await admin.get(
      '/api/agentteams/zz-not-implemented/?fields=spec',
    );
    expect(reply.status).toBe(503);
    expect(reply.body).toEqual({ message: 'controller down' });

    await fault({
      route: 'dashboard.runtime',
      action: 'delay',
      delay_ms: 60,
      times: 1,
    });
    const started = Date.now();
    const delayed = await admin.get('/api/dashboard/runtime/');
    expect(delayed.status).toBe(200);
    expect(Date.now() - started).toBeGreaterThanOrEqual(50);

    const bad = await admin.post('/__mock/fault', { body: { status: 500 } });
    expect(bad.status).toBe(400);
    expect(at(bad.body, 'ok')).toBe(false);
  });

  it('吊销 token（/__mock/tokens/revoke）：挂起的 sync 立即以 401 返回', async () => {
    const alice = await loginAs(mock.app, 'alice');
    const since = text(await bodyOf(alice.sync()), 'next_batch');
    const pending = alice.sync(since, 5000);
    await waitFor(() => mock.ctx.matrix.pendingSyncs.size === 1);
    const revoke = await admin.post('/__mock/tokens/revoke', {
      body: { user_id: mxid('alice') },
    });
    expect(at(revoke.body, 'revoked')).toBeGreaterThanOrEqual(1);
    const reply = await pending;
    expect(reply.status).toBe(401);
    expect(at(reply.body, 'errcode')).toBe('M_UNKNOWN_TOKEN');
  });
});
