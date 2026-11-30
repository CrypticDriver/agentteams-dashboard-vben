import type { TimerRegistry } from '../http/timers';
import type { MockClock } from '../state/clock';
import type { MockState } from '../state/index';
import type {
  MatrixSlice,
  MatrixToken,
  MediaEntry,
  Membership,
  Room,
  StoredEvent,
} from '../state/slices/matrix';
import type { JsonObject } from '../types';

import { Buffer } from 'node:buffer';

import { HttpError, matrixError } from '../http/errors';
import { localpartOf } from '../state/seed/directory';
import { loginTokenFor } from '../state/slices/matrix';
import { isRecord } from '../types';

export interface EventDraft {
  sender: string;
  type?: string;
  content: JsonObject;
  state_key?: string;
  redacts?: string;
  /** 缺省 `$ev_<seq>`；显式给出且已存在 → 400。 */
  event_id?: string;
  /** 回填历史时间（毫秒）；缺省 `max(now, 房间最后事件 ts + 1)`。 */
  ts?: number;
}

export interface PendingSync {
  user_id: string;
  since: string;
  /** 真实时间。 */
  startedAt: number;
}

export type WaitResult = 'abort' | 'change' | 'timeout';

interface EngineDeps {
  clock: MockClock;
  state: MockState;
  timers: TimerRegistry;
}

/** 下发给客户端的事件：去掉内部 `seq`，按需补 `room_id`（sync 里不带，/messages 等带）。 */
export function toWireEvent(event: StoredEvent, roomId?: string): JsonObject {
  const out: JsonObject = {
    type: event.type,
    event_id: event.event_id,
    sender: event.sender,
    origin_server_ts: event.origin_server_ts,
    content: event.content,
  };
  if (event.state_key !== undefined) out.state_key = event.state_key;
  if (event.redacts !== undefined) out.redacts = event.redacts;
  if (roomId !== undefined) out.room_id = roomId;
  return out;
}

export function relationOf(
  content: JsonObject,
): undefined | { event_id?: string; rel_type?: string } {
  const rel = content['m.relates_to'];
  if (!isRecord(rel)) return undefined;
  return {
    ...(typeof rel.event_id === 'string' ? { event_id: rel.event_id } : {}),
    ...(typeof rel.rel_type === 'string' ? { rel_type: rel.rel_type } : {}),
  };
}

function isMembership(value: unknown): value is Membership {
  return value === 'invite' || value === 'join' || value === 'leave';
}

/**
 * Matrix 状态的唯一写入口。所有路由与 `/__mock/*` 注入都经由这里：
 * 分配全局 seq → 更新房间状态 / 未读 → 唤醒挂起的 `/sync`。
 * 不存在「只推 sync、不入库」的旁路（05 §9.0）。
 */
export class MatrixEngine {
  /** 挂起中的 `/sync`（只用于 `/__mock/state` 观测）。 */
  readonly pendingSyncs = new Set<PendingSync>();
  get slice(): MatrixSlice {
    return this.state.matrix;
  }
  private readonly clock: MockClock;
  private readonly state: MockState;
  private readonly timers: TimerRegistry;
  private readonly typingTimers = new Map<string, NodeJS.Timeout>();

  private readonly waiters = new Set<() => void>();

  constructor(deps: EngineDeps) {
    this.clock = deps.clock;
    this.state = deps.state;
    this.timers = deps.timers;
  }

  /** reset 之后调用：清运行期句柄并让挂起的 `/sync` 立即重算（会得到全量快照）。 */
  afterReset(): void {
    this.typingTimers.clear();
    this.wake();
  }

  /** 写入一个事件。返回入库后的事件（含 seq）。 */
  appendEvent(roomId: string, draft: EventDraft): StoredEvent {
    const m = this.slice;
    const room = this.requireRoom(roomId);
    const type = draft.type ?? 'm.room.message';
    if (
      draft.event_id !== undefined &&
      this.findEventAnywhere(draft.event_id)
    ) {
      throw new HttpError(400, {
        ok: false,
        error: `event_id already exists: ${draft.event_id}`,
      });
    }
    const seq = ++m.seq;
    const ts = draft.ts ?? Math.max(this.clock.now(), room.lastTs + 1);
    const event: StoredEvent = {
      event_id: draft.event_id ?? `$ev_${seq}`,
      type,
      sender: draft.sender,
      origin_server_ts: ts,
      content: draft.content,
      ...(draft.state_key === undefined ? {} : { state_key: draft.state_key }),
      ...(draft.redacts === undefined ? {} : { redacts: draft.redacts }),
      seq,
    };

    // 回填历史时间的事件按 ts 插入，保证 /messages 的顺序与时间一致。
    const last = room.timeline.at(-1);
    if (last && ts < last.origin_server_ts) {
      let index = room.timeline.findIndex((e) => e.origin_server_ts > ts);
      if (index === -1) index = room.timeline.length;
      room.timeline.splice(index, 0, event);
    } else {
      room.timeline.push(event);
    }
    if (ts > room.lastTs) room.lastTs = ts;

    if (event.state_key !== undefined) this.applyState(room, event);
    if (type === 'm.room.redaction' && event.redacts !== undefined) {
      const target = room.timeline.find((e) => e.event_id === event.redacts);
      if (target) target.content = {};
    }
    if (
      type === 'm.room.message' &&
      relationOf(event.content)?.rel_type !== 'm.replace'
    ) {
      this.countUnread(room, event);
    }
    this.wake();
    return event;
  }

