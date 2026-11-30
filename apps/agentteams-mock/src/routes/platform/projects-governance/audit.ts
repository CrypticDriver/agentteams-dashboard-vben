import type { MockContext } from '../../../context';
import type {
  AuditEntityType,
  AuditQuery,
  AuditSeverity,
  ControllerAuditEvent,
} from '../../../state/slices/governance';
import type { Ctx, Identity, JsonObject } from '../../../types';

import { json, query, readJson } from '../../../http/respond';
import { listTeams } from '../../../state/resource-lookup';
import {
  actorOf,
  appendAudit,
  listAudit,
} from '../../../state/slices/governance';
import { isRecord } from '../../../types';
import { governanceOf } from './shared';

const HITL_ACTIONS = ['request', 'answer', 'expire'];
const ENTITY_TYPES = new Set<string>([
  'human',
  'manager',
  'system',
  'team',
  'worker',
]);
const SEVERITIES = new Set<string>(['error', 'info', 'warning']);
/** Controller 的审计接口单页最多 200 条。 */
const CONTROLLER_LIMIT_CAP = 200;

const NOTE_NO_TEAM = '无法解析你可访问的团队，显示本实例本地日志';
const NOTE_UNSUPPORTED = 'Controller 版本暂不支持审计查询，显示本实例本地日志';
const NOTE_UNREACHABLE = 'Controller 不可达，显示本实例本地日志';
const NOTE_UNPARSEABLE = 'Controller 审计响应无法解析，显示本实例本地日志';

function isEntityType(value: unknown): value is AuditEntityType {
  return typeof value === 'string' && ENTITY_TYPES.has(value);
}

function isSeverity(value: unknown): value is AuditSeverity {
  return typeof value === 'string' && SEVERITIES.has(value);
}

function badRequest(c: Ctx, error: string): Response {
  return json(c, { success: false, error }, 400);
}

// ------------------------------------------------------------- #60 HITL 审计

/** `details` 的键顺序与源一致（前端回放定位按 `room_id` / `confirmation_id` 解析）。 */
function hitlDetails(body: JsonObject, confirmationId: string): string {
  const details: JsonObject = { confirmation_id: confirmationId };
  for (const key of ['room_id', 'tool_name', 'question', 'answer']) {
    const value = body[key];
    if (typeof value === 'string') details[key] = value;
  }
  if (typeof body.elapsed_ms === 'number') {
    details.elapsed_ms = body.elapsed_ms;
  }
  return JSON.stringify(details);
}

async function postHitlAudit(ctx: MockContext, c: Ctx): Promise<Response> {
  const identity = ctx.identity(c);
  const raw = await readJson(c);
  if (raw === undefined) return json(c, { error: 'Invalid JSON body' }, 400);
  const body = isRecord(raw) ? raw : {};
  const action = typeof body.action === 'string' ? body.action : '';
  const confirmationId =
    typeof body.confirmation_id === 'string' ? body.confirmation_id : '';
  if (!HITL_ACTIONS.includes(action) || !confirmationId) {
    return json(
      c,
      {
        error: `action must be one of ${HITL_ACTIONS.join('/')} and confirmation_id is required`,
      },
      400,
    );
  }
  // 归因优先级：会话 / 可信身份 → body.actor 兜底 → 'unknown'。
  let actor: { actor?: string; actor_level?: number } = actorOf(identity);
  if (!identity) {
    actor = {
      actor:
        typeof body.actor === 'string' && body.actor.length > 0
          ? body.actor
          : 'unknown',
    };
  }
  appendAudit(ctx.state, ctx.clock.now(), {
    ...actor,
    entity_type: 'system',
    entity_name: confirmationId,
    action: `hitl.${action}`,
    details: hitlDetails(body, confirmationId),
    severity: action === 'expire' ? 'warning' : 'info',
  });
  return json(c, { ok: true });
}

// ------------------------------------------------------------- #61 审计查询

interface AuditFilters {
  entityType: AuditEntityType | undefined;
  from: number | undefined;
  limit: number;
  to: number | undefined;
}

