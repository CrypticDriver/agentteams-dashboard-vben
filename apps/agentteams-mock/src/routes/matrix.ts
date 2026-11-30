import type { MockContext } from '../context';
import type { PendingSync } from '../matrix/engine';
import type { SeedAccount } from '../state/seed/directory';
import type { MatrixToken, StoredEvent } from '../state/slices/matrix';
import type { Ctx, JsonObject } from '../types';

import { Buffer } from 'node:buffer';

import { matrixError } from '../http/errors';
import {
  bearerToken,
  binary,
  json,
  param,
  query,
  readJson,
} from '../http/respond';
import { relationOf, toWireEvent } from '../matrix/engine';
import { buildSync, parseSince } from '../matrix/sync';
import { HOMESERVER_DOWN, localpartOf, mxid } from '../state/seed/directory';
import { isRecord } from '../types';

const MISSING_HOMESERVER =
  'Missing homeserver URL. Provide via ?homeserver= parameter.';
const MISSING_TOKEN = 'Missing access token. Provide via Authorization header.';
const UPSTREAM_DOWN = 'fetch failed';
const UNKNOWN_TOKEN = {
  errcode: 'M_UNKNOWN_TOKEN',
  error: 'Invalid access token',
  soft_logout: false,
};
const ROOM_ID = /^![\w.=/+-]+:[A-Za-z0-9.-]+(?::\d+)?$/;
const ROOM_ALIAS_WITH_PORT = /^#[\w.-]+:[A-Za-z0-9.-]+(?::\d+)?$/;
const ROOM_ALIAS = /^#[\w.-]+:[A-Za-z0-9.-]+$/;

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function isDown(homeserver: string): boolean {
  return homeserver.replace(/\/+$/, '') === HOMESERVER_DOWN;
}

function clampInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const n = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/** 分页令牌 `<前缀><下标>`；不认识的令牌按缺省处理。 */
function tokenIndex(
  raw: string | undefined,
  prefix: string,
  fallback: number,
  max: number,
): number {
  if (raw === undefined) return fallback;
  const match = new RegExp(`^${prefix}(\\d+)$`).exec(raw);
  if (!match) return fallback;
  return Math.max(0, Math.min(max, Number(match[1])));
}