  /** 运行期新建房间（`POST /__mock/rooms`）。 */
  createRoom(spec: {
    creator: string;
    invites?: { inviter: string; user_id: string }[];
    members: string[];
    name?: string;
    room_id: string;
  }): Room {
    const m = this.slice;
    if (m.rooms[spec.room_id]) {
      throw new HttpError(400, {
        ok: false,
        error: `room already exists: ${spec.room_id}`,
      });
    }
    const room: Room = {
      room_id: spec.room_id,
      name: null,
      creator: spec.creator,
      state: [],
      timeline: [],
      members: {},
      typing: [],
      typingSeq: 0,
      receipts: {},
      fullyRead: {},
      unread: {},
      lastTs: 0,
    };
    m.rooms[spec.room_id] = room;
    m.roomOrder.push(spec.room_id);
    this.appendEvent(spec.room_id, {
      sender: spec.creator,
      type: 'm.room.create',
      state_key: '',
      content: { room_version: '10' },
    });
    if (spec.name !== undefined) {
      this.appendEvent(spec.room_id, {
        sender: spec.creator,
        type: 'm.room.name',
        state_key: '',
        content: { name: spec.name },
      });
    }
    for (const userId of spec.members) {
      this.setMembership(spec.room_id, userId, 'join', userId);
    }
    for (const invite of spec.invites ?? []) {
      this.setMembership(
        spec.room_id,
        invite.user_id,
        'invite',
        invite.inviter,
      );
    }
    return room;
  }

  findEvent(roomId: string, eventId: string): StoredEvent | undefined {
    const room = this.slice.rooms[roomId];
    return (
      room?.timeline.find((e) => e.event_id === eventId) ??
      room?.state.find((e) => e.event_id === eventId)
    );
  }

  /** 登录签发 token（同一账号恒为同一个 token；被吊销过则重新生效）。 */
  issueToken(userId: string): { access_token: string; device_id: string } {
    const { deviceId, token } = loginTokenFor(localpartOf(userId));
    this.slice.tokens[token] = {
      user_id: userId,
      device_id: deviceId,
      seed: false,
      revoked: false,
    };
    return { access_token: token, device_id: deviceId };
  }

  joinedRooms(userId: string): string[] {
    const m = this.slice;
    return m.roomOrder.filter(
      (id) => m.rooms[id]?.members[userId]?.membership === 'join',
    );
  }

  membership(roomId: string, userId: string): Membership | undefined {
    return this.slice.rooms[roomId]?.members[userId]?.membership;
  }

  /** 路由用：房间不存在 → 404，非成员 → 403（05 §6.13）。 */
  requireJoined(roomId: string, userId: string): Room {
    const room = this.slice.rooms[roomId];
    if (!room) throw matrixError(404, 'M_NOT_FOUND', 'Room not found');
    if (room.members[userId]?.membership !== 'join') {
      throw matrixError(403, 'M_FORBIDDEN', 'User not in room');
    }
    return room;
  }

  requireRoom(roomId: string): Room {
    const room = this.slice.rooms[roomId];
    if (!room) {
      throw new HttpError(404, { ok: false, error: `unknown room: ${roomId}` });
    }
    return room;
  }

  /** 吊销 token；挂起中的 `/sync` 会被唤醒并返回 401。 */
  revokeTokens(filter: {
    access_token?: string;
    device_id?: string;
    user_id?: string;
  }): number {
    let count = 0;
    for (const [token, entry] of Object.entries(this.slice.tokens)) {
      if (entry.revoked) continue;
      if (filter.access_token !== undefined && filter.access_token !== token) {
        continue;
      }
      if (filter.user_id !== undefined && filter.user_id !== entry.user_id) {
        continue;
      }
      if (
        filter.device_id !== undefined &&
        filter.device_id !== entry.device_id
      ) {
        continue;
      }
      entry.revoked = true;
      count += 1;
    }
    if (count > 0) this.wake();
    return count;
  }

  setFullyRead(roomId: string, userId: string, eventId: string): void {
    this.requireRoom(roomId).fullyRead[userId] = eventId;
  }

  /**
   * 成员关系变化（邀请 / 加入 / 离开 / 被踢）一律写成 `m.room.member` 状态事件，
   * 这样 sync、/members、/state 三处自然一致。
   */
  setMembership(
    roomId: string,
    userId: string,
    membership: Membership,
    sender: string,
  ): StoredEvent {
    const user = this.slice.users[userId];
    return this.appendEvent(roomId, {
      sender,
      type: 'm.room.member',
      state_key: userId,
      content: {
        membership,
        displayname: user?.displayname ?? localpartOf(userId),
      },
    });
  }

