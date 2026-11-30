import type { MatrixSlice, Room, StoredEvent } from '../state/slices/matrix';
import type { JsonObject } from '../types';

import { toWireEvent } from './engine';

export interface SyncResult {
  body: JsonObject;
  /** 本次是否按初始 sync（全量快照）处理。 */
  initial: boolean;
  /** 增量 sync 是否有该用户可见的变化（false → 应当挂起等待）。 */
  hasContent: boolean;
}

/**
 * 解析 `since`。返回 null = 按初始 sync 处理：
 * 没带、格式不认识、早于最近一次 reset、或比当前 seq 还大（05 §6.13「无法识别的 since」）。
 */
export function parseSince(
  m: MatrixSlice,
  raw: string | undefined,
): null | number {
  if (raw === undefined || raw === '') return null;
  const match = /^s(\d+)$/.exec(raw);
  if (!match) return null;
  const n = Number(match[1]);
  if (!Number.isSafeInteger(n) || n < m.resetSeq || n > m.seq) return null;
  return n;
}

function summaryOf(room: Room): JsonObject {
  let joined = 0;
  let invited = 0;
  for (const member of Object.values(room.members)) {
    if (member.membership === 'join') joined += 1;
    else if (member.membership === 'invite') invited += 1;
  }
  return { 'm.joined_member_count': joined, 'm.invited_member_count': invited };
}

function unreadOf(room: Room, userId: string): JsonObject {
  const unread = room.unread[userId];
  return {
    notification_count: unread?.n ?? 0,
    highlight_count: unread?.h ?? 0,
  };
}

function typingEvent(room: Room): JsonObject {
  return { type: 'm.typing', content: { user_ids: [...room.typing] } };
}

/** 各成员最新的 `m.read`，按 05 §6.3.1 的形状合成一个 `m.receipt` 事件。 */
function receiptEvent(room: Room, since: null | number): JsonObject | null {
  const content: Record<string, { 'm.read': Record<string, { ts: number }> }> =
    {};
  let any = false;
  for (const [userId, receipt] of Object.entries(room.receipts)) {
    if (since !== null && receipt.seq <= since) continue;
    const slot = (content[receipt.event_id] ??= { 'm.read': {} });
    slot['m.read'][userId] = { ts: receipt.ts };
    any = true;
  }
  return any ? { type: 'm.receipt', content } : null;
}

/**
 * 全量快照：初始 sync 的每个房间，以及增量 sync 里「since 之后才加入」的房间。
 * timeline 给最近 `limit` 条；如果 since 之后的事件比这还多，则全部给出（增量永不截断）。
 */
function snapshot(
  room: Room,
  userId: string,
  since: null | number,
  limit: number,
): JsonObject {
  let start = Math.max(0, room.timeline.length - Math.max(0, limit));
  if (since !== null) {
    const firstNew = room.timeline.findIndex((e) => e.seq > since);
    if (firstNew !== -1 && firstNew < start) start = firstNew;
  }
  const window = room.timeline.slice(start);
  const inWindow = new Set(window.map((e) => e.event_id));
  const ephemeral: JsonObject[] = [typingEvent(room)];
  const receipts = receiptEvent(room, null);
  if (receipts) ephemeral.push(receipts);
  const fullyRead = room.fullyRead[userId];
  return {
    summary: summaryOf(room),
    state: {
      // 当前状态里已经出现在 timeline 窗口内的事件不重复下发（Matrix 规范）。
      events: room.state
        .filter((e) => !inWindow.has(e.event_id))
        .map((e) => toWireEvent(e)),
    },
    timeline: {
      events: window.map((e) => toWireEvent(e)),
      limited: start > 0,
      prev_batch: `t${start}`,
    },
    ephemeral: { events: ephemeral },
    account_data: {
      events:
        fullyRead === undefined
          ? []
          : [{ type: 'm.fully_read', content: { event_id: fullyRead } }],
    },
    unread_notifications: unreadOf(room, userId),
  };
}

