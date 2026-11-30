import type { MockContext } from '../context';
import type { StreamSpec } from '../matrix/bot';
import type { EventDraft } from '../matrix/engine';
import type { SelfUpdateMode } from '../state/slices/dashboard';
import type { Ctx, Handler, JsonObject, MockApp } from '../types';

import { HttpError } from '../http/errors';
import { FAULT_PRESETS, parseFaultSpec } from '../http/faults';
import { json, param, query, readJson } from '../http/respond';
import { toWireEvent } from '../matrix/engine';
import { isSliceName, SLICE_NAMES } from '../state/index';
import { EMBEDDED_DEFAULTS } from '../state/slices/system';
import { objectTable } from '../state/slices/worker-runtime/store';
import { isRecord } from '../types';

const SELF_UPDATE_MODES: readonly SelfUpdateMode[] = [
  'busy',
  'github-down',
  'no-asset',
  'stuck',
  'success',
  'uptodate',
];

const ENDPOINTS = [
  'GET    /__mock                              本列表',
  'POST   /__mock/reset                        { seed?, dropSessions?, confirmationSuffix?, keepSeq? }',
  'GET    /__mock/state                        Matrix 概览 + 故障 + 配置',
  'GET    /__mock/state/:slice                 整个 slice（auth/system/matrix/dashboard/higress/resources/workerConfig/workerRuntime/people/catalog/models/assets/projects/governance）',
  'PATCH  /__mock/state/:slice                 深合并（对象递归合并，数组与标量整体替换）',
  'GET    /__mock/requests?route=&user=&after= 请求日志',
  'DELETE /__mock/requests',
  'POST   /__mock/fault  (= /__mock/faults)    新增故障规则；{ clear: true } 清空',
  'GET    /__mock/faults',
  'DELETE /__mock/faults  |  /__mock/faults/:id',
  'GET    /__mock/unimplemented                命中 501 兜底的 /api/* 请求',
  'DELETE /__mock/unimplemented',
  'GET    /__mock/routes                       已注册的业务路由表',
  'GET|POST /__mock/clock                      { mode?, now?, advance_ms? }',
  'GET|POST /__mock/config                     Matrix 行为开关 + selfUpdate',
  'GET|POST /__mock/deployment                 部署形态（embedded/k8s、stateful/stateless …）',
  'POST   /__mock/setup                        setup 状态机 / 后端未配置场景',
  'POST   /__mock/auth                         { loginFault?, identityLookupDown? }',
  'POST   /__mock/sessions/expire              { username? }',
  'POST   /__mock/tokens/revoke                { user_id?, access_token? }',
  'POST   /__mock/matrix/inject                { room_id, ...event } | { room_id, events: [...] }',
  'POST   /__mock/rooms                        { room_id, name?, creator, members, invites? }',
  'GET    /__mock/rooms/:roomId/events?from_seq=',
  'POST   /__mock/rooms/:roomId/events         单个事件或 { events: [...] }',
  'POST   /__mock/rooms/:roomId/invite         { user_id, inviter }',
  'POST   /__mock/rooms/:roomId/kick           { user_id, by? }',
  'POST   /__mock/rooms/:roomId/typing         { user_id, typing, timeout_ms? }',
  'POST   /__mock/rooms/:roomId/receipt        { user_id, event_id }',
  'POST   /__mock/rooms/:roomId/unread         { user_id, notification_count, highlight_count }',
  'POST   /__mock/rooms/:roomId/stream         脚本化流式回答',
  'POST   /__mock/streams/:id/finish | abort',
];

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

function bool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

/** 深合并：对象递归合并，数组与标量整体替换。 */
function deepMerge(target: JsonObject, patch: JsonObject): void {
  for (const [key, value] of Object.entries(patch)) {
    const current = target[key];
    if (isRecord(value) && isRecord(current)) deepMerge(current, value);
    else target[key] = value;
  }
}

/**
 * `/__mock/*` 控制面（盘点 05 §9 + 任务书的别名）。
 * 不带 base path、不鉴权、不进请求日志、不受故障注入影响；带不带尾斜杠都可以。
 * 成功 `200 { ok: true, … }`；参数错误 `400 { ok: false, error }`；目标不存在 `404 { ok: false, error }`。
 */
