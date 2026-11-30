import type { SeedEnv } from '../seed-env';

/** Controller `GET /api/v1/gateway/consumers` 的一行（`api_key` 只在创建响应里给）。 */
export interface GatewayConsumer {
  api_key?: string;
  consumer_id: string;
  name: string;
  status: string;
}

/**
 * 盘点 04 A 组：模型与网关。
 *
 * AI 路由本身在 `higress` slice（`/api/higress/**` 的数据），这里不存副本：
 * `GET /gateway/ai-routes` 每次从 `state.higress.routes` 派生，
 * consumer 的绑定 / 删除则回写各路由的 `authConfig.allowedConsumers`。
 */
export interface ModelsSlice {
  gateway: {
    /** `forbidden` → 403（客户端显示无权限）；`unsupported` → 404（旧 Controller，面板隐藏）。 */
    aiRoutesMode: 'forbidden' | 'ok' | 'unsupported';
    consumers: GatewayConsumer[];
    /** 没传 `credential_key` 时生成 `sk-mock-consumer-000N` 用的计数器。 */
    nextKeyId: number;
  };
  modelAccessTables: {
    /** `false` = 旧 Controller，没有这个端点 → 404。 */
    supported: boolean;
    tables: string[];
  };
  /** `POST /models/probe` 的 SSRF 放行开关（源的两个环境变量）。 */
  probe: {
    /** `MODEL_PROBE_ALLOW_HOSTS`。 */
    allowHosts: string[];
    /** `MODEL_PROBE_ALLOW_PRIVATE_NETWORK=1`。 */
    allowPrivateNetwork: boolean;
  };
  sglang: {
    /**
     * 环境变量给出的 SGLang 地址。setup 页保存的地址（`state.system.backends`）优先于它；
     * 两处都没有 → `{ enabled: false }`。
     */
    envUrl: string;
    /** `none` 正常；`unreachable` → 503 `fetch failed`；`http` → 502（上游回 `httpStatus`）。 */
    failure: 'http' | 'none' | 'unreachable';
    httpStatus: number;
    /** SGLang `/v1/models` 里的模型 id（接口会去重、去空）。 */
    models: string[];
  };
}

export function seedModels(env: SeedEnv): ModelsSlice {
  const empty = env.options.seed === 'empty';
  return {
    sglang: {
      envUrl: empty ? '' : 'http://sglang.internal:30000',
      models: empty ? [] : ['glm-5.2', 'qwen3-coder-plus'],
      failure: 'none',
      httpStatus: 500,
    },
    modelAccessTables: {
      supported: true,
      tables: empty ? [] : ['default', 'restricted'],
    },
    gateway: {
      aiRoutesMode: 'ok',
      consumers: empty
        ? []
        : [
            { name: 'manager', consumer_id: 'c-manager', status: 'bound' },
            { name: 'worker-coder', consumer_id: 'c-coder', status: 'bound' },
            { name: 'ci-bot', consumer_id: 'c-ci-bot', status: 'created' },
          ],
      nextKeyId: 1,
    },
    probe: { allowPrivateNetwork: false, allowHosts: [] },
  };
}