/** 增量：since 之后的全部 timeline 事件 + 变化过的 typing / 回执 / 未读。无变化返回 null。 */
function delta(room: Room, userId: string, since: number): JsonObject | null {
  const events: StoredEvent[] = room.timeline.filter((e) => e.seq > since);
  // 客户端只从 state.events 读房间名：会话中途改名时在 state 里也放一份（05 §6.13）。
  const renamed = room.state.filter(
    (e) => e.type === 'm.room.name' && e.seq > since,
  );
  const ephemeral: JsonObject[] = [];
  if (room.typingSeq > since) ephemeral.push(typingEvent(room));
  const receipts = receiptEvent(room, since);
  if (receipts) ephemeral.push(receipts);
  const unreadChanged = (room.unread[userId]?.seq ?? 0) > since;
  if (
    events.length === 0 &&
    renamed.length === 0 &&
    ephemeral.length === 0 &&
    !unreadChanged
  ) {
    return null;
  }
  const out: JsonObject = { summary: summaryOf(room) };
  if (renamed.length > 0) {
    out.state = { events: renamed.map((e) => toWireEvent(e)) };
  }
  if (events.length > 0) {
    const first = events[0];
    out.timeline = {
      events: events.map((e) => toWireEvent(e)),
      limited: false,
      prev_batch: `t${first ? room.timeline.indexOf(first) : room.timeline.length}`,
    };
  }
  if (ephemeral.length > 0) out.ephemeral = { events: ephemeral };
  out.unread_notifications = unreadOf(room, userId);
  return out;
}

function inviteState(room: Room, userId: string): JsonObject {
  const events: JsonObject[] = [];
  const nameEvent = room.state.find((e) => e.type === 'm.room.name');
  if (nameEvent && room.name !== null) {
    events.push({
      type: 'm.room.name',
      state_key: '',
      sender: nameEvent.sender,
      content: { name: room.name },
    });
  }
  const memberEvent = room.state.find(
    (e) => e.type === 'm.room.member' && e.state_key === userId,
  );
  if (memberEvent) {
    events.push({
      type: 'm.room.member',
      state_key: userId,
      sender: memberEvent.sender,
      origin_server_ts: memberEvent.origin_server_ts,
      content: { membership: 'invite' },
    });
  }
  return { invite_state: { events } };
}

/**
 * 计算一次 `/sync` 的响应体。纯函数：不推进任何服务端游标，
 * 同一 `since` 重复请求得到的结果只会「多」不会「少」（响应丢失后的重试不丢事件）。
 */
export function buildSync(
  m: MatrixSlice,
  userId: string,
  since: null | number,
): SyncResult {
  const join: JsonObject = {};
  const invite: JsonObject = {};
  const leave: JsonObject = {};
  for (const roomId of m.roomOrder) {
    const room = m.rooms[roomId];
    const member = room?.members[userId];
    if (!room || !member) continue;
    if (member.membership === 'join') {
      if (since === null || member.seq > since) {
        join[roomId] = snapshot(
          room,
          userId,
          since,
          m.config.syncTimelineLimit,
        );
      } else {
        const changes = delta(room, userId, since);
        if (changes) join[roomId] = changes;
      }
    } else if (member.membership === 'invite') {
      // 初始 sync 带上所有未处理邀请；增量只在邀请新出现时带一次。
      if (since === null || member.seq > since) {
        invite[roomId] = inviteState(room, userId);
      }
    } else if (since !== null && member.seq > since) {
      leave[roomId] = {};
    }
  }
  const hasContent =
    Object.keys(join).length > 0 ||
    Object.keys(invite).length > 0 ||
    Object.keys(leave).length > 0;
  const body: JsonObject = { next_batch: `s${m.seq}` };
  if (since === null || hasContent) body.rooms = { join, invite, leave };
  return { body, initial: since === null, hasContent };
}