function parseFilters(c: Ctx): AuditFilters | Response {
  const filters: AuditFilters = {
    entityType: undefined,
    from: undefined,
    limit: 200,
    to: undefined,
  };
  const from = query(c, 'from');
  if (from !== undefined) {
    const ts = Number(from);
    if (!Number.isFinite(ts)) return badRequest(c, 'from 不是合法时间戳');
    filters.from = ts;
  }
  const to = query(c, 'to');
  if (to !== undefined) {
    const ts = Number(to);
    if (!Number.isFinite(ts)) return badRequest(c, 'to 不是合法时间戳');
    filters.to = ts;
  }
  const entityType = query(c, 'entityType');
  if (entityType !== undefined) {
    if (!isEntityType(entityType)) return badRequest(c, 'entityType 非法');
    filters.entityType = entityType;
  }
  const limit = query(c, 'limit');
  if (limit !== undefined) {
    const parsed = Number(limit);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return badRequest(c, 'limit 必须为正整数');
    }
    filters.limit = Math.floor(parsed);
  }
  return filters;
}

/**
 * 回落到本实例的本地日志。非管理员只能看到自己的记录（服务端强制）；
 * 本地查询不带 `limit`，所以最多 100 条（与源一致）。
 */
function localAudit(
  ctx: MockContext,
  c: Ctx,
  identity: Identity,
  filters: AuditFilters,
  note?: string,
): Response {
  const isAdmin = (identity.level ?? 0) >= 3;
  const localQuery: AuditQuery = {};
  if (filters.from !== undefined) localQuery.from = filters.from;
  if (filters.to !== undefined) localQuery.to = filters.to;
  if (filters.entityType) localQuery.entityType = filters.entityType;
  if (!isAdmin) localQuery.actor = identity.username;
  return json(c, {
    success: true,
    source: 'local',
    scope: isAdmin ? 'all' : 'self',
    ...(note === undefined ? {} : { note }),
    events: listAudit(ctx.state, localQuery),
  });
}

function kindToEntityType(kind: string): AuditEntityType {
  if (kind === 'capability' || kind === 'approval_level') return 'human';
  if (kind === 'channel') return 'worker';
  return 'system';
}

function controllerDetails(event: ControllerAuditEvent): string {
  if (event.detail) return event.detail;
  const parts: string[] = [];
  if (event.capability) parts.push(event.capability);
  if (event.before || event.after) {
    const before = (event.before ?? []).join(', ') || '∅';
    const after = (event.after ?? []).join(', ') || '∅';
    parts.push(`${before} → ${after}`);
  }
  if (event.targetTeam) parts.push(`team: ${event.targetTeam}`);
  return parts.join(' | ') || '—';
}

/** 源 `normalizeControllerEvent`：把 Controller 事件摊平成本地审计记录的形状。 */
function normalizeControllerEvent(
  event: ControllerAuditEvent,
  index: number,
  now: number,
): JsonObject {
  const parsed = Date.parse(event.ts);
  const valid = Number.isFinite(parsed);
  return {
    id: `ctrl-${index}-${valid ? parsed : 0}`,
    ...(event.actor === undefined ? {} : { actor: event.actor }),
    entity_type: kindToEntityType(event.kind),
    entity_name: event.target || event.targetTeam || '—',
    action: event.action,
    details: controllerDetails(event),
    severity: 'info',
    timestamp: valid ? parsed : now,
    kind: event.kind,
    ...(event.targetTeam === undefined ? {} : { team: event.targetTeam }),
  };
}

/** Controller `GET /api/v1/audit?from=&to=&team=&limit=` 的一页（新 → 旧）。 */
function controllerPage(
  events: ControllerAuditEvent[],
  filters: AuditFilters,
  team: null | string,
): ControllerAuditEvent[] {
  const page = events.filter((event) => {
    const ts = Date.parse(event.ts);
    if (filters.from !== undefined && ts < filters.from) return false;
    if (filters.to !== undefined && ts > filters.to) return false;
    return team === null || event.targetTeam === team;
  });
  return page.slice(0, Math.min(filters.limit, CONTROLLER_LIMIT_CAP));
}

/** 源 `resolveFirstAccessibleTeam`：按调用者身份读 Controller 团队列表，取第一个。 */
function firstAccessibleTeam(
  ctx: MockContext,
  identity: Identity,
): null | string {
  if (!ctx.state.system.controller.healthy) return null;
  const team = listTeams(ctx.state).find((row) =>
    identity.teams.includes(row.name),
  );
  return team?.name ?? null;
}

