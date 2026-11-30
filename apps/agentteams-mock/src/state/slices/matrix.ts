import type { JsonObject } from '../../types';
import type { AutoReplyConfig, SeedEnv } from '../seed-env';
import type { FixtureRoom } from '../seed/matrix-fixture';

import { Buffer } from 'node:buffer';

import { isRecord } from '../../types';
import {
  HOMESERVER,
  localpartOf,
  mxid,
  roomId,
  SEED_ACCOUNTS,
  SERVER_NAME,
} from '../seed/directory';
import { loadMatrixFixture } from '../seed/matrix-fixture';

export interface MatrixUser {
  user_id: string;
  displayname: string;
  kind: 'human' | 'manager' | 'worker';
  dashboard_level?: number;
  runtime?: string;
}

export interface MatrixToken {
  user_id: string;
  device_id: string;
  /** 种子 token（05 §8.5.1）：reset 之后恒有效。 */
  seed: boolean;
  revoked: boolean;
}

export interface MediaEntry {
  mxc: string;
  filename: string;
  content_type: string;
  /** 字节以 base64 存放，保证 slice 可 JSON 序列化。 */
  base64: string;
  size: number;
  seed: boolean;
}

/** 入库事件 = 下发给客户端的事件原样 + 全局序号。 */
export interface StoredEvent {
  event_id: string;
  type: string;
  sender: string;
  origin_server_ts: number;
  content: JsonObject;
  state_key?: string;
  redacts?: string;
  seq: number;
}

export type Membership = 'invite' | 'join' | 'leave';

export interface MemberEntry {
  membership: Membership;
  /** 成员关系最近一次变化的序号（增量 sync 据此判断「新加入 → 全量快照」）。 */
  seq: number;
}

export interface Room {
  room_id: string;
  name: null | string;
  creator: string;
  /** 当前状态：`(type, state_key)` 唯一。 */
  state: StoredEvent[];
  /**
   * 时间线（旧 → 新）。种子里只有消息与 redaction；运行期写入的状态事件
   * （成员变化、改名、com.agentteams.*）也进时间线，与 Matrix 规范一致。
   * `/messages` 的分页令牌 `t<下标>` 指向这个数组。
   */
  timeline: StoredEvent[];
  members: Record<string, MemberEntry>;
  typing: string[];
  typingSeq: number;
  receipts: Record<string, { event_id: string; seq: number; ts: number }>;
  fullyRead: Record<string, string>;
  unread: Record<string, { h: number; n: number; seq: number }>;
  lastTs: number;
}

export interface MatrixConfig {
  /** 自动回复（05 §9.4）。本服务缺省开启，见 README「与文档的差异」。 */
  autoReply: AutoReplyConfig;
  /** true 时任何带 filter 的 /sync 返回 400 M_UNKNOWN。 */
  rejectSyncFilter: boolean;
  searchMode: 'disabled' | 'error' | 'not-found' | 'ok';
  /** 增量 sync 无变化时的最长挂起时间上限。 */
  syncHoldMaxMs: number;
  /** 初始 sync 每个房间下发的 timeline 条数；增量永不截断。 */
  syncTimelineLimit: number;
  uploadMaxBytes: null | number;
}

export interface MatrixSlice {
  serverName: string;
  homeserver: string;
  bootMs: number;
  /** 全局单调序号：任何 sync 可见的变化都递增。 */
  seq: number;
  resetSeq: number;
  users: Record<string, MatrixUser>;
  tokens: Record<string, MatrixToken>;
  rooms: Record<string, Room>;
  /** `/joined-rooms` 与 sync 的房间顺序（夹具顺序 + 运行期新建）。 */
  roomOrder: string[];
  media: Record<string, MediaEntry>;
  uploadCounter: number;
  config: MatrixConfig;
}

export function defaultMatrixConfig(autoReply: AutoReplyConfig): MatrixConfig {
  return {
    autoReply: { ...autoReply },
    rejectSyncFilter: false,
    searchMode: 'ok',
    syncHoldMaxMs: 60_000,
    syncTimelineLimit: 20,
    uploadMaxBytes: null,
  };
}

/** 登录签发的 token / device 是确定性的：同一账号反复登录得到同一个 token。 */
export function loginTokenFor(localpart: string): {
  deviceId: string;
  token: string;
} {
  return { deviceId: `D-${localpart}`, token: `mx-${localpart}` };
}

