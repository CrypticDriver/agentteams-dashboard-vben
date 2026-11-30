import type { MockState } from '../state/index';
import type { Ctx, Identity } from '../types';

import { recordRbacDenial } from '../state/slices/governance/audit';
import { resolveIdentity } from './identity';
import { json, unauthorized } from './respond';

export type Permission =
  | 'create'
  | 'delete'
  | 'ensure-ready'
  | 'manage'
  | 'sleep'
  | 'update'
  | 'view'
  | 'wake';

/** 源工程 `rbac-engine.ts` 的 LEVEL_PERMISSIONS（会话级别标尺：3 最高）。 */
export const LEVEL_PERMISSIONS: Readonly<
  Record<number, readonly Permission[]>
> = {
  1: ['view'],
  2: ['view', 'wake', 'sleep', 'ensure-ready'],
  3: [
    'view',
    'create',
    'update',
    'delete',
    'wake',
    'sleep',
    'ensure-ready',
    'manage',
  ],
};

/** 等价于 `checkPermissionByLevel`：未知级别按 1 级处理。 */
export function can(level: number | undefined, action: Permission): boolean {
  const permissions = LEVEL_PERMISSIONS[level ?? 1] ?? LEVEL_PERMISSIONS[1];
  return permissions?.includes(action) ?? false;
}

/** middleware 的 PUBLIC_PATHS（startsWith 匹配）。 */
const PUBLIC_PREFIXES = [
  '/api/agentteams/setup/ensure-ai',
  '/api/agentteams/setup/backends',
  '/api/agentteams/mode',
  '/api/agentteams/healthz',
];

const REPLAY_EXPORT_PREFIX = '/api/agentteams/replay/export';

/** `lib/static-mode.ts` 的 STATIC_DEGRADED_PREFIXES 中落在 middleware matcher 内的部分。 */
const STATELESS_DEGRADED: readonly {
  capability: string;
  label: string;
  prefix: string;
}[] = [
  {
    prefix: '/api/agentteams/storage/',
    capability: 'storage',
    label: '对象存储（MinIO）',
  },
  {
    prefix: '/api/agentteams/wen-tian/logs',
    capability: 'logs',
    label: '节点日志',
  },
  { prefix: '/api/agentteams/logs/', capability: 'logs', label: '组件日志' },
  {
    prefix: '/api/agentteams/debug-log',
    capability: 'logs',
    label: '调试日志',
  },
  {
    prefix: '/api/agentteams/agentspecs/',
    capability: 'nacos',
    label: 'Nacos Agent 目录',
  },
  {
    prefix: '/api/agentteams/skills/nacos',
    capability: 'nacos',
    label: 'Nacos 技能目录',
  },
  {
    prefix: '/api/agentteams/models/probe',
    capability: 'sglang',
    label: 'SGLang 模型探测',
  },
  {
    prefix: '/api/agentteams/infrastructure',
    capability: 'infrastructure',
    label: '基础设施健康探测',
  },
];

/**
 * 等价于源工程 `src/middleware.ts`（matcher 只覆盖 `/api/agentteams/*`）。
 * 通过时把身份写进 `c.set('identity', …)` 并返回 null；否则返回要回给客户端的响应。
 *
 * 管线对每个 `/api/agentteams/*` 路由自动调用，路由里不需要再写「未登录 → 401」。
 */
