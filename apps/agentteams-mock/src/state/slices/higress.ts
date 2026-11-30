import type { JsonObject } from '../../types';
import type { SeedEnv } from '../seed-env';

/** Higress Console 里存放的完整 provider（含 tokens；出参经 maskProvider 脱敏）。 */
export type StoredProvider = JsonObject & { name: string };
export type StoredAiRoute = JsonObject & { name: string };

export interface HigressSlice {
  providers: StoredProvider[];
  routes: StoredAiRoute[];
  fallbackConfigWritable: boolean;
}

export function seedHigress(_env: SeedEnv): HigressSlice {
  return {
    providers: [
      {
        name: 'onboarding-manager',
        type: 'openai',
        protocol: 'openai/v1',
        tokens: ['sk-mock-onboarding-0001'],
        tokenFailoverConfig: {
          enabled: false,
          failureThreshold: 3,
          successThreshold: 1,
          healthCheckInterval: 5000,
          healthCheckModel: 'gpt-4o-mini',
        },
        rawConfigs: { openaiCustomUrl: 'https://llm.example.com/v1' },
      },
    ],
    routes: [
      {
        name: 'onboarding-manager',
        domains: [],
        pathPredicate: { matchType: 'PRE', matchValue: '/v1' },
        upstreams: [
          { provider: 'onboarding-manager', weight: 100, modelMapping: {} },
        ],
        modelPredicates: [{ matchType: 'EQUAL', matchValue: 'gpt-4o' }],
        authConfig: {
          enabled: true,
          allowedCredentialTypes: ['key-auth'],
          allowedConsumers: ['manager'],
        },
        fallbackConfig: { enabled: false },
      },
    ],
    fallbackConfigWritable: true,
  };
}