  /** 写 `m.read` 回执并把该用户在该房间的未读清零（05 §6.6）。 */
  setReceipt(roomId: string, userId: string, eventId: string): void {
    const room = this.requireRoom(roomId);
    const seq = ++this.slice.seq;
    room.receipts[userId] = {
      event_id: eventId,
      seq,
      ts: Math.max(this.clock.now(), room.lastTs),
    };
    room.unread[userId] = { n: 0, h: 0, seq };
    this.wake();
  }

  setTyping(
    roomId: string,
    userId: string,
    typing: boolean,
    timeoutMs = 30_000,
  ): void {
    const room = this.requireRoom(roomId);
    const key = `${roomId}|${userId}`;
    this.timers.clear(this.typingTimers.get(key));
    this.typingTimers.delete(key);
    const has = room.typing.includes(userId);
    if (typing) {
      if (!has) {
        room.typing.push(userId);
        room.typingSeq = ++this.slice.seq;
        this.wake();
      }
      this.typingTimers.set(
        key,
        this.timers.set(() => {
          this.typingTimers.delete(key);
          if (this.slice.rooms[roomId]) this.setTyping(roomId, userId, false);
        }, timeoutMs),
      );
    } else if (has) {
      room.typing = room.typing.filter((id) => id !== userId);
      room.typingSeq = ++this.slice.seq;
      this.wake();
    }
  }

  setUnread(roomId: string, userId: string, n: number, h: number): void {
    const room = this.requireRoom(roomId);
    room.unread[userId] = { n, h, seq: ++this.slice.seq };
    this.wake();
  }

  storeMedia(
    filename: string,
    contentType: string,
    bytes: Uint8Array,
  ): MediaEntry {
    const m = this.slice;
    const mediaId = `up_${++m.uploadCounter}`;
    const entry: MediaEntry = {
      mxc: `mxc://${m.serverName}/${mediaId}`,
      filename,
      content_type: contentType,
      base64: Buffer.from(bytes).toString('base64'),
      size: bytes.byteLength,
      seed: false,
    };
    m.media[entry.mxc] = entry;
    return entry;
  }

  /** 有效（未吊销）的 token 记录。 */
  token(accessToken: string | undefined): MatrixToken | undefined {
    if (accessToken === undefined) return undefined;
    const entry = this.slice.tokens[accessToken];
    return entry && !entry.revoked ? entry : undefined;
  }

  /**
   * 等到「任何 sync 可见的变化」或超时。调用方醒来后自己重算响应
   * （游标只由请求里的 since 决定，这里不记任何每客户端状态）。
   */
  waitForChange(ms: number, signal?: AbortSignal): Promise<WaitResult> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: WaitResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.waiters.delete(onWake);
        signal?.removeEventListener('abort', onAbort);
        resolve(result);
      };
      const onWake = () => finish('change');
      const onAbort = () => finish('abort');
      const timer = setTimeout(() => finish('timeout'), Math.max(0, ms));
      timer.unref();
      this.waiters.add(onWake);
      if (signal?.aborted) finish('abort');
      else signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  wake(): void {
    for (const waiter of [...this.waiters]) waiter();
  }

  private applyState(room: Room, event: StoredEvent): void {
    const index = room.state.findIndex(
      (e) => e.type === event.type && e.state_key === event.state_key,
    );
    if (index === -1) room.state.push(event);
    else room.state[index] = event;

    if (event.type === 'm.room.name') {
      const name = event.content.name;
      room.name = typeof name === 'string' && name !== '' ? name : null;
    }
    if (event.type === 'm.room.member' && event.state_key !== undefined) {
      const raw = event.content.membership;
      const membership: Membership = isMembership(raw) ? raw : 'leave';
      room.members[event.state_key] = { membership, seq: event.seq };
      if (membership !== 'join' && room.typing.includes(event.state_key)) {
        room.typing = room.typing.filter((id) => id !== event.state_key);
        room.typingSeq = event.seq;
      }
    }
  }

  /** 未读规则（05 §6.6）：其他人发的非修订消息 +1；提及则 highlight +1。只给人类成员计。 */
  private countUnread(room: Room, event: StoredEvent): void {
    const mentions = event.content['m.mentions'];
    const mentioned =
      isRecord(mentions) && Array.isArray(mentions.user_ids)
        ? mentions.user_ids
        : [];
    const body =
      typeof event.content.body === 'string' ? event.content.body : '';
    for (const [userId, member] of Object.entries(room.members)) {
      if (member.membership !== 'join' || userId === event.sender) continue;
      if (this.slice.users[userId]?.kind !== 'human') continue;
      const current = room.unread[userId] ?? { n: 0, h: 0, seq: 0 };
      const highlight =
        mentioned.includes(userId) || body.includes(localpartOf(userId));
      room.unread[userId] = {
        n: current.n + 1,
        h: current.h + (highlight ? 1 : 0),
        seq: event.seq,
      };
    }
  }

  private findEventAnywhere(eventId: string): boolean {
    for (const room of Object.values(this.slice.rooms)) {
      if (room.timeline.some((e) => e.event_id === eventId)) return true;
      if (room.state.some((e) => e.event_id === eventId)) return true;
    }
    return false;
  }
}