export function guardAgentteams(
  state: MockState,
  c: Ctx,
  path: string,
): null | Response {
  // 与源一致：原始路径（带尾斜杠）做 startsWith；这里补一个 `/` 让 `/storage` 也能命中 `/storage/`。
  const probe = `${path}/`;
  if (PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix))) return null;

  const deployment = state.system.deployment;
  // 回放包按 id 读：id 本身是凭据（见 SystemSlice.publicReplayRead）。`?room=` 仍要登录。
  if (
    deployment.publicReplayRead &&
    c.req.method === 'GET' &&
    path.startsWith(REPLAY_EXPORT_PREFIX) &&
    c.req.query('id') !== undefined &&
    c.req.query('room') === undefined
  ) {
    return null;
  }
  if (deployment.authDisabled) {
    const result = resolveIdentity(state, c);
    if (result.kind === 'ok') c.set('identity', result.identity);
    return null;
  }

  if (deployment.authMode === 'stateless') {
    for (const item of STATELESS_DEGRADED) {
      if (probe.startsWith(item.prefix)) {
        return json(
          c,
          {
            success: false,
            error: `「${item.label}」需要服务端凭据，当前为无状态部署（服务端零凭据），该功能不可用`,
            code: 'STATIC_MODE_UNAVAILABLE',
            capability: item.capability,
          },
          501,
        );
      }
    }
    const result = resolveIdentity(state, c);
    switch (result.kind) {
      case 'invalid': {
        return json(
          c,
          { error: '凭据无效或已失效，请重新登录', detail: result.detail },
          401,
        );
      }
      case 'none': {
        return unauthorized(c);
      }
      case 'ok': {
        c.set('identity', result.identity);
        return null;
      }
      case 'unreachable': {
        return json(
          c,
          { error: '无法解析身份（后端不可达）', detail: result.detail },
          503,
        );
      }
    }
  }

  const result = resolveIdentity(state, c);
  if (result.kind !== 'ok') return unauthorized(c);
  c.set('identity', result.identity);
  return null;
}

/** 当前请求的身份：优先用守卫写入的，其它前缀（/api/higress 等）现场解析。 */
export function identityOf(state: MockState, c: Ctx): Identity | undefined {
  const cached = c.get('identity');
  if (cached) return cached;
  const result = resolveIdentity(state, c);
  return result.kind === 'ok' ? result.identity : undefined;
}

/** 被等级权限拒绝的请求：管线据此跳过「代理写请求自动审计」（源里此时根本没到代理那一步）。 */
const rbacDenied = new WeakSet<Request>();

export function wasRbacDenied(c: Ctx): boolean {
  return rbacDenied.has(c.req.raw);
}

/**
 * 等价于 `enforceLevelOnlyRbac`（全局资源：存储、技能目录、网关路由 …）。
 * 403 体与源逐字一致。源在「无身份」时放行（依赖 middleware 兜底），mock 一律回 401。
 * 传了 `now` 时，拒绝会追加一条本地审计（`rbac.deny.<action>`，盘点 04 §1.2）。
 */
export function enforceLevelOnly(
  state: MockState,
  c: Ctx,
  action: Permission,
  resourceType: string,
  resourceName: string,
  now?: number,
): null | Response {
  const identity = identityOf(state, c);
  if (!identity) return unauthorized(c);
  const level = identity.level ?? 1;
  if (can(level, action)) return null;
  const error = `权限等级 ${level} 不允许 "${action}" ${resourceType} 操作`;
  rbacDenied.add(c.req.raw);
  if (now !== undefined) {
    recordRbacDenial(state, now, identity, {
      action,
      entityType: 'system',
      reason: error,
      resourceName,
    });
  }
  return json(
    c,
    { success: false, error, action, resourceType, resourceName },
    403,
  );
}

/**
 * 等价于 `enforceServerSideRbac`（按 worker / team 分区的资源）。
 * 源的会话身份不带 team / worker 作用域（buildHuman 只填 name 与 level），
 * 所以这里同样只按级别判定；403 的 error 取 rbac-engine 的 reason 原文。
 * 传了 `now` 时，拒绝会追加一条本地审计（`entity_type` 为 worker / team）。
 */
export function enforceServerSide(
  state: MockState,
  c: Ctx,
  action: Permission,
  resourceType: 'team' | 'worker',
  resourceName: string,
  now?: number,
): null | Response {
  const identity = identityOf(state, c);
  if (!identity) return unauthorized(c);
  const level = identity.level ?? 1;
  if (can(level, action)) return null;
  const error = `权限等级 ${level} 不允许 "${action}" 操作`;
  rbacDenied.add(c.req.raw);
  if (now !== undefined) {
    recordRbacDenial(state, now, identity, {
      action,
      entityType: resourceType,
      reason: error,
      resourceName,
    });
  }
  return json(
    c,
    { success: false, error, action, resourceType, resourceName },
    403,
  );
}