export function register(ctx: MockContext): void {
  const { api, bot, matrix } = ctx;

  /**
   * 代理路由的公共前置（源 `proxy-helper.ts`）：homeserver → token 是否携带 → 上游是否可达 → token 是否有效。
   * `preconditionStatus`：源里前两项失败时各路由的 catch 回的状态码（400 或 502，见 05 §0.3）。
   */
  const upstream = (
    c: Ctx,
    preconditionStatus: 400 | 502,
  ): MatrixToken | Response => {
    const homeserver = query(c, 'homeserver');
    if (homeserver === undefined) {
      return json(c, { error: MISSING_HOMESERVER }, preconditionStatus);
    }
    if (!isHttpUrl(homeserver)) {
      return json(
        c,
        { error: 'Invalid homeserver URL format' },
        preconditionStatus,
      );
    }
    const raw = bearerToken(c);
    if (raw === undefined) {
      return json(c, { error: MISSING_TOKEN }, preconditionStatus);
    }
    if (isDown(homeserver)) return json(c, { error: UPSTREAM_DOWN }, 502);
    const token = matrix.token(raw);
    if (!token) return json(c, UNKNOWN_TOKEN, 401);
    return token;
  };

  // ───────────────────────── 登录 ─────────────────────────

  const login = (isStatic: boolean) => async (c: Ctx) => {
    const unreachable = (message: string) =>
      json(
        c,
        isStatic
          ? { error: message, reason: 'unreachable' }
          : { error: message },
        502,
      );
    const body = await readJson(c);
    if (!isRecord(body)) return unreachable('Unexpected end of JSON input');
    const homeserver =
      typeof body.homeserver === 'string' ? body.homeserver : '';
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!homeserver || !username || !password) {
      return json(
        c,
        { error: 'Missing required fields: homeserver, username, password' },
        400,
      );
    }
    if (!isHttpUrl(homeserver)) {
      return json(c, { error: 'Invalid homeserver URL' }, 400);
    }
    if (isDown(homeserver)) return unreachable(UPSTREAM_DOWN);

    const localpart = username.startsWith('@')
      ? localpartOf(username)
      : username;
    const account: SeedAccount | undefined = ctx.state.auth.accounts.find(
      (a) => a.username === localpart,
    );
    if (account?.scenario === 'timeout') {
      return unreachable('This operation was aborted');
    }
    if (!account || account.password !== password) {
      return json(
        c,
        { error: 'Invalid username or password', code: 'M_FORBIDDEN' },
        403,
      );
    }
    const userId = mxid(account.username);
    const issued = matrix.issueToken(userId);
    return json(c, {
      access_token: issued.access_token,
      user_id: userId,
      home_server: ctx.state.matrix.serverName,
      device_id: issued.device_id,
    });
  };
  api.post('/api/matrix/login', login(false), { name: 'matrix.login' });
  api.post('/api/matrix/static-login', login(true), {
    name: 'matrix.static-login',
  });

  api.post(
    '/api/matrix/delete-devices',
    async (c) => {
      const raw = bearerToken(c);
      if (raw === undefined) {
        return json(
          c,
          { error: 'Missing Authorization header (Bearer <access_token>)' },
          401,
        );
      }
      const body = await readJson(c);
      if (!isRecord(body)) return json(c, { error: 'Invalid JSON body' }, 400);
      const homeserver =
        typeof body.homeserver === 'string' ? body.homeserver : '';
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId : '';
      if (!homeserver || !deviceId) {
        return json(
          c,
          { error: 'Missing required fields: homeserver, deviceId' },
          400,
        );
      }
      if (!isHttpUrl(homeserver)) {
        return json(c, { error: 'Invalid homeserver URL' }, 400);
      }
      if (isDown(homeserver)) {
        return json(c, { error: UPSTREAM_DOWN, reason: 'unreachable' }, 502);
      }
      const token = matrix.token(raw);
      if (!token) {
        return json(
          c,
          { error: UNKNOWN_TOKEN.error, code: UNKNOWN_TOKEN.errcode },
          401,
        );
      }
      // 吊销该用户这台设备上的所有 token；之后用它们调任何 Matrix 路由都是 401 M_UNKNOWN_TOKEN。
      const revoked = matrix.revokeTokens({
        user_id: token.user_id,
        device_id: deviceId,
      });
      if (revoked === 0) {
        return json(c, { error: 'Device not found', code: 'M_NOT_FOUND' }, 404);
      }
      return json(c, { success: true });
    },
    { name: 'matrix.delete-devices' },
  );

  // ───────────────────────── sync ─────────────────────────

  api.get(
    '/api/matrix/sync',
    async (c) => {
      const first = upstream(c, 400);
      if (first instanceof Response) return first;
      const raw = bearerToken(c);
      const config = ctx.state.matrix.config;
      if (query(c, 'filter') !== undefined && config.rejectSyncFilter) {
        return json(c, { errcode: 'M_UNKNOWN', error: 'Invalid filter' }, 400);
      }
      const requested = clampInt(query(c, 'timeout'), 30_000, 0, 60_000);
      const since = query(c, 'since');
      const startedAt = Date.now();
      const pending: PendingSync = {
        user_id: first.user_id,
        since: since ?? '',
        startedAt,
      };
      try {
        for (;;) {
          // 每次醒来都重新校验 token 并重算：游标只由请求里的 since 决定。
          const token = matrix.token(raw);
          if (!token) return json(c, UNKNOWN_TOKEN, 401);
          const m = ctx.state.matrix;
          const result = buildSync(m, token.user_id, parseSince(m, since));
          if (result.initial || result.hasContent) return json(c, result.body);
          const hold = Math.min(requested, m.config.syncHoldMaxMs);
          const remaining = hold - (Date.now() - startedAt);
          if (remaining <= 0) return json(c, result.body);
          matrix.pendingSyncs.add(pending);
          const outcome = await matrix.waitForChange(
            remaining,
            c.req.raw.signal,
          );
          if (outcome === 'abort') return json(c, result.body);
        }
      } finally {
        matrix.pendingSyncs.delete(pending);
      }
    },
    { name: 'matrix.sync' },
  );

  api.get(
    '/api/matrix/joined-rooms',
    (c) => {
      const token = upstream(c, 400);
      if (token instanceof Response) return token;
      return json(c, { joined_rooms: matrix.joinedRooms(token.user_id) }, 200, {
        'cache-control': 'private, no-store',
      });
    },
    { name: 'matrix.joined-rooms' },
  );

  // ───────────────────────── 邀请 ─────────────────────────

  /** join / leave / state-event 先校验 roomId，再做公共前置（前置失败一律 400）。 */
  const roomWrite = (
    c: Ctx,
    aliasPattern: RegExp,
  ): Response | { roomId: string; token: MatrixToken } => {
    const roomId = param(c, 'roomId');
    if (!ROOM_ID.test(roomId) && !aliasPattern.test(roomId)) {
      return json(
        c,
        { errcode: 'M_INVALID_ROOM_ID', error: 'invalid room id' },
        400,
      );
    }
    const token = upstream(c, 400);
    if (token instanceof Response) return token;
    return { roomId, token };
  };

  api.post(
    '/api/matrix/rooms/:roomId/join',
    (c) => {
      const pre = roomWrite(c, ROOM_ALIAS_WITH_PORT);
      if (pre instanceof Response) return pre;
      const { roomId, token } = pre;
      if (!ctx.state.matrix.rooms[roomId]) {
        throw matrixError(404, 'M_NOT_FOUND', 'Room not found');
      }
      const membership = matrix.membership(roomId, token.user_id);
      if (membership === 'join') return json(c, { room_id: roomId });
      if (membership !== 'invite') {
        throw matrixError(
          403,
          'M_FORBIDDEN',
          'You are not invited to this room.',
        );
      }
      matrix.setMembership(roomId, token.user_id, 'join', token.user_id);
      return json(c, { room_id: roomId });
    },
    { name: 'matrix.join' },
  );

  api.post(
    '/api/matrix/rooms/:roomId/leave',
    (c) => {
      const pre = roomWrite(c, ROOM_ALIAS_WITH_PORT);
      if (pre instanceof Response) return pre;
      const { roomId, token } = pre;
      if (!ctx.state.matrix.rooms[roomId]) {
        throw matrixError(404, 'M_NOT_FOUND', 'Room not found');
      }
      const membership = matrix.membership(roomId, token.user_id);
      if (membership !== 'join' && membership !== 'invite') {
        throw matrixError(403, 'M_FORBIDDEN', 'User not in room');
      }
      matrix.setMembership(roomId, token.user_id, 'leave', token.user_id);
      return json(c, {});
    },
    { name: 'matrix.leave' },
  );

  // ───────────────────────── 读 ─────────────────────────

  api.get(
    '/api/matrix/rooms/:roomId/members',
    (c) => {
      const token = upstream(c, 400);
      if (token instanceof Response) return token;
      const roomId = param(c, 'roomId');
      const room = matrix.requireJoined(roomId, token.user_id);
      return json(c, {
        chunk: room.state
          .filter((e) => e.type === 'm.room.member')
          .map((e) => toWireEvent(e, roomId)),
      });
    },
    { name: 'matrix.members' },
  );

  api.get(
    '/api/matrix/rooms/:roomId/state',
    (c) => {
      const token = upstream(c, 400);
      if (token instanceof Response) return token;
      const roomId = param(c, 'roomId');
      const room = matrix.requireJoined(roomId, token.user_id);
      return json(
        c,
        room.state.map((e) => toWireEvent(e, roomId)),
      );
    },
    { name: 'matrix.state' },
  );

  api.get(
    '/api/matrix/rooms/:roomId/messages',
    (c) => {
      const token = upstream(c, 400);
      if (token instanceof Response) return token;
      const roomId = param(c, 'roomId');
      const room = matrix.requireJoined(roomId, token.user_id);
      const total = room.timeline.length;
      const limit = clampInt(query(c, 'limit'), 50, 1, 1000);
      const from = query(c, 'from');
      const out: JsonObject = {};
      let events: StoredEvent[];
      if (query(c, 'dir') === 'f') {
        const start = tokenIndex(from, 't', 0, total);
        const end = Math.min(total, start + limit);
        events = room.timeline.slice(start, end);
        out.start = `t${start}`;
        if (end < total) out.end = `t${end}`;
      } else {
        // dir=b：令牌 t<k> 表示「下标 k 之前」，返回 k-1 … k-limit（新 → 旧）。
        const start = tokenIndex(from, 't', total, total);
        const end = Math.max(0, start - limit);
        events = room.timeline.slice(end, start).toReversed();
        out.start = `t${start}`;
        // 到达历史起点时不给 end，否则客户端会无限翻页（05 §1.8）。
        if (end > 0) out.end = `t${end}`;
      }
      return json(c, {
        chunk: events.map((e) => toWireEvent(e, roomId)),
        ...out,
      });
    },
    { name: 'matrix.messages' },
  );

  api.get(
    '/api/matrix/rooms/:roomId/relations/:eventId/:relType',
    (c) => {
      const token = upstream(c, 400);
      if (token instanceof Response) return token;
      const roomId = param(c, 'roomId');
      const eventId = param(c, 'eventId');
      const relType = param(c, 'relType');
      const room = matrix.requireJoined(roomId, token.user_id);
      const related = room.timeline
        .filter((e) => {
          const relation = relationOf(e.content);
          return (
            relation?.event_id === eventId && relation.rel_type === relType
          );
        })
        .toReversed();
      const limit = clampInt(query(c, 'limit'), 30, 1, 1000);
      const start = tokenIndex(query(c, 'from'), 'r', 0, related.length);
      const end = Math.min(related.length, start + limit);
      return json(c, {
        chunk: related.slice(start, end).map((e) => toWireEvent(e, roomId)),
        ...(end < related.length ? { next_batch: `r${end}` } : {}),
      });
    },
    { name: 'matrix.relations' },
  );

  api.get(
    '/api/matrix/rooms/:roomId/read-marker',
    (c) => {
      const token = upstream(c, 400);
      if (token instanceof Response) return token;
      const userId = query(c, 'userId');
      if (userId === undefined) {
        return json(c, { error: 'Missing userId parameter' }, 400);
      }
      if (userId !== token.user_id) {
        throw matrixError(
          403,
          'M_FORBIDDEN',
          'Cannot access account data for other users.',
        );
      }
      const roomId = param(c, 'roomId');
      const eventId = ctx.state.matrix.rooms[roomId]?.fullyRead[userId];
      if (eventId === undefined) {
        throw matrixError(404, 'M_NOT_FOUND', 'Account data not found');
      }
      return json(c, { event_id: eventId });
    },
    { name: 'matrix.read-marker.get' },
  );

  // ───────────────────────── 写 ─────────────────────────

  api.put(
    '/api/matrix/rooms/:roomId/read-marker',
    async (c) => {
      const token = upstream(c, 400);
      if (token instanceof Response) return token;
      if (query(c, 'userId') === undefined) {
        return json(c, { error: 'Missing userId parameter' }, 400);
      }
      const body = await readJson(c);
      const eventId =
        isRecord(body) && typeof body.event_id === 'string'
          ? body.event_id.trim()
          : '';
      if (!eventId) return json(c, { error: 'Missing event_id' }, 400);
      const roomId = param(c, 'roomId');
      matrix.requireJoined(roomId, token.user_id);
      // 上游是 POST /read_markers：标记记在 token 对应的用户名下。
      matrix.setFullyRead(roomId, token.user_id, eventId);
      return json(c, {});
    },
    { name: 'matrix.read-marker.put' },
  );

  api.post(
    '/api/matrix/rooms/:roomId/receipt',
    async (c) => {
      const token = upstream(c, 400);
      if (token instanceof Response) return token;
      const body = await readJson(c);
      const eventId =
        isRecord(body) && typeof body.eventId === 'string' ? body.eventId : '';
      if (!eventId) return json(c, { error: 'Missing eventId' }, 400);
      const roomId = param(c, 'roomId');
      matrix.requireJoined(roomId, token.user_id);
      matrix.setReceipt(roomId, token.user_id, eventId);
      return json(c, {});
    },
    { name: 'matrix.receipt' },
  );

  api.put(
    '/api/matrix/rooms/:roomId/send',
    async (c) => {
      const token = upstream(c, 502);
      if (token instanceof Response) return token;
      const body = await readJson(c);
      if (!isRecord(body)) {
        return json(c, { error: 'Unexpected end of JSON input' }, 502);
      }
      if (!body.body) return json(c, { error: 'Missing message body' }, 400);
      // 与源路由相同的白名单：其余字段（com.agentteams.answer 等）被丢弃。
      const content: JsonObject = {
        msgtype: body.msgtype ?? 'm.text',
        body: body.body,
      };
      if (body.format && body.formatted_body) {
        content.format = body.format;
        content.formatted_body = body.formatted_body;
      }
      if (body.url) content.url = body.url;
      if (body.info) content.info = body.info;
      for (const key of [
        'm.mentions',
        'm.relates_to',
        'm.new_content',
        'com.agentteams.long_message',
        'com.agentteams.file_refs',
      ]) {
        if (body[key]) content[key] = body[key];
      }
      const comment = body['com.agentteams.artifact_comment'];
      if (comment && typeof comment === 'object') {
        content['com.agentteams.artifact_comment'] = comment;
      }
      const roomId = param(c, 'roomId');
      matrix.requireJoined(roomId, token.user_id);
      // 没有客户端事务 id：同一请求重发就是两条消息（05 §1.14）。
      const event = matrix.appendEvent(roomId, {
        sender: token.user_id,
        content,
      });
      bot.onUserSend(roomId, event);
      return json(c, { event_id: event.event_id });
    },
    { name: 'matrix.send' },
  );

  api.put(
    '/api/matrix/rooms/:roomId/redact/:eventId',
    async (c) => {
      const token = upstream(c, 502);
      if (token instanceof Response) return token;
      const body = await readJson(c);
      const reason =
        isRecord(body) && typeof body.reason === 'string' ? body.reason : '';
      const roomId = param(c, 'roomId');
      const eventId = param(c, 'eventId');
      matrix.requireJoined(roomId, token.user_id);
      if (!matrix.findEvent(roomId, eventId)) {
        throw matrixError(404, 'M_NOT_FOUND', 'Event not found');
      }
      const event = matrix.appendEvent(roomId, {
        sender: token.user_id,
        type: 'm.room.redaction',
        redacts: eventId,
        content: reason ? { reason } : {},
      });
      return json(c, { event_id: event.event_id });
    },
    { name: 'matrix.redact' },
  );

  api.put(
    '/api/matrix/rooms/:roomId/typing/:userId',
    async (c) => {
      const token = upstream(c, 502);
      if (token instanceof Response) return token;
      const body = await readJson(c);
      if (!isRecord(body)) {
        return json(c, { error: 'Unexpected end of JSON input' }, 502);
      }
      const roomId = param(c, 'roomId');
      const userId = param(c, 'userId');
      if (userId !== token.user_id) {
        throw matrixError(
          403,
          'M_FORBIDDEN',
          'Cannot set another user as typing',
        );
      }
      matrix.requireJoined(roomId, token.user_id);
      const timeout =
        typeof body.timeout === 'number' && body.timeout > 0
          ? Math.min(body.timeout, 120_000)
          : 30_000;
      matrix.setTyping(roomId, userId, body.typing === true, timeout);
      return json(c, {});
    },
    { name: 'matrix.typing' },
  );

  api.post(
    '/api/matrix/rooms/:roomId/upload',
    async (c) => {
      const token = upstream(c, 502);
      if (token instanceof Response) return token;
      let file: File | null | string;
      try {
        const form = await c.req.raw.formData();
        file = form.get('file');
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unknown error';
        return json(c, { error: message }, 502);
      }
      if (file === null || typeof file === 'string') {
        return json(c, { error: 'Missing file' }, 400);
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const contentType = file.type || 'application/octet-stream';
      c.set('logBody', {
        filename: file.name,
        content_type: contentType,
        size: bytes.byteLength,
      });
      const max = ctx.state.matrix.config.uploadMaxBytes;
      if (max !== null && bytes.byteLength > max) {
        return json(
          c,
          { errcode: 'M_TOO_LARGE', error: 'Upload too large' },
          413,
        );
      }
      // 与真实 homeserver 一样，媒体不绑定房间；roomId 只是路由的一部分。
      const entry = matrix.storeMedia(file.name, contentType, bytes);
      return json(c, { content_uri: entry.mxc });
    },
    { name: 'matrix.upload' },
  );

  api.post(
    '/api/matrix/rooms/:roomId/state-event',
    async (c) => {
      const pre = roomWrite(c, ROOM_ALIAS);
      if (pre instanceof Response) return pre;
      const { roomId, token } = pre;
      const body = await readJson(c);
      if (!isRecord(body)) return json(c, { error: 'Invalid JSON body' }, 400);
      const eventType =
        typeof body.eventType === 'string' ? body.eventType : '';
      const stateKey = typeof body.stateKey === 'string' ? body.stateKey : '';
      const content = isRecord(body.content) ? body.content : undefined;
      if (!eventType || !content) {
        return json(c, { error: 'Missing eventType or content' }, 400);
      }
      if (!eventType.startsWith('com.agentteams.')) {
        return json(
          c,
          { error: 'eventType must be namespaced under com.agentteams.*' },
          400,
        );
      }
      matrix.requireJoined(roomId, token.user_id);
      const event = matrix.appendEvent(roomId, {
        sender: token.user_id,
        type: eventType,
        state_key: stateKey,
        content,
      });
      return json(c, { event_id: event.event_id });
    },
    { name: 'matrix.state-event' },
  );

  // ───────────────────────── 搜索 / 媒体 ─────────────────────────

  api.get(
    '/api/matrix/search',
    (c) => {
      const token = upstream(c, 400);
      if (token instanceof Response) return token;
      const term = (query(c, 'search_term') ?? '').slice(0, 256);
      if (!term.trim()) {
        return json(
          c,
          { errcode: 'M_MISSING_PARAM', error: 'search_term is required' },
          400,
        );
      }
      const mode = ctx.state.matrix.config.searchMode;
      if (mode === 'not-found') {
        return json(
          c,
          { errcode: 'M_UNRECOGNIZED', error: 'Unrecognized request' },
          404,
        );
      }
      if (mode === 'disabled') {
        return json(
          c,
          { errcode: 'M_SEARCH_DISABLED', error: 'Search is disabled' },
          400,
        );
      }
      if (mode === 'error') {
        return json(
          c,
          { errcode: 'M_UNKNOWN', error: 'Internal server error' },
          500,
        );
      }
      const rawLimit = Number(query(c, 'limit') ?? '50');
      const limit = Math.max(
        1,
        Math.min(100, Math.floor(Number.isFinite(rawLimit) ? rawLimit : 50)),
      );
      const scope = query(c, 'room_id');
      const needle = term.trim().toLowerCase();
      const hits: { event: StoredEvent; roomId: string }[] = [];
      for (const roomId of matrix.joinedRooms(token.user_id)) {
        if (scope !== undefined && scope !== roomId) continue;
        for (const event of ctx.state.matrix.rooms[roomId]?.timeline ?? []) {
          if (event.type !== 'm.room.message') continue;
          // 编辑修订不是独立气泡，命中了客户端也无法定位。
          if (relationOf(event.content)?.rel_type === 'm.replace') continue;
          const text = event.content.body;
          if (typeof text === 'string' && text.toLowerCase().includes(needle)) {
            hits.push({ event, roomId });
          }
        }
      }
      // order_by: recent
      hits.sort(
        (a, b) =>
          b.event.origin_server_ts - a.event.origin_server_ts ||
          b.event.seq - a.event.seq,
      );
      const start = tokenIndex(query(c, 'next_batch'), 'p', 0, hits.length);
      const end = Math.min(hits.length, start + limit);
      // 形状以源 `parseRoomSearchResponse` 为准（顶层 results.room_events），不是 Matrix 规范的 search_categories。
      return json(c, {
        results: {
          room_events: {
            results: hits.slice(start, end).map((hit) => ({
              rank: 1,
              event: toWireEvent(hit.event, hit.roomId),
            })),
            hits: hits.length,
            ...(end < hits.length ? { next_batch: `p${end}` } : {}),
          },
        },
      });
    },
    { name: 'matrix.search' },
  );

  api.get(
    '/api/matrix/media/:rest{.+}',
    (c) => {
      const homeserver = query(c, 'homeserver');
      if (homeserver === undefined) {
        return json(c, { error: MISSING_HOMESERVER }, 400);
      }
      if (!isHttpUrl(homeserver)) {
        return json(c, { error: 'Invalid homeserver URL' }, 400);
      }
      const segments = param(c, 'rest').replace(/\/+$/, '').split('/');
      if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {
        return json(c, { error: 'Invalid media path' }, 400);
      }
      if (isDown(homeserver)) {
        return json(c, { error: 'Matrix media request failed' }, 502);
      }
      // <版本>/download|thumbnail/<serverName>/<mediaId>[/<文件名>]；不需要 token（<img> 发不了头）。
      const [, kind, serverName, mediaId] = segments;
      const entry =
        (kind === 'download' || kind === 'thumbnail') && serverName && mediaId
          ? ctx.state.matrix.media[`mxc://${serverName}/${mediaId}`]
          : undefined;
      if (!entry) {
        return json(c, { errcode: 'M_NOT_FOUND', error: 'Not found' }, 404);
      }
      const bytes = Buffer.from(entry.base64, 'base64');
      const disposition =
        query(c, 'download') === 'true' ? 'attachment' : 'inline';
      return binary(c, bytes, {
        'content-type': entry.content_type,
        'content-length': String(bytes.byteLength),
        'content-disposition': `${disposition}; filename*=UTF-8''${encodeURIComponent(entry.filename)}`,
        'cache-control': 'public, max-age=31536000, immutable',
      });
    },
    { name: 'matrix.media' },
  );
}
