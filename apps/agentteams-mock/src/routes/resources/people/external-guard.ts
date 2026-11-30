import type { MockContext } from '../../../context';
import type {
  StoredAiRoute,
  StoredProvider,
} from '../../../state/slices/higress';
import type { Ctx } from '../../../types';

import { hasHigressCookie } from '../../../http/identity';
import { proxyAuditPath } from '../../../http/registrar';
import { json } from '../../../http/respond';
import { isRecord } from '../../../types';

/**
 * 源 `external-model-binding-guard.ts` 的两道守卫（盘点 03 §1.10），只在
 * `AGENTTEAMS_HIGRESS_ADAPTER_MODE=external`（mock：`state.system.deployment.higressAdapterMode`）
 * 时生效，响应是 BFF 本地的 `NextResponse.json`（没有代理的防缓存头）：
 *   1. body 带非空 `modelProvider` → 409；
 *   2. body 带非空 `model` 别名：读不到 Higress Console（mock：没有 `_hi_sess` cookie）→ 503；
 *      别名没有可用绑定 → 409。
 *
 * 可用性判定是源 `lib/model-bindings.ts` `buildModelBindings` 针对单个别名的裁剪版。
 */

const PROVIDER_REJECTED =
  'External Higress mode uses the request model alias. Remove modelProvider and configure the model alias on an available Higress AI Route.';
const BINDINGS_UNAVAILABLE =
  'External Higress model bindings are unavailable; verify the Console session and configuration';

function matchesPattern(value: string, pattern: string): boolean {
  if (!pattern.includes('*')) return value === pattern;
  const escaped = pattern
    .replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
    .replaceAll(String.raw`\*`, '.*');
  return new RegExp(`^${escaped}$`).test(value);
}

function predicatesOf(route: StoredAiRoute): unknown[] {
  return Array.isArray(route.modelPredicates) ? route.modelPredicates : [];
}

function routeMatchesAlias(route: StoredAiRoute, alias: string): boolean {
  const predicates = predicatesOf(route);
  if (predicates.length === 0) return true;
  return predicates.some((predicate) => {
    if (!isRecord(predicate)) return false;
    const raw = predicate.matchValue;
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (value === '') return false;
    if (predicate.matchType === 'PRE') {
      const prefix = value.replace(/\*+$/, '');
      return prefix !== '' && alias.startsWith(prefix);
    }
    return matchesPattern(alias, value);
  });
}

/** 空表 / 没有字符串值的映射视为「未配置」。 */
function normalizeMapping(
  mapping: unknown,
): Record<string, string> | undefined {
  if (!isRecord(mapping)) return undefined;
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(mapping)) {
    if (typeof value === 'string') result[key] = value;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function resolveTargetModel(
  mapping: Record<string, string> | undefined,
  alias: string,
): { passthrough: boolean; target: string } {
  if (!mapping) return { target: alias, passthrough: true };
  const exact = mapping[alias];
  if (exact !== undefined) {
    const trimmed = exact.trim();
    return trimmed === ''
      ? { target: alias, passthrough: true }
      : { target: trimmed, passthrough: false };
  }
  const pattern = Object.keys(mapping).find((key) =>
    matchesPattern(alias, key),
  );
  if (pattern !== undefined) {
    const trimmed = (mapping[pattern] ?? '').trim();
    return trimmed === ''
      ? { target: alias, passthrough: true }
      : { target: trimmed, passthrough: false };
  }
  return { target: '', passthrough: false };
}

/** 别名至少有一条「可用」绑定（路由命中 + provider 存在 + 不是隐式直通）。 */
export function aliasAvailable(
  alias: string,
  routes: readonly StoredAiRoute[],
  providers: readonly StoredProvider[],
): boolean {
  for (const route of routes) {
    if (!routeMatchesAlias(route, alias)) continue;
    const upstreams = Array.isArray(route.upstreams) ? route.upstreams : [];
    for (const upstream of upstreams) {
      if (!isRecord(upstream)) continue;
      const provider = providers.find(
        (item) => item.name === upstream.provider,
      );
      const routeMapping = normalizeMapping(upstream.modelMapping);
      const providerMapping = isRecord(provider?.rawConfigs)
        ? normalizeMapping(provider.rawConfigs.modelMapping)
        : undefined;
      const resolved = resolveTargetModel(
        routeMapping ?? providerMapping,
        alias,
      );
      const targetModel = resolved.passthrough ? alias : resolved.target;
      const implicit =
        resolved.passthrough &&
        !routeMapping &&
        predicatesOf(route).length === 0;
      if (!implicit && provider && targetModel !== '') return true;
    }
  }
  return false;
}

/**
 * 两道守卫按源的顺序执行；放行返回 null。拒绝是 BFF 本地应答，请求没到上游，
 * 所以同时声明「不记代理审计」。`body` 是已解析的请求体（解析失败 / 非对象时
 * 两道守卫都放行，与源的 try/catch 一致）。
 */
export function rejectExternalModel(
  ctx: MockContext,
  c: Ctx,
  body: unknown,
): null | Response {
  if (ctx.state.system.deployment.higressAdapterMode !== 'external')
    return null;
  if (!isRecord(body)) return null;

  const { model, modelProvider } = body;
  if (typeof modelProvider === 'string' && modelProvider.trim() !== '') {
    proxyAuditPath(c, null);
    return json(c, { error: PROVIDER_REJECTED }, 409);
  }
  const alias = typeof model === 'string' ? model.trim() : '';
  if (alias === '') return null;
  if (!hasHigressCookie(c)) {
    proxyAuditPath(c, null);
    return json(c, { error: BINDINGS_UNAVAILABLE }, 503);
  }
  const { providers, routes } = ctx.state.higress;
  if (!aliasAvailable(alias, routes, providers)) {
    proxyAuditPath(c, null);
    return json(
      c,
      {
        error: `Request model alias "${alias}" has no available external Higress binding`,
      },
      409,
    );
  }
  return null;
}