export function register(app: MockApp, ctx: MockContext): void {
  const { bot, clock, faults, matrix, state } = ctx;

  const ok = (c: Ctx, extra: JsonObject = {}): Response =>
    json(c, { ok: true, ...extra });
  const bad = (c: Ctx, error: string, status = 400): Response =>
    json(c, { ok: false, error }, status);

  const on = (
    method: 'DELETE' | 'GET' | 'PATCH' | 'POST',
    paths: string | string[],
    handler: Handler,
  ) => {
    const wrapped = async (c: Ctx): Promise<Response> => {
      try {
        return await handler(c);
      } catch (error) {
        if (error instanceof HttpError)
          return json(c, error.body, error.status);
        const detail = error instanceof Error ? error.message : String(error);
        return json(c, { ok: false, error: detail }, 500);
      }
    };
    for (const path of Array.isArray(paths) ? paths : [paths]) {
      app.on(method, path, wrapped);
    }
  };

  const body = async (c: Ctx): Promise<JsonObject> => {
    const raw = await readJson(c);
    return isRecord(raw) ? raw : {};
  };

  on('GET', '/__mock', (c) => ok(c, { endpoints: ENDPOINTS }));

  // ---------------------------------------------------------------- reset

  on('POST', '/__mock/reset', async (c) => {
    const raw = await body(c);
    if (
      raw.seed !== undefined &&
      raw.seed !== 'default' &&
      raw.seed !== 'empty'
    ) {
      return bad(c, 'seed must be "default" or "empty"');
    }
    const dropSessions = bool(raw.dropSessions);
    const confirmationSuffix = str(raw.confirmationSuffix);
    const keepSeq = bool(raw.keepSeq);
    ctx.reset({
      ...(raw.seed === undefined ? {} : { seed: raw.seed }),
      ...(dropSessions === undefined ? {} : { dropSessions }),
      ...(confirmationSuffix === undefined ? {} : { confirmationSuffix }),
      ...(keepSeq === undefined ? {} : { keepSeq }),
    });
    return ok(c, {
      boot_ms: state.matrix.bootMs,
      seq: state.matrix.seq,
      resetSeq: state.matrix.resetSeq,
    });
  });

  // ---------------------------------------------------------------- state

  const configView = (): JsonObject => ({
    ...state.matrix.config,
    selfUpdate: state.dashboard.selfUpdate,
  });

  const overview = (): JsonObject => {
    const m = state.matrix;
    const now = Date.now();
    return {
      boot_ms: m.bootMs,
      seq: m.seq,
      resetSeq: m.resetSeq,
      clock: clock.snapshot(),
      slices: SLICE_NAMES,
      deployment: state.system.deployment,
      config: configView(),
      faults: faults.list(),
      users: Object.values(m.users).map((user) => ({
        user_id: user.user_id,
        kind: user.kind,
        tokens: Object.entries(m.tokens)
          .filter(([, t]) => t.user_id === user.user_id && !t.revoked)
          .map(([token]) => token),
      })),
      rooms: m.roomOrder.flatMap((roomId) => {
        const room = m.rooms[roomId];
        if (!room) return [];
        const members = Object.entries(room.members);
        return [
          {
            room_id: room.room_id,
            name: room.name,
            joined: members
              .filter(([, v]) => v.membership === 'join')
              .map(([id]) => id),
            invited: members
              .filter(([, v]) => v.membership === 'invite')
              .map(([id]) => id),
            event_count: room.timeline.length,
            last_event_id: room.timeline.at(-1)?.event_id ?? null,
            typing: room.typing,
            unread: Object.fromEntries(
              Object.entries(room.unread).map(([id, u]) => [id, [u.n, u.h]]),
            ),
            fully_read: room.fullyRead,
            receipts: Object.fromEntries(
              Object.entries(room.receipts).map(([id, r]) => [id, r.event_id]),
            ),
          },
        ];
      }),
      media: Object.values(m.media).map((entry) => ({
        mxc: entry.mxc,
        filename: entry.filename,
        content_type: entry.content_type,
        size: entry.size,
      })),
      pendingSyncs: [...matrix.pendingSyncs].map((p) => ({
        user_id: p.user_id,
        since: p.since,
        waited_ms: now - p.startedAt,
      })),
      streams: bot.listStreams(),
      sessions: Object.values(state.auth.sessions).map((s) => ({
        id: s.id,
        username: s.username,
        level: s.level ?? null,
        mode: s.mode,
      })),
    };
  };

  on('GET', '/__mock/state', (c) => ok(c, overview()));

  on('GET', '/__mock/state/:slice', (c) => {
    const name = param(c, 'slice');
    if (!isSliceName(name)) {
      return bad(c, `unknown slice: ${name} (${SLICE_NAMES.join(', ')})`, 404);
    }
    return ok(c, { slice: name, state: state[name] });
  });

  on('PATCH', '/__mock/state/:slice', async (c) => {
    const name = param(c, 'slice');
    if (!isSliceName(name)) {
      return bad(c, `unknown slice: ${name} (${SLICE_NAMES.join(', ')})`, 404);
    }
    const raw = await readJson(c);
    if (!isRecord(raw)) return bad(c, 'body must be a JSON object');
    deepMerge(state[name] as unknown as JsonObject, raw);
    // `workerRuntime.objects` 是「待入桶」的收件箱：写进来的对象当场并入主桶，
    // 桶浏览器与 Worker / Team 文件路由立即看到同一份。
    if (name === 'workerRuntime') objectTable(state);
    matrix.wake();
    return ok(c, { slice: name, state: state[name] });
  });

  // ------------------------------------------------------------- requests

  on('GET', '/__mock/requests', (c) => {
    const after = Number(query(c, 'after'));
    const route = query(c, 'route');
    const user = query(c, 'user');
    const requests = ctx.requests.list({
      ...(Number.isFinite(after) ? { after } : {}),
      ...(route === undefined ? {} : { route }),
      ...(user === undefined ? {} : { user }),
    });
    return ok(c, { count: requests.length, requests });
  });

  on('DELETE', '/__mock/requests', (c) => {
    ctx.requests.clear();
    return ok(c);
  });

  on('GET', '/__mock/unimplemented', (c) => {
    const unimplemented = ctx.unimplemented.list();
    return ok(c, { count: unimplemented.length, unimplemented });
  });

  on('DELETE', '/__mock/unimplemented', (c) => {
    ctx.unimplemented.clear();
    return ok(c);
  });

  on('GET', '/__mock/routes', (c) => {
    const routes = ctx.api.routes();
    return ok(c, { count: routes.length, routes });
  });

  // --------------------------------------------------------------- faults

  on('POST', ['/__mock/fault', '/__mock/faults'], async (c) => {
    const raw = await readJson(c);
    if (isRecord(raw) && raw.clear === true) {
      faults.clear();
      return ok(c, { faults: [] });
    }
    const spec = parseFaultSpec(raw);
    if (typeof spec === 'string') return bad(c, spec);
    const rule = faults.add(spec);
    return ok(c, { id: rule.id, rule });
  });

  on('GET', ['/__mock/fault', '/__mock/faults'], (c) =>
    ok(c, { faults: faults.list(), presets: FAULT_PRESETS }),
  );

  on('DELETE', ['/__mock/fault', '/__mock/faults'], (c) => {
    faults.clear();
    return ok(c, { faults: [] });
  });

  on('DELETE', ['/__mock/fault/:id', '/__mock/faults/:id'], (c) => {
    const id = param(c, 'id');
    return faults.remove(id) ? ok(c) : bad(c, `unknown fault: ${id}`, 404);
  });

  // ---------------------------------------------------------------- clock

  on('GET', '/__mock/clock', (c) => ok(c, { clock: clock.snapshot() }));

  on('POST', '/__mock/clock', async (c) => {
    const raw = await body(c);
    if (raw.mode !== undefined && raw.mode !== 'fixed' && raw.mode !== 'real') {
      return bad(c, 'mode must be "fixed" or "real"');
    }
    const now = num(raw.now);
    const advance = num(raw.advance_ms);
    clock.apply({
      ...(raw.mode === undefined ? {} : { mode: raw.mode }),
      ...(now === undefined ? {} : { now }),
      ...(advance === undefined ? {} : { advance_ms: advance }),
    });
    return ok(c, { clock: clock.snapshot() });
  });

  // --------------------------------------------------------------- config

  on('GET', '/__mock/config', (c) => ok(c, { config: configView() }));

  on('POST', '/__mock/config', async (c) => {
    const raw = await body(c);
    const config = state.matrix.config;

    const rejectSyncFilter = bool(raw.rejectSyncFilter);
    if (rejectSyncFilter !== undefined)
      config.rejectSyncFilter = rejectSyncFilter;

    if (raw.searchMode !== undefined) {
      if (
        raw.searchMode !== 'ok' &&
        raw.searchMode !== 'disabled' &&
        raw.searchMode !== 'error' &&
        raw.searchMode !== 'not-found'
      ) {
        return bad(c, 'searchMode must be ok | disabled | error | not-found');
      }
      config.searchMode = raw.searchMode;
    }
    const limit = num(raw.syncTimelineLimit);
    if (limit !== undefined) config.syncTimelineLimit = Math.max(0, limit);
    const hold = num(raw.syncHoldMaxMs);
    if (hold !== undefined) config.syncHoldMaxMs = Math.max(0, hold);
    if (raw.uploadMaxBytes === null) config.uploadMaxBytes = null;
    const uploadMax = num(raw.uploadMaxBytes);
    if (uploadMax !== undefined) config.uploadMaxBytes = uploadMax;

    if (isRecord(raw.autoReply)) {
      const patch = raw.autoReply;
      const enabled = bool(patch.enabled);
      if (enabled !== undefined) config.autoReply.enabled = enabled;
      const delay = num(patch.delay_ms);
      if (delay !== undefined) config.autoReply.delay_ms = Math.max(0, delay);
      const interval = num(patch.interval_ms);
      if (interval !== undefined) {
        config.autoReply.interval_ms = Math.max(0, interval);
      }
      if (patch.rooms === null) delete config.autoReply.rooms;
      else if (Array.isArray(patch.rooms)) {
        config.autoReply.rooms = patch.rooms.filter(
          (id): id is string => typeof id === 'string',
        );
      }
    } else if (typeof raw.autoReply === 'boolean') {
      config.autoReply.enabled = raw.autoReply;
    }

    if (isRecord(raw.selfUpdate)) {
      const patch = raw.selfUpdate;
      const mode = SELF_UPDATE_MODES.find((m) => m === patch.mode);
      if (mode === undefined) {
        return bad(
          c,
          `selfUpdate.mode must be ${SELF_UPDATE_MODES.join(' | ')}`,
        );
      }
      const version = str(patch.version);
      const buildId = str(patch.buildId);
      const applyAfter = num(patch.apply_after_ms);
      state.dashboard.selfUpdate = {
        mode,
        ...(version === undefined ? {} : { version }),
        ...(buildId === undefined ? {} : { buildId }),
        ...(applyAfter === undefined ? {} : { apply_after_ms: applyAfter }),
      };
    }
    return ok(c, { config: configView() });
  });

  // ------------------------------------------- deployment / setup / auth

  const deploymentView = (): JsonObject => ({
    deployment: state.system.deployment,
    controller: state.system.controller,
  });

  on('GET', '/__mock/deployment', (c) => ok(c, deploymentView()));

  on('POST', '/__mock/deployment', async (c) => {
    const raw = await body(c);
    const deployment = state.system.deployment;
    if (raw.mode !== undefined) {
      if (raw.mode !== 'embedded' && raw.mode !== 'k8s') {
        return bad(c, 'mode must be "embedded" or "k8s"');
      }
      deployment.mode = raw.mode;
    }
    if (raw.authMode !== undefined) {
      if (raw.authMode !== 'stateful' && raw.authMode !== 'stateless') {
        return bad(c, 'authMode must be "stateful" or "stateless"');
      }
      deployment.authMode = raw.authMode;
    }
    if (raw.higressAdapterMode !== undefined) {
      if (
        raw.higressAdapterMode !== 'embedded' &&
        raw.higressAdapterMode !== 'external'
      ) {
        return bad(c, 'higressAdapterMode must be "embedded" or "external"');
      }
      deployment.higressAdapterMode = raw.higressAdapterMode;
    }
    if (raw.source !== undefined) {
      if (raw.source !== 'env' && raw.source !== 'filesystem') {
        return bad(c, 'source must be "env" or "filesystem"');
      }
      deployment.source = raw.source;
    }
    const authDisabled = bool(raw.authDisabled);
    if (authDisabled !== undefined) deployment.authDisabled = authDisabled;
    const sharedMode = bool(raw.sharedMode);
    if (sharedMode !== undefined) deployment.sharedMode = sharedMode;
    const publicReplayRead = bool(raw.publicReplayRead);
    if (publicReplayRead !== undefined) {
      deployment.publicReplayRead = publicReplayRead;
    }
    const healthy = bool(raw.controllerHealthy);
    if (healthy !== undefined) state.system.controller.healthy = healthy;
    return ok(c, deploymentView());
  });

  on('POST', '/__mock/setup', async (c) => {
    const raw = await body(c);
    const system = state.system;
    const setupRequired = bool(raw.setupRequired);
    if (setupRequired !== undefined) system.setup.setupRequired = setupRequired;
    if (raw.statusMode !== undefined) {
      if (
        raw.statusMode !== 'ok' &&
        raw.statusMode !== 'degraded' &&
        raw.statusMode !== 'error'
      ) {
        return bad(c, 'statusMode must be ok | degraded | error');
      }
      system.setup.statusMode = raw.statusMode;
    }
    if (raw.submitMode !== undefined) {
      if (raw.submitMode !== 'ok' && raw.submitMode !== 'error') {
        return bad(c, 'submitMode must be ok | error');
      }
      system.setup.submitMode = raw.submitMode;
    }
    // false = 盘点 01 的 E10「后端未配置」：没有保存的配置，也没有环境缺省。
    const configured = bool(raw.backendsConfigured);
    if (configured !== undefined) {
      system.backends.config = null;
      system.backends.working = {};
      system.backends.envDefaults = configured ? { ...EMBEDDED_DEFAULTS } : {};
    }
    const enforced = bool(raw.setupTokenEnforced);
    if (enforced !== undefined) system.backends.setupTokenEnforced = enforced;
    return ok(c, { setup: system.setup, backends: system.backends });
  });

  on('POST', '/__mock/auth', async (c) => {
    const raw = await body(c);
    const auth = state.auth;
    if (raw.loginFault !== undefined) {
      if (raw.loginFault === null) auth.loginFault = null;
      else if (
        raw.loginFault === 'console-unavailable' ||
        raw.loginFault === 'controller-unreachable' ||
        raw.loginFault === 'controller-unverified' ||
        raw.loginFault === 'internal' ||
        raw.loginFault === 'matrix-unavailable' ||
        raw.loginFault === 'session-store'
      ) {
        auth.loginFault = raw.loginFault;
      } else {
        return bad(
          c,
          'loginFault must be null | console-unavailable | controller-unreachable | controller-unverified | internal | matrix-unavailable | session-store',
        );
      }
    }
    const down = bool(raw.identityLookupDown);
    if (down !== undefined) auth.identityLookupDown = down;
    return ok(c, {
      loginFault: auth.loginFault,
      identityLookupDown: auth.identityLookupDown,
    });
  });

  on('POST', '/__mock/sessions/expire', async (c) => {
    const raw = await body(c);
    const username = str(raw.username);
    let expired = 0;
    for (const [id, session] of Object.entries(state.auth.sessions)) {
      if (username !== undefined && session.username !== username) continue;
      Reflect.deleteProperty(state.auth.sessions, id);
      expired += 1;
    }
    return ok(c, { expired });
  });

  on('POST', '/__mock/tokens/revoke', async (c) => {
    const raw = await body(c);
    const userId = str(raw.user_id);
    const accessToken = str(raw.access_token);
    if (userId === undefined && accessToken === undefined) {
      return bad(c, 'user_id or access_token is required');
    }
    const revoked = matrix.revokeTokens({
      ...(userId === undefined ? {} : { user_id: userId }),
      ...(accessToken === undefined ? {} : { access_token: accessToken }),
    });
    return ok(c, { revoked });
  });

  // ------------------------------------------------------- Matrix 注入

  const parseDraft = (raw: unknown): EventDraft | string => {
    if (!isRecord(raw)) return 'event must be a JSON object';
    const sender = str(raw.sender);
    if (sender === undefined) return 'event.sender is required';
    const type = str(raw.type);
    const redacts = str(raw.redacts);
    if (raw.content !== undefined && !isRecord(raw.content)) {
      return 'event.content must be a JSON object';
    }
    if (raw.content === undefined && redacts === undefined) {
      return 'event.content is required';
    }
    const stateKey =
      typeof raw.state_key === 'string' ? raw.state_key : undefined;
    const eventId = str(raw.event_id);
    let ts = num(raw.ts);
    const ago = num(raw.ago_s);
    if (ts === undefined && ago !== undefined) ts = clock.now() - ago * 1000;
    // 没给 type 但给了 redacts：按撤回事件处理。
    const effectiveType =
      type ?? (redacts === undefined ? undefined : 'm.room.redaction');
    return {
      sender,
      content: isRecord(raw.content) ? raw.content : {},
      ...(effectiveType === undefined ? {} : { type: effectiveType }),
      ...(stateKey === undefined ? {} : { state_key: stateKey }),
      ...(redacts === undefined ? {} : { redacts }),
      ...(eventId === undefined ? {} : { event_id: eventId }),
      ...(ts === undefined ? {} : { ts }),
    };
  };

  /** 注入一批事件：先整体校验，再逐条写入（与 `/send` 走同一条 appendEvent 路径）。 */
  const inject = (c: Ctx, roomId: string, raw: JsonObject): Response => {
    matrix.requireRoom(roomId);
    const items: unknown[] = Array.isArray(raw.events) ? raw.events : [raw];
    if (items.length === 0) return bad(c, 'events must not be empty');
    const drafts: EventDraft[] = [];
    for (const item of items) {
      const draft = parseDraft(item);
      if (typeof draft === 'string') return bad(c, draft);
      drafts.push(draft);
    }
    const eventIds = drafts.map(
      (draft) => matrix.appendEvent(roomId, draft).event_id,
    );
    return ok(c, { event_ids: eventIds, seq: state.matrix.seq });
  };

  on('POST', '/__mock/matrix/inject', async (c) => {
    const raw = await body(c);
    const roomId = str(raw.room_id);
    if (roomId === undefined) return bad(c, 'room_id is required');
    const { room_id: _roomId, ...rest } = raw;
    return inject(c, roomId, rest);
  });

  on('POST', '/__mock/rooms/:roomId/events', async (c) =>
    inject(c, param(c, 'roomId'), await body(c)),
  );

  on('GET', '/__mock/rooms/:roomId/events', (c) => {
    const roomId = param(c, 'roomId');
    const room = matrix.requireRoom(roomId);
    const fromSeq = Number(query(c, 'from_seq') ?? '0');
    const events = room.timeline
      .filter((e) => !Number.isFinite(fromSeq) || e.seq >= fromSeq)
      .map((e) => ({ ...toWireEvent(e, roomId), seq: e.seq }));
    return ok(c, { count: events.length, events });
  });

  on('POST', '/__mock/rooms', async (c) => {
    const raw = await body(c);
    const roomId = str(raw.room_id);
    const creator = str(raw.creator);
    if (roomId === undefined || creator === undefined) {
      return bad(c, 'room_id and creator are required');
    }
    const members = Array.isArray(raw.members)
      ? raw.members.filter((id): id is string => typeof id === 'string')
      : [creator];
    const invites: { inviter: string; user_id: string }[] = [];
    for (const item of Array.isArray(raw.invites) ? raw.invites : []) {
      if (typeof item === 'string') {
        invites.push({ user_id: item, inviter: creator });
      } else if (isRecord(item) && typeof item.user_id === 'string') {
        invites.push({
          user_id: item.user_id,
          inviter: str(item.inviter) ?? creator,
        });
      }
    }
    const name = str(raw.name);
    const room = matrix.createRoom({
      room_id: roomId,
      creator,
      members,
      invites,
      ...(name === undefined ? {} : { name }),
    });
    return ok(c, { room_id: room.room_id, seq: state.matrix.seq });
  });

  on('POST', '/__mock/rooms/:roomId/invite', async (c) => {
    const roomId = param(c, 'roomId');
    const room = matrix.requireRoom(roomId);
    const raw = await body(c);
    const userId = str(raw.user_id);
    if (userId === undefined) return bad(c, 'user_id is required');
    const event = matrix.setMembership(
      roomId,
      userId,
      'invite',
      str(raw.inviter) ?? room.creator,
    );
    return ok(c, { event_id: event.event_id, seq: state.matrix.seq });
  });

  on('POST', '/__mock/rooms/:roomId/kick', async (c) => {
    const roomId = param(c, 'roomId');
    const room = matrix.requireRoom(roomId);
    const raw = await body(c);
    const userId = str(raw.user_id);
    if (userId === undefined) return bad(c, 'user_id is required');
    const event = matrix.setMembership(
      roomId,
      userId,
      'leave',
      str(raw.by) ?? room.creator,
    );
    return ok(c, { event_id: event.event_id, seq: state.matrix.seq });
  });

  on('POST', '/__mock/rooms/:roomId/typing', async (c) => {
    const roomId = param(c, 'roomId');
    matrix.requireRoom(roomId);
    const raw = await body(c);
    const userId = str(raw.user_id);
    if (userId === undefined) return bad(c, 'user_id is required');
    matrix.setTyping(
      roomId,
      userId,
      raw.typing !== false,
      num(raw.timeout_ms) ?? 30_000,
    );
    return ok(c, { seq: state.matrix.seq });
  });

  on('POST', '/__mock/rooms/:roomId/receipt', async (c) => {
    const roomId = param(c, 'roomId');
    matrix.requireRoom(roomId);
    const raw = await body(c);
    const userId = str(raw.user_id);
    const eventId = str(raw.event_id);
    if (userId === undefined || eventId === undefined) {
      return bad(c, 'user_id and event_id are required');
    }
    matrix.setReceipt(roomId, userId, eventId);
    return ok(c, { seq: state.matrix.seq });
  });

  on('POST', '/__mock/rooms/:roomId/unread', async (c) => {
    const roomId = param(c, 'roomId');
    matrix.requireRoom(roomId);
    const raw = await body(c);
    const userId = str(raw.user_id);
    if (userId === undefined) return bad(c, 'user_id is required');
    matrix.setUnread(
      roomId,
      userId,
      Math.max(0, num(raw.notification_count) ?? 0),
      Math.max(0, num(raw.highlight_count) ?? 0),
    );
    return ok(c, { seq: state.matrix.seq });
  });

  on('POST', '/__mock/rooms/:roomId/stream', async (c) => {
    const roomId = param(c, 'roomId');
    matrix.requireRoom(roomId);
    const raw = await body(c);
    const sender = str(raw.sender);
    if (sender === undefined) return bad(c, 'sender is required');
    if (
      !Array.isArray(raw.chunks) ||
      raw.chunks.some((chunk) => typeof chunk !== 'string')
    ) {
      return bad(c, 'chunks must be an array of strings');
    }
    const placeholder = str(raw.placeholder);
    const placeholderMsgtype = str(raw.placeholder_msgtype);
    const interval = num(raw.interval_ms);
    const typing = bool(raw.typing);
    const finalize = bool(raw.finalize);
    const flag = str(raw.streaming_flag);
    const threadRoot = str(raw.thread_root);
    const runId = str(raw.run_id);
    const spec: StreamSpec = {
      sender,
      chunks: raw.chunks as string[],
      ...(placeholder === undefined ? {} : { placeholder }),
      ...(placeholderMsgtype === undefined
        ? {}
        : { placeholder_msgtype: placeholderMsgtype }),
      ...(interval === undefined ? {} : { interval_ms: interval }),
      ...(typing === undefined ? {} : { typing }),
      ...(finalize === undefined ? {} : { finalize }),
      ...(flag === undefined ? {} : { streaming_flag: flag }),
      ...(threadRoot === undefined ? {} : { thread_root: threadRoot }),
      ...(runId === undefined ? {} : { run_id: runId }),
    };
    const started = bot.startStream(roomId, spec);
    return ok(c, { ...started });
  });

  on('POST', '/__mock/streams/:id/finish', async (c) => {
    const raw = await body(c);
    const eventId = bot.finishStream(param(c, 'id'), str(raw.body));
    return ok(c, { event_id: eventId });
  });

  on('POST', '/__mock/streams/:id/abort', (c) => {
    const eventId = bot.abortStream(param(c, 'id'));
    return ok(c, { event_id: eventId });
  });

  // 写错的控制路径给出明确提示，而不是 hono 缺省的纯文本 404。
  app.all('/__mock/*', (c) =>
    json(
      c,
      {
        ok: false,
        error: `unknown control endpoint: ${c.req.method} ${c.req.path}`,
        endpoints: ENDPOINTS,
      },
      404,
    ),
  );
}
