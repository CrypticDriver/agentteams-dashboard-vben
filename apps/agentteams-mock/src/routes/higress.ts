import type { MockContext } from '../context';
import type { StoredAiRoute, StoredProvider } from '../state/slices/higress';
import type { Ctx, JsonObject } from '../types';

import { hasHigressCookie } from '../http/identity';
import { json, param, readJson } from '../http/respond';
import { isRecord } from '../types';

function blank(value: unknown): boolean {
  return typeof value !== 'string' || !value.trim();
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((x) => typeof x === 'string');
}

/** 源 `lib/higress-api.ts` 的 `validateProviderPayload`（文案与判定顺序逐条对应）。 */
function validateProviderPayload(value: unknown, isUpdate = false): string[] {
  if (!isRecord(value)) return ['请求体必须是 JSON 对象'];
  const errors: string[] = [];
  if (!isUpdate && blank(value.name)) errors.push('name 不能为空');
  if (!isUpdate && blank(value.type)) errors.push('type 不能为空');
  if (value.type !== undefined && blank(value.type)) {
    errors.push('type 必须是非空字符串');
  }
  if (
    value.protocol !== undefined &&
    value.protocol !== 'openai/v1' &&
    value.protocol !== 'original'
  ) {
    errors.push('protocol 必须是 openai/v1 或 original');
  }
  if (
    value.tokens !== undefined &&
    (!Array.isArray(value.tokens) || value.tokens.some((t) => blank(t)))
  ) {
    errors.push('tokens 必须是非空字符串数组');
  }
  if (
    !isUpdate &&
    (!Array.isArray(value.tokens) || value.tokens.length === 0)
  ) {
    errors.push('至少需要一个凭据');
  }
  if (value.tokenFailoverConfig !== undefined) {
    const config = value.tokenFailoverConfig;
    if (!isRecord(config) || typeof config.enabled !== 'boolean') {
      errors.push('tokenFailoverConfig 配置无效');
    } else if (config.enabled) {
      for (const field of [
        'failureThreshold',
        'successThreshold',
        'healthCheckInterval',
      ]) {
        const n = config[field];
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) {
          errors.push(`tokenFailoverConfig.${field} 必须是正整数`);
        }
      }
      if (blank(config.healthCheckModel)) {
        errors.push('tokenFailoverConfig.healthCheckModel 不能为空');
      }
    }
  }
  if (value.rawConfigs !== undefined && !isRecord(value.rawConfigs)) {
    errors.push('rawConfigs 必须是 JSON 对象');
  }
  return errors;
}

function validateFallbackConfig(config: JsonObject): string[] {
  const errors: string[] = [];
  if (config.enabled !== undefined && typeof config.enabled !== 'boolean') {
    errors.push('fallbackConfig.enabled 必须是布尔值');
  }
  const retries = config.maxRetries;
  if (
    retries !== undefined &&
    (typeof retries !== 'number' || !Number.isInteger(retries) || retries < 0)
  ) {
    errors.push('fallbackConfig.maxRetries 必须是非负整数');
  }
  if (config.retryOn !== undefined && !isStringArray(config.retryOn)) {
    errors.push('fallbackConfig.retryOn 必须是字符串数组');
  }
  const codes = config.retryStatusCodes;
  if (
    codes !== undefined &&
    (!Array.isArray(codes) || codes.some((item) => !Number.isInteger(item)))
  ) {
    errors.push('fallbackConfig.retryStatusCodes 必须是整数数组');
  }
  const fallbacks = config.fallbacks;
  if (
    fallbacks !== undefined &&
    (!Array.isArray(fallbacks) || fallbacks.some((item) => !isRecord(item)))
  ) {
    errors.push('fallbackConfig.fallbacks 必须是对象数组');
  }
  return errors;
}

