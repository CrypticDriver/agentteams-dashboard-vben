import type { MockState } from '../../../state/index';
import type { Ctx, JsonObject } from '../../../types';

import { json } from '../../../http/respond';
import { isRecord } from '../../../types';

/**
 * 源 `external-model-binding-guard.ts`：只在 `AGENTTEAMS_HIGRESS_ADAPTER_MODE=external` 时生效。
 * 可用性判定照搬 `lib/model-bindings.ts`（单个别名的那条路径），数据取自 higress slice。
 * 「Console 不可用 → 503」那一支不模拟：Console 的可达性不在本域的状态里。
 */

function isExternal(state: MockState): boolean {
  return state.system.deployment.higressAdapterMode === 'external';
}

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function matchesPattern(alias: string, pattern: string): boolean {
  if (!pattern.includes('*')) return alias === pattern;
  const source = pattern
    .split('*')
    .map((part) => part.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`))
    .join('.*');
  return new RegExp(`^${source}$`).test(alias);
}

function predicatesOf(route: JsonObject): JsonObject[] {
  const list: unknown = route.modelPredicates;
  return Array.isArray(list) ? list.filter((item) => isRecord(item)) : [];
}

function routeMatchesAlias(route: JsonObject, alias: string): boolean {
  const predicates = predicatesOf(route);
  if (predicates.length === 0) return true;
  return predicates.some((predicate) => {
    const value = trimmed(predicate.matchValue);
    if (value === '') return false;
    if (predicate.matchType === 'PRE') {
      const prefix = value.replace(/\*+$/, '');
      return prefix !== '' && alias.startsWith(prefix);
    }
    return matchesPattern(alias, value);
  });
}

function normalizeMapping(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, target] of Object.entries(value)) {
    if (typeof target === 'string') out[key] = target;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function resolveTarget(
  alias: string,
  mapping: Record<string, string> | undefined,
): { passthrough: boolean; target: string } {
  if (!mapping) return { target: alias, passthrough: true };
  const pick = (value: string) => {
    const target = value.trim();
    return target === ''
      ? { target: alias, passthrough: true }
      : { target, passthrough: false };
  };
  const exact = mapping[alias];
  if (exact !== undefined) return pick(exact);
  const wildcard = Object.keys(mapping).find(
    (key) => key.includes('*') && matchesPattern(alias, key),
  );
  if (wildcard !== undefined) return pick(mapping[wildcard] ?? '');
  return { target: '', passthrough: false };
}

/** 该请求模型别名在外部 Higress 上是否有可用绑定。 */
export function aliasAvailable(state: MockState, alias: string): boolean {
  const { providers, routes } = state.higress;
  for (const route of routes) {
    if (!routeMatchesAlias(route, alias)) continue;
    const upstreams: unknown = route.upstreams;
    if (!Array.isArray(upstreams)) continue;
    const noPredicates = predicatesOf(route).length === 0;
    for (const upstream of upstreams as unknown[]) {
      if (!isRecord(upstream)) continue;
      const provider = providers.find(
        (item) => item.name === upstream.provider,
      );
      const routeMapping = normalizeMapping(upstream.modelMapping);
      const rawConfigs: unknown = provider?.rawConfigs;
      const mapping =
        routeMapping ??
        normalizeMapping(
          isRecord(rawConfigs) ? rawConfigs.modelMapping : undefined,
        );
      const resolved = resolveTarget(alias, mapping);
      const passthrough = resolved.passthrough && !routeMapping && noPredicates;
      if (!passthrough && provider && resolved.target !== '') return true;
    }
  }
  return false;
}

function rejectAlias(c: Ctx, state: MockState, model: string): null | Response {
  if (aliasAvailable(state, model)) return null;
  return json(
    c,
    {
      error: `Request model alias "${model}" has no available external Higress binding`,
    },
    409,
  );
}

/** `POST/PUT /workers` 的两步守卫：先拒 `modelProvider`，再查 `model` 别名。 */
export function guardWorkerWrite(
  c: Ctx,
  state: MockState,
  body: unknown,
): null | Response {
  if (!isExternal(state) || !isRecord(body)) return null;
  if (trimmed(body.modelProvider) !== '') {
    return json(
      c,
      {
        error:
          'External Higress mode uses the request model alias. Remove modelProvider and configure the model alias on an available Higress AI Route.',
      },
      409,
    );
  }
  const model = trimmed(body.model);
  return model === '' ? null : rejectAlias(c, state, model);
}

/** wake / ensure-ready 的守卫：先读 Worker，再按它的 `model` 查别名。 */
export function guardWorkerStart(
  c: Ctx,
  state: MockState,
  worker: undefined | { model: string; modelProvider?: string },
): null | Response {
  if (!isExternal(state)) return null;
  if (!worker || !state.system.controller.healthy) {
    return json(
      c,
      {
        error:
          'Worker model alias could not be read before external runtime startup',
      },
      503,
    );
  }
  if (trimmed(worker.modelProvider) !== '') {
    return json(
      c,
      {
        error:
          'This Worker still references modelProvider. Remove the legacy modelProvider and configure its request model alias on an available Higress AI Route.',
      },
      409,
    );
  }
  const model = trimmed(worker.model);
  if (model === '') {
    return json(
      c,
      {
        error:
          'Worker requires a request model alias before external runtime startup',
      },
      409,
    );
  }
  return rejectAlias(c, state, model);
}
