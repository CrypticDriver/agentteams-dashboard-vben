import type {
  AiRoute,
  LlmProviderResponse,
  ModelMappingRule,
  ProviderForm,
  RouteForm,
} from '@/lib/higress-api';

export const newProviderForm = (): ProviderForm => ({
  name: '',
  type: 'openai',
  protocol: 'openai/v1',
  tokens: [],
  modelMappings: [],
  pathPrefix: '/v1',
});

export const newRouteForm = (
  providerNames: string[] = [],
  pathPrefix = '/v1',
): RouteForm => ({
  name: '',
  pathPredicate: { matchType: 'PRE', matchValue: pathPrefix },
  // With a single provider the upstream is preselected so creating a route
  // after adding the first provider is a one-click submission.
  upstreams:
    providerNames.length === 1
      ? [{ provider: providerNames[0] ?? '', weight: 100, modelMappings: [] }]
      : [{ provider: '', weight: 100, modelMappings: [] }],
  modelPredicates: [],
  authConfig: { enabled: true, allowedCredentialTypes: ['key-auth'] },
});

export function mappingRules(value: unknown): ModelMappingRule[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([pattern, targetModel]) => ({ pattern, targetModel }));
}

export function providerToForm(provider: LlmProviderResponse): ProviderForm {
  const rawConfigs = provider.rawConfigs ?? {};
  let baseUrl =
    typeof rawConfigs.openaiCustomUrl === 'string'
      ? rawConfigs.openaiCustomUrl
      : '';
  // Higress separates a custom URL's port into openaiCustomServicePort.
  if (baseUrl && typeof rawConfigs.openaiCustomServicePort === 'number') {
    try {
      const url = new URL(baseUrl);
      if (!url.port) url.port = String(rawConfigs.openaiCustomServicePort);
      baseUrl = url.toString();
    } catch {
      /* Preserve the original value for the form to display. */
    }
  }
  return {
    name: provider.name,
    type: provider.type,
    protocol: provider.protocol === 'original' ? 'original' : 'openai/v1',
    tokens: [],
    baseUrl,
    pathPrefix:
      typeof rawConfigs.pathPrefix === 'string' ? rawConfigs.pathPrefix : '/v1',
    tokenFailoverConfig: provider.tokenFailoverConfig,
    modelMappings: mappingRules(rawConfigs.modelMapping),
  };
}

export function routeToForm(route: AiRoute): RouteForm {
  return {
    name: route.name,
    pathPredicate: route.pathPredicate,
    upstreams: route.upstreams.map((upstream) => ({
      provider: upstream.provider,
      weight: upstream.weight,
      modelMappings: mappingRules(upstream.modelMapping),
    })),
    modelPredicates: route.modelPredicates ?? [],
    authConfig: route.authConfig
      ? {
          enabled: Boolean(route.authConfig.enabled),
          allowedCredentialTypes: Array.isArray(
            route.authConfig.allowedCredentialTypes,
          )
            ? [...route.authConfig.allowedCredentialTypes]
            : [],
          ...(Array.isArray(route.authConfig.allowedConsumers) &&
          route.authConfig.allowedConsumers.length > 0
            ? { allowedConsumers: [...route.authConfig.allowedConsumers] }
            : {}),
        }
      : { enabled: true, allowedCredentialTypes: ['key-auth'] },
    fallbackConfig: route.fallbackConfig,
  };
}

// ============ Rate Limit Plugin Configuration ============

export interface RateLimitConfig {
  routeName: string;
  enabled: boolean;
  rps: number;
  rpm: number;
  burst: number;
  perConsumer: boolean;
}

export const DEFAULT_RATE_LIMIT: RateLimitConfig = {
  routeName: '',
  enabled: true,
  rps: 10,
  rpm: 600,
  burst: 20,
  perConsumer: true,
};
