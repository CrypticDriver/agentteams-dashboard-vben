import type { Identity } from '../../../types';
import type {
  AuditEntityType,
  AuditEventRecord,
  AuditInput,
  GovernanceSlice,
} from './types';

import { isRecord } from '../../../types';

/** 只依赖 `state.governance`，避免与 `state/index.ts` 互相引用。 */
export interface GovernanceHolder {
  governance: GovernanceSlice;
}

export interface AuditQuery {
  actor?: string;
  entityType?: string;
  from?: number;
  limit?: number;
  to?: number;
}

/**
 * 追加一条本地审计（等价源工程 `appendAuditEvent`）。
 *
 * 路由里显式记审计时调用：
 * `appendAudit(ctx.state, ctx.clock.now(), { ...actorOf(ctx.identity(c)), entity_type, entity_name, action, details })`。
 * 经 `proxyToAgentTeams` 转发的写请求不用自己记：注册路由时带 `{ audit: 'proxy' }` 即可。
 */
export function appendAudit(
  state: GovernanceHolder,
  now: number,
  input: AuditInput,
): AuditEventRecord {
  const audit = state.governance.audit;
  audit.counter += 1;
  const record: AuditEventRecord = {
    ...input,
    id: `audit-${String(audit.counter).padStart(6, '0')}`,
    timestamp: now,
    severity: input.severity ?? 'info',
  };
  audit.events.push(record);
  return record;
}

/** 审计记录里的操作者字段（`identity.level` 缺失时不带 `actor_level`）。 */
export function actorOf(identity: Identity | undefined): {
  actor?: string;
  actor_level?: number;
} {
  if (!identity) return {};
  return {
    actor: identity.username,
    ...(identity.level === undefined ? {} : { actor_level: identity.level }),
  };
}

/** 等价 `listAuditEvents`：新 → 旧，`limit` 缺省 100、夹在 1..1000。 */
export function listAudit(
  state: GovernanceHolder,
  query: AuditQuery = {},
): AuditEventRecord[] {
  const limit = Math.min(Math.max(Math.floor(query.limit ?? 100), 1), 1000);
  const events = state.governance.audit.events;
  const out: AuditEventRecord[] = [];
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (!event) continue;
    if (query.from !== undefined && event.timestamp < query.from) break;
    if (query.to !== undefined && event.timestamp > query.to) continue;
    if (query.entityType && event.entity_type !== query.entityType) continue;
    if (query.actor && event.actor !== query.actor) continue;
    out.push(event);
    if (out.length >= limit) break;
  }
  return out;
}

const AUDITED_METHODS = new Set(['DELETE', 'PATCH', 'POST', 'PUT']);
const METHOD_ACTION: Record<string, string> = {
  POST: 'create',
  PUT: 'update',
  PATCH: 'update',
  DELETE: 'delete',
};
const AUDIT_ENTITY_TYPES: Record<string, AuditEntityType> = {
  workers: 'worker',
  teams: 'team',
  managers: 'manager',
  humans: 'human',
};
const AUDIT_PATH_DENYLIST = [
  '/probe',
  '/presign',
  '/test',
  '/ensure-ai',
  '/login',
  '/status',
];

export function isAuditedMethod(method: string): boolean {
  return AUDITED_METHODS.has(method);
}

/** 源工程 `proxy-helper.ts` 的 `auditMutationFromPath`（`path` 是上游 `/api/v1/...` 路径）。 */
export function auditMutationFromPath(
  path: string,
  method: string,
): null | {
  action: string;
  entity_name: string;
  entity_type: AuditEntityType;
} {
  if (!AUDITED_METHODS.has(method)) return null;
  if (AUDIT_PATH_DENYLIST.some((fragment) => path.includes(fragment))) {
    return null;
  }
  const segments = path.split('/').filter(Boolean);
  const entityIdx = segments.findIndex(
    (segment) => AUDIT_ENTITY_TYPES[segment] !== undefined,
  );
  const entityType =
    (entityIdx === -1
      ? undefined
      : AUDIT_ENTITY_TYPES[segments[entityIdx] ?? '']) ?? 'system';
  const rest = entityIdx === -1 ? [] : segments.slice(entityIdx + 1);
  const first = rest[0];
  const resourceName = first && !AUDITED_METHODS.has(first) ? first : path;
  const action =
    rest.length > 1
      ? (rest.at(-1) ?? '')
      : (METHOD_ACTION[method] ?? method.toLowerCase());
  return { entity_type: entityType, entity_name: resourceName, action };
}