const CONFIRMATION_IN_TEXT = /("confirmation_id"\s*:\s*")([^"\\]+)(")/g;

/** 装载期替换：`{ "$ts": n }` → `bootMs + n`；`confirmation_id` 追加后缀。 */
function hydrate(value: unknown, env: SeedEnv, key?: string): unknown {
  const suffix = env.options.confirmationSuffix;
  if (typeof value === 'string') {
    if (!suffix) return value;
    if (key === 'confirmation_id') return `${value}${suffix}`;
    return value.replaceAll(
      CONFIRMATION_IN_TEXT,
      (_m, head: string, id: string, tail: string) =>
        `${head}${id}${suffix}${tail}`,
    );
  }
  if (Array.isArray(value)) return value.map((item) => hydrate(item, env));
  if (isRecord(value)) {
    const keys = Object.keys(value);
    if (keys.length === 1 && typeof value.$ts === 'number') {
      return env.bootMs + value.$ts;
    }
    const out: JsonObject = {};
    for (const k of keys) out[k] = hydrate(value[k], env, k);
    return out;
  }
  return value;
}

interface SeqCounter {
  value: number;
}

function buildRoom(
  fx: FixtureRoom,
  env: SeedEnv,
  users: Record<string, MatrixUser>,
  extraMembers: string[],
  counter: SeqCounter,
): Room {
  const firstId = fx.events[0]?.id ?? '';
  const prefix =
    /^\$([a-z]+)_/.exec(firstId)?.[1] ??
    fx.room_id.replace(/^!/, '').replace(/:.*$/, '');

  const drafts: Omit<StoredEvent, 'seq'>[] = fx.events.map((event) => ({
    event_id: event.id,
    type: event.type ?? 'm.room.message',
    sender: event.sender,
    origin_server_ts: env.bootMs - event.ago_s * 1000,
    content: hydrate(event.content, env) as JsonObject,
    ...(event.redacts === undefined ? {} : { redacts: event.redacts }),
  }));
  const generated = fx.generated_events?.count ?? 0;
  for (let i = 1; i <= generated; i++) {
    const nnn = String(i).padStart(3, '0');
    drafts.push({
      event_id: `$${prefix}_h${nnn}`,
      type: 'm.room.message',
      sender: i % 2 === 1 ? mxid('alice') : mxid('observer'),
      origin_server_ts: env.bootMs - (90_000 - (i - 1) * 60) * 1000,
      content: { msgtype: 'm.text', body: `历史消息 #${nnn}` },
    });
  }
  drafts.sort((a, b) => a.origin_server_ts - b.origin_server_ts);

  const earliest = drafts[0]?.origin_server_ts ?? env.bootMs - 86_400_000;
  let stateTs = earliest - 60_000;
  const state: StoredEvent[] = [];
  const pushState = (
    type: string,
    stateKey: string,
    sender: string,
    content: JsonObject,
    idSuffix: string,
    ts?: number,
  ) => {
    state.push({
      event_id: `$${prefix}_${idSuffix}`,
      type,
      sender,
      origin_server_ts: ts ?? stateTs,
      content,
      state_key: stateKey,
      seq: ++counter.value,
    });
    stateTs += 100;
  };

  pushState('m.room.create', '', fx.creator, { room_version: '10' }, 'create');
  if (fx.name !== null) {
    pushState('m.room.name', '', fx.creator, { name: fx.name }, 'name');
  }
  const members: Record<string, MemberEntry> = {};
  for (const userId of [...fx.members, ...extraMembers]) {
    pushState(
      'm.room.member',
      userId,
      userId,
      {
        membership: 'join',
        displayname: users[userId]?.displayname ?? localpartOf(userId),
      },
      `m_${localpartOf(userId)}`,
    );
    members[userId] = { membership: 'join', seq: counter.value };
  }
  for (const invite of fx.invites ?? []) {
    pushState(
      'm.room.member',
      invite.user_id,
      invite.inviter,
      {
        membership: 'invite',
        displayname:
          users[invite.user_id]?.displayname ?? localpartOf(invite.user_id),
      },
      `m_${localpartOf(invite.user_id)}`,
      env.bootMs - invite.ago_s * 1000,
    );
    members[invite.user_id] = { membership: 'invite', seq: counter.value };
  }

  const timeline: StoredEvent[] = drafts.map((draft) => ({
    ...draft,
    seq: ++counter.value,
  }));
  const tsById = new Map(timeline.map((e) => [e.event_id, e.origin_server_ts]));

  const receipts: Room['receipts'] = {};
  const fullyRead: Room['fullyRead'] = {};
  const unread: Room['unread'] = {};
  for (const [userId, read] of Object.entries(fx.read)) {
    if (read.receipt) {
      receipts[userId] = {
        event_id: read.receipt,
        seq: ++counter.value,
        ts: tsById.get(read.receipt) ?? earliest,
      };
    }
    if (read.fully_read) fullyRead[userId] = read.fully_read;
    if (read.unread) {
      unread[userId] = {
        n: read.unread[0],
        h: read.unread[1],
        seq: ++counter.value,
      };
    }
  }

  let lastTs = 0;
  for (const event of [...state, ...timeline]) {
    if (event.origin_server_ts > lastTs) lastTs = event.origin_server_ts;
  }

  return {
    room_id: fx.room_id,
    name: fx.name,
    creator: fx.creator,
    state,
    timeline,
    members,
    typing: [],
    typingSeq: 0,
    receipts,
    fullyRead,
    unread,
    lastTs,
  };
}

export function seedMatrix(env: SeedEnv): MatrixSlice {
  const fixture = loadMatrixFixture();
  const previous = env.previous?.matrix as MatrixSlice | undefined;
  const counter: SeqCounter = { value: env.baseSeq };

  const users: Record<string, MatrixUser> = {};
  const tokens: Record<string, MatrixToken> = {};
  for (const user of fixture.users) {
    users[user.user_id] = {
      user_id: user.user_id,
      displayname: user.displayname,
      kind: user.kind,
      ...(user.dashboard_level === undefined
        ? {}
        : { dashboard_level: user.dashboard_level }),
      ...(user.runtime === undefined ? {} : { runtime: user.runtime }),
    };
    if (user.access_token && user.device_id) {
      tokens[user.access_token] = {
        user_id: user.user_id,
        device_id: user.device_id,
        seed: true,
        revoked: false,
      };
    }
  }
  // 账号表里不在夹具中的账号（operator / viewer / l1–l3 / 场景账号）补一个 Matrix 身份。
  const extraByRoom = new Map<string, string[]>();
  for (const account of SEED_ACCOUNTS) {
    const userId = mxid(account.username);
    if (!users[userId]) {
      users[userId] = {
        user_id: userId,
        displayname: account.displayname,
        kind: 'human',
        ...(account.level === undefined
          ? {}
          : { dashboard_level: account.level }),
      };
    }
    for (const room of account.extraRooms) {
      const list = extraByRoom.get(roomId(room)) ?? [];
      list.push(userId);
      extraByRoom.set(roomId(room), list);
    }
  }
  if (previous && !env.options.dropSessions) {
    for (const [token, entry] of Object.entries(previous.tokens)) {
      if (!entry.seed && users[entry.user_id]) tokens[token] = { ...entry };
    }
  }

  const media: Record<string, MediaEntry> = {};
  for (const item of fixture.media) {
    const bytes =
      item.base64 === undefined
        ? Buffer.from(item.text ?? '', 'utf8')
        : Buffer.from(item.base64, 'base64');
    media[item.mxc] = {
      mxc: item.mxc,
      filename: item.filename,
      content_type: item.content_type,
      base64: bytes.toString('base64'),
      size: bytes.length,
      seed: true,
    };
  }

  const rooms: Record<string, Room> = {};
  const roomOrder: string[] = [];
  if (env.options.seed === 'default') {
    for (const fx of fixture.rooms) {
      rooms[fx.room_id] = buildRoom(
        fx,
        env,
        users,
        extraByRoom.get(fx.room_id) ?? [],
        counter,
      );
      roomOrder.push(fx.room_id);
    }
  }

  return {
    serverName: SERVER_NAME,
    homeserver: HOMESERVER,
    bootMs: env.bootMs,
    seq: counter.value,
    resetSeq: env.resetSeq,
    users,
    tokens,
    rooms,
    roomOrder,
    media,
    uploadCounter: 0,
    config: defaultMatrixConfig(env.defaults.autoReply),
  };
}