/** 源 `validateAiRoutePayload`。 */
function validateAiRoutePayload(value: unknown, isUpdate = false): string[] {
  if (!isRecord(value)) return ['请求体必须是 JSON 对象'];
  const errors: string[] = [];
  if (!isUpdate && blank(value.name)) errors.push('name 不能为空');

  const path = value.pathPredicate;
  if (!isUpdate && !isRecord(path)) errors.push('pathPredicate 必须是对象');
  if (
    path !== undefined &&
    (!isRecord(path) || path.matchType !== 'PRE' || blank(path.matchValue))
  ) {
    errors.push('pathPredicate 必须使用 PRE 前缀匹配');
  }

  const models = value.modelPredicates;
  if (
    models !== undefined &&
    (!Array.isArray(models) ||
      models.some(
        (item) =>
          !isRecord(item) ||
          (item.matchType !== 'EQUAL' && item.matchType !== 'PRE') ||
          blank(item.matchValue),
      ))
  ) {
    errors.push('modelPredicates 配置无效（仅支持 EQUAL/PRE）');
  }

  const upstreams = value.upstreams;
  if (!isUpdate && !Array.isArray(upstreams)) errors.push('至少需要一个上游');
  if (upstreams !== undefined) {
    if (!Array.isArray(upstreams) || upstreams.length === 0) {
      // 新建且 upstreams 不是数组时上面已经报过一次，这里不重复。
      if (isUpdate || Array.isArray(upstreams)) errors.push('至少需要一个上游');
    } else {
      let total = 0;
      for (const upstream of upstreams as unknown[]) {
        if (
          !isRecord(upstream) ||
          blank(upstream.provider) ||
          typeof upstream.weight !== 'number' ||
          !Number.isInteger(upstream.weight) ||
          upstream.weight < 0 ||
          upstream.weight > 100
        ) {
          errors.push('上游配置无效');
          continue;
        }
        if (
          upstream.modelMapping !== undefined &&
          !isRecord(upstream.modelMapping)
        ) {
          errors.push('上游模型映射必须是对象');
        }
        total += upstream.weight;
      }
      if (upstreams.length > 1 && total !== 100) {
        errors.push('多个上游的权重总和必须为 100');
      }
    }
  }

  const auth = value.authConfig;
  if (auth !== undefined) {
    if (
      !isRecord(auth) ||
      typeof auth.enabled !== 'boolean' ||
      !isStringArray(auth.allowedCredentialTypes) ||
      (auth.allowedConsumers !== undefined &&
        !isStringArray(auth.allowedConsumers))
    ) {
      errors.push('authConfig 配置无效');
    } else if (auth.enabled && auth.allowedCredentialTypes.length === 0) {
      errors.push('启用路由认证时至少需要一种凭据类型');
    }
  }

  const fallback = value.fallbackConfig;
  if (fallback !== undefined) {
    if (isRecord(fallback)) errors.push(...validateFallbackConfig(fallback));
    else errors.push('fallbackConfig 必须是 JSON 对象');
  }
  return errors;
}

/** 源 `maskProvider`：永不回传凭据，只回 `tokenCount`。 */
function maskProvider(provider: JsonObject): JsonObject {
  const { tokens, rawConfigs, ...rest } = provider;
  const out: JsonObject = { ...rest };
  if (isRecord(rawConfigs)) {
    const { apiTokens: _apiTokens, ...raw } = rawConfigs;
    out.rawConfigs = raw;
  } else if (rawConfigs !== undefined) {
    out.rawConfigs = rawConfigs;
  }
  let count = 0;
  if (typeof provider.tokenCount === 'number') count = provider.tokenCount;
  else if (Array.isArray(tokens)) count = tokens.length;
  out.tokenCount = count;
  return out;
}

/**
 * `/api/higress/{ai-providers,ai-routes}`（盘点 05 §4，8 个路由 + 方法）。
 * 不在 `/api/agentteams/*` 下，登录守卫不自动套用，由 `requireHigressConsoleAccess` 把关。
 */
