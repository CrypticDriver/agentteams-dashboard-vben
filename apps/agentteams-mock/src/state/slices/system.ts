import type { SeedEnv } from '../seed-env';

import {
  DASHBOARD_VERSION,
  HOMESERVER,
  SEED_DIRECTORY,
  SETUP_TOKEN,
} from '../seed/directory';

export const BACKEND_NAMES = [
  'controller',
  'matrix',
  'minio',
  'higress-gateway',
  'higress-console',
  'sglang',
] as const;
export type BackendName = (typeof BACKEND_NAMES)[number];
export const REQUIRED_BACKENDS: readonly BackendName[] = [
  'controller',
  'matrix',
];

/** 源工程 `EMBEDDED_DEFAULTS`（sglang 没有内置缺省）。 */
export const EMBEDDED_DEFAULTS: Partial<Record<BackendName, string>> = {
  controller: 'http://agentteams-controller:8090',
  matrix: 'http://agentteams-controller:6167',
  minio: 'http://agentteams-controller:9000',
  'higress-gateway': 'http://aigw-local.agentteams.io:8080',
  'higress-console': 'http://agentteams-controller:8001',
};

export type BackendAuth =
  | { password: string; type: 'basic'; username: string }
  | { token: string; type: 'bearer' };
/** 与源一致：纯 URL 字符串，或 `{ url, auth? }`（读出时 auth 里的秘密字段脱敏为 `***`）。 */
export type AddressEntry = string | { auth?: BackendAuth; url: string };
export interface BackendSlots {
  external?: AddressEntry;
  internal?: AddressEntry;
}
export type AddressMode = 'auto' | 'lan' | 'wan';
export interface BackendsConfig {
  addressMode?: AddressMode;
  backends: Partial<Record<BackendName, BackendSlots>>;
}

export interface SetupSubmission {
  llmProvider: string;
  /** 只记是否提供，不落明文。 */
  hasApiKey: boolean;
  openaiBaseUrl?: string;
}

/**
 * 本模拟服务的「杂项」域：部署形态、setup 状态机、后端地址配置、Controller 健康。
 * 名字叫 system 而不是 platform，后者留给 B5（模型 / MCP / 技能 / 存储 …）。
 */
export interface SystemSlice {
  deployment: {
    /** `AGENTTEAMS_AUTH_DISABLED=true`：数据面不鉴权，注入 local-admin。 */
    authDisabled: boolean;
    authMode: 'stateful' | 'stateless';
    defaultHomeservers: string[];
    /** `AGENTTEAMS_HIGRESS_ADAPTER_MODE`。 */
    higressAdapterMode: 'embedded' | 'external';
    mode: 'embedded' | 'k8s';
    /**
     * 未登录也能凭 id 读回放包（`GET /api/agentteams/replay/export?id=`）。
     * 原版回放页是服务端渲染、不过 middleware，链接即凭据；转写后页面改由浏览器
     * 取包，所以 BFF 要把这一个读接口放开。关掉 = 原版 middleware 的行为（401）。
     */
    publicReplayRead: boolean;
    /** `DASHBOARD_SHARED_MODE=1`。 */
    sharedMode: boolean;
    source: 'env' | 'filesystem';
  };
  controller: {
    healthy: boolean;
    url: string;
    version: string;
  };
  /** `/api/agentteams/cluster-status` 的计数；B4 接入资源后可改为按 resources slice 推导。 */
  cluster: { totalHumans: number; totalTeams: number; totalWorkers: number };
  setup: {
    setupRequired: boolean;
    /** `degraded` = 上游 404/405/501；`error` = 上游 500。 */
    statusMode: 'degraded' | 'error' | 'ok';
    submissions: SetupSubmission[];
    /** `POST /api/agentteams/setup` 的上游结果。 */
    submitMode: 'error' | 'ok';
  };
  backends: {
    config: BackendsConfig | null;
    /** 环境变量 / 内置缺省给出的候选地址；清空 = 「后端未配置」场景（E10）。 */
    envDefaults: Partial<Record<BackendName, string>>;
    setupToken: string;
    /** `DASHBOARD_SETUP_TOKEN_ENFORCE`。 */
    setupTokenEnforced: boolean;
    /** 选举缓存：各后端当前生效的地址。 */
    working: Partial<Record<BackendName, string>>;
  };
}

export function seedSystem(_env: SeedEnv): SystemSlice {
  return {
    deployment: {
      authDisabled: false,
      authMode: 'stateful',
      defaultHomeservers: [HOMESERVER],
      higressAdapterMode: 'embedded',
      mode: 'embedded',
      publicReplayRead: true,
      sharedMode: false,
      source: 'filesystem',
    },
    controller: {
      healthy: true,
      url: EMBEDDED_DEFAULTS.controller ?? '',
      version: DASHBOARD_VERSION,
    },
    cluster: {
      totalHumans: SEED_DIRECTORY.humans.length,
      totalTeams: SEED_DIRECTORY.teams.length,
      totalWorkers: SEED_DIRECTORY.workers.length,
    },
    setup: {
      setupRequired: false,
      statusMode: 'ok',
      submissions: [],
      submitMode: 'ok',
    },
    backends: {
      config: null,
      envDefaults: { ...EMBEDDED_DEFAULTS },
      setupToken: SETUP_TOKEN,
      setupTokenEnforced: true,
      working: {},
    },
  };
}