/**
 * 代理写请求的自动审计（等价 `auditProxiedMutation`）。由注册管线调用，路由不用直接调。
 * 没有身份、或路径在免记名单里时不记，返回 undefined。
 */
export function recordProxyAudit(
  state: GovernanceHolder,
  now: number,
  identity: Identity | undefined,
  method: string,
  upstreamPath: string,
  upstreamStatus: number,
): AuditEventRecord | undefined {
  const mutation = auditMutationFromPath(upstreamPath, method);
  if (!mutation || !identity) return undefined;
  return appendAudit(state, now, {
    ...actorOf(identity),
    entity_type: mutation.entity_type,
    entity_name: mutation.entity_name,
    action: mutation.action,
    details: `${method} ${upstreamPath} → upstream ${upstreamStatus}`,
    severity: upstreamStatus < 400 ? 'info' : 'warning',
  });
}

/**
 * 等级权限拒绝时的审计（盘点 04 §1.2）。由 `http/guards.ts` 调用：
 * `enforceLevelOnlyRbac` 记 `entity_type: 'system'`，`enforceServerSideRbac` 记 `worker` / `team`。
 */
export function recordRbacDenial(
  state: GovernanceHolder,
  now: number,
  identity: Identity,
  denial: {
    action: string;
    entityType: AuditEntityType;
    reason: string;
    resourceName: string;
  },
): AuditEventRecord {
  return appendAudit(state, now, {
    actor: identity.username,
    actor_level: identity.level ?? 1,
    entity_type: denial.entityType,
    entity_name: denial.resourceName,
    action: `rbac.deny.${denial.action}`,
    details: denial.reason,
    severity: 'warning',
  });
}

export interface AuditRef {
  confirmationId?: string;
  eventId?: string;
  replayId?: string;
  roomId?: string;
  taskId?: string;
}

function stringField(source: unknown, ...keys: string[]): string | undefined {
  if (!isRecord(source)) return undefined;
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value !== '') return value;
  }
  return undefined;
}

/** 源工程 `lib/replay/audit-ref.ts` 的 `parseAuditRef`：从审计记录里取出回放定位信息。 */
export function parseAuditRef(event: AuditEventRecord): AuditRef {
  let details: unknown;
  if (event.details) {
    try {
      details = JSON.parse(event.details) as unknown;
    } catch {
      details = undefined;
    }
  }
  const name = event.entity_name;
  const ref: AuditRef = {};
  const roomId =
    stringField(details, 'room_id', 'roomId') ??
    (name.startsWith('!') ? name : undefined);
  if (roomId) ref.roomId = roomId;
  const eventId = stringField(details, 'event_id', 'eventId');
  if (eventId) ref.eventId = eventId;
  const confirmationId =
    stringField(details, 'confirmation_id') ??
    (name.startsWith('conf-') ? name : undefined);
  if (confirmationId) ref.confirmationId = confirmationId;
  const taskId = stringField(details, 'task_id', 'taskId');
  if (taskId) ref.taskId = taskId;
  const replayId = stringField(details, 'replay_id', 'replayId');
  if (replayId) ref.replayId = replayId;
  return ref;
}

/** #63 收进回放包的审计：`details.room_id` 或 `entity_name` 等于该房间。 */
export function auditForRoom(
  events: AuditEventRecord[],
  room: string,
): AuditEventRecord[] {
  return events.filter(
    (event) =>
      parseAuditRef(event).roomId === room || event.entity_name === room,
  );
}