export function register(ctx: MockContext): void {
  const { api, state } = ctx;

  /** 源 `requireHigressConsoleAccess`。 */
  const requireAccess = (c: Ctx): null | Response => {
    const deployment = state.system.deployment;
    if (deployment.higressAdapterMode === 'external') {
      return hasHigressCookie(c)
        ? null
        : json(
            c,
            { error: 'A valid Higress Console session is required' },
            401,
          );
    }
    const forbidden = () =>
      json(c, { error: 'Controller administrator access is required' }, 403);
    if (deployment.authMode === 'stateless' && !deployment.authDisabled) {
      const result = ctx.resolveIdentity(c);
      return result.kind === 'ok' && result.identity.level === 3
        ? null
        : forbidden();
    }
    const identity = ctx.identity(c);
    if (!identity) return json(c, { error: 'Login required' }, 401);
    return identity.level === 3 ? null : forbidden();
  };

  const upstreamError = (c: Ctx, status: number, error: string): Response =>
    json(c, { success: false, error }, status);

  const invalid = (c: Ctx, errors: string[]): Response =>
    json(c, { success: false, error: errors[0] }, 400);

  // ------------------------------------------------------------ providers

  api.get(
    '/api/higress/ai-providers',
    (c) =>
      requireAccess(c) ??
      json(c, {
        providers: state.higress.providers.map((p) => maskProvider(p)),
      }),
    { name: 'higress.ai-providers.list' },
  );

  api.post(
    '/api/higress/ai-providers',
    async (c) => {
      const denied = requireAccess(c);
      if (denied) return denied;
      const body = (await readJson(c)) ?? null;
      const errors = validateProviderPayload(body);
      if (errors.length > 0 || !isRecord(body)) return invalid(c, errors);
      const name = String(body.name).trim();
      if (state.higress.providers.some((p) => p.name === name)) {
        return upstreamError(c, 409, `provider already exists: ${name}`);
      }
      const created: StoredProvider = { ...body, name };
      state.higress.providers.push(created);
      return json(c, maskProvider(created), 201);
    },
    { name: 'higress.ai-providers.create' },
  );

  api.put(
    '/api/higress/ai-providers/:name',
    async (c) => {
      const denied = requireAccess(c);
      if (denied) return denied;
      const name = param(c, 'name');
      const body = (await readJson(c)) ?? null;
      const provider = isRecord(body) ? { ...body, name } : body;
      const errors = validateProviderPayload(provider, true);
      if (errors.length > 0 || !isRecord(provider)) return invalid(c, errors);
      const index = state.higress.providers.findIndex((p) => p.name === name);
      const stored = state.higress.providers[index];
      if (!stored) return upstreamError(c, 404, `provider not found: ${name}`);
      // 没带 tokens 的更新沿用已保存的凭据（界面拿不到明文，只在修改时才提交）。
      const updated: StoredProvider = { ...stored, ...provider, name };
      delete updated.tokenCount;
      state.higress.providers[index] = updated;
      return json(c, maskProvider(updated));
    },
    { name: 'higress.ai-providers.update' },
  );

  api.delete(
    '/api/higress/ai-providers/:name',
    (c) => {
      const denied = requireAccess(c);
      if (denied) return denied;
      const name = param(c, 'name');
      const index = state.higress.providers.findIndex((p) => p.name === name);
      if (index === -1) {
        return upstreamError(c, 404, `provider not found: ${name}`);
      }
      state.higress.providers.splice(index, 1);
      return json(c, { success: true });
    },
    { name: 'higress.ai-providers.delete' },
  );

  // --------------------------------------------------------------- routes

  api.get(
    '/api/higress/ai-routes',
    (c) =>
      requireAccess(c) ??
      json(c, {
        routes: state.higress.routes,
        fallbackConfigWritable: state.higress.fallbackConfigWritable,
      }),
    { name: 'higress.ai-routes.list' },
  );

  api.post(
    '/api/higress/ai-routes',
    async (c) => {
      const denied = requireAccess(c);
      if (denied) return denied;
      const body = (await readJson(c)) ?? null;
      const errors = validateAiRoutePayload(body);
      if (errors.length > 0 || !isRecord(body)) return invalid(c, errors);
      const name = String(body.name).trim();
      if (state.higress.routes.some((r) => r.name === name)) {
        return upstreamError(c, 409, `route already exists: ${name}`);
      }
      const created: StoredAiRoute = { ...body, name };
      state.higress.routes.push(created);
      return json(c, created, 201);
    },
    { name: 'higress.ai-routes.create' },
  );

  api.put(
    '/api/higress/ai-routes/:name',
    async (c) => {
      const denied = requireAccess(c);
      if (denied) return denied;
      const name = param(c, 'name');
      const body = (await readJson(c)) ?? null;
      const errors = validateAiRoutePayload(body, true);
      if (errors.length > 0 || !isRecord(body)) return invalid(c, errors);
      const index = state.higress.routes.findIndex((r) => r.name === name);
      const stored = state.higress.routes[index];
      if (!stored) return upstreamError(c, 404, `route not found: ${name}`);
      const updated: StoredAiRoute = { ...stored, ...body, name };
      state.higress.routes[index] = updated;
      return json(c, updated);
    },
    { name: 'higress.ai-routes.update' },
  );

  api.delete(
    '/api/higress/ai-routes/:name',
    (c) => {
      const denied = requireAccess(c);
      if (denied) return denied;
      const name = param(c, 'name');
      const index = state.higress.routes.findIndex((r) => r.name === name);
      if (index === -1)
        return upstreamError(c, 404, `route not found: ${name}`);
      state.higress.routes.splice(index, 1);
      return json(c, { success: true });
    },
    { name: 'higress.ai-routes.delete' },
  );
}