function getAudit(ctx: MockContext, c: Ctx): Response {
  const identity = ctx.identity(c);
  const level = identity?.level;
  if (!identity || level === undefined || level < 2) {
    return json(
      c,
      {
        success: false,
        error: '需要审计权限',
        observedLevel: level ?? null,
        requiredLevel: 2,
      },
      403,
    );
  }
  const isAdmin = level >= 3;
  const filters = parseFilters(c);
  if (filters instanceof Response) return filters;

  const teamParam = query(c, 'team') ?? null;
  let team = teamParam;
  if (!isAdmin) {
    team = teamParam ?? firstAccessibleTeam(ctx, identity);
    if (team === null) {
      return localAudit(ctx, c, identity, filters, NOTE_NO_TEAM);
    }
  }

  // ---- Controller 数据面
  const { audit } = governanceOf(ctx);
  if (!ctx.state.system.controller.healthy) {
    return localAudit(ctx, c, identity, filters, NOTE_UNREACHABLE);
  }
  // 旧 Controller 没有这个接口；等级 2 读别的团队被 Controller 藏成 404（防探测）。
  const hidden = !isAdmin && team !== null && !identity.teams.includes(team);
  if (audit.controller === 'unsupported' || hidden) {
    return localAudit(ctx, c, identity, filters, NOTE_UNSUPPORTED);
  }
  if (audit.controller === 'unparseable') {
    return localAudit(ctx, c, identity, filters, NOTE_UNPARSEABLE);
  }
  if (audit.controller === 'error') {
    return json(
      c,
      {
        success: false,
        source: 'controller',
        error: 'audit store unavailable',
        upstreamStatus: 500,
      },
      502,
    );
  }
  const now = ctx.clock.now();
  const events = controllerPage(audit.controllerEvents, filters, team)
    .map((event, index) => normalizeControllerEvent(event, index, now))
    .filter(
      (event) =>
        filters.entityType === undefined ||
        event.entity_type === filters.entityType,
    );
  return json(c, {
    success: true,
    source: 'controller',
    scope: isAdmin ? 'all' : 'team',
    ...(team === null ? {} : { team }),
    events,
  });
}

// ------------------------------------------------------------- #62 审计写入

async function postAudit(ctx: MockContext, c: Ctx): Promise<Response> {
  const identity = ctx.identity(c);
  if (!identity) {
    return json(c, { success: false, error: '无身份头，禁止写入审计' }, 403);
  }
  const denied = ctx.rbac.levelOnly(c, 'manage', 'audit', 'write');
  if (denied) return denied;
  const raw = await readJson(c);
  if (raw === undefined) return badRequest(c, '请求体不是合法 JSON');
  if (raw === null || typeof raw !== 'object') {
    return badRequest(c, '请求体必须为对象');
  }
  const payload = isRecord(raw) ? raw : {};
  const entityType = payload.entity_type;
  if (!isEntityType(entityType)) return badRequest(c, 'entity_type 非法');
  const entityName = payload.entity_name;
  if (typeof entityName !== 'string' || entityName.length === 0) {
    return badRequest(c, 'entity_name 必填');
  }
  const action = payload.action;
  if (typeof action !== 'string' || action.length === 0) {
    return badRequest(c, 'action 必填');
  }
  const severity = payload.severity;
  if (severity !== undefined && !isSeverity(severity)) {
    return badRequest(c, 'severity 非法（仅 info/warning/error）');
  }
  // 操作者只取服务端解析出的身份，请求体里冒名的 actor 一律忽略。
  const record = appendAudit(ctx.state, ctx.clock.now(), {
    ...actorOf(identity),
    entity_type: entityType,
    entity_name: entityName,
    action,
    ...(typeof payload.details === 'string'
      ? { details: payload.details }
      : {}),
    ...(severity === undefined ? {} : { severity }),
  });
  return json(c, { success: true, id: record.id });
}

/** G 组 #60–#62。 */
export function registerAudit(ctx: MockContext): void {
  const { api } = ctx;
  api.post('/api/agentteams/hitl/audit', (c) => postHitlAudit(ctx, c), {
    name: 'hitl.audit',
  });
  api.get('/api/agentteams/audit', (c) => getAudit(ctx, c), {
    name: 'audit.list',
  });
  api.post('/api/agentteams/audit', (c) => postAudit(ctx, c), {
    name: 'audit.append',
  });
}
