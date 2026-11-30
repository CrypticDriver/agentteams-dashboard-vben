import type { JsonObject } from '../../types';
import type { SeedEnv } from '../seed-env';

import { DASHBOARD_VERSION } from '../seed/directory';
import { SAMPLE_PLUGIN_ID, seedSamplePlugin } from './dashboard/sample-plugin';

export const DASHBOARD_REPOSITORY =
  'https://github.com/agentteams-group/agentteams-dashboard';
export const AGENTTEAMS_REPOSITORY =
  'https://github.com/agentscope-ai/AgentTeams';

export interface PluginFile {
  base64: string;
  size: number;
}

export interface InstalledPlugin {
  id: string;
  manifest: JsonObject;
  /** 解包后的文件，key 为相对插件目录的路径（含 `plugin.json`）。 */
  files: Record<string, PluginFile>;
}

export interface ReleaseInfo {
  url: string;
  version: string;
}

export type SelfUpdateMode =
  | 'busy'
  | 'github-down'
  | 'no-asset'
  | 'stuck'
  | 'success'
  | 'uptodate';

export interface SelfUpdateScript {
  mode: SelfUpdateMode;
  version?: string;
  buildId?: string;
  /** `success` 模式下，多久之后 `/api/dashboard-build` 变为新版本。 */
  apply_after_ms?: number;
}

export interface ThemeState {
  /**
   * `none` → 404；`env` → 只有环境变量（themes 为空）；`config` → 有配置文件；
   * `invalid` → 配置文件不是合法 JSON（500）。
   */
  mode: 'config' | 'env' | 'invalid' | 'none';
  themes: JsonObject[];
  defaultTheme: null | string;
  locked: boolean;
  warnings: string[];
}

export interface DashboardSlice {
  startedAtMs: number;
  build: { buildId: string; builtAt: null | string; version: string };
  latestVersions: {
    agentteams: null | ReleaseInfo;
    dashboard: null | ReleaseInfo;
  };
  plugins: Record<string, InstalledPlugin>;
  theme: ThemeState;
  selfUpdate: SelfUpdateScript;
}

export function seedDashboard(env: SeedEnv): DashboardSlice {
  return {
    startedAtMs: env.bootMs,
    build: {
      buildId: `mock-build-${DASHBOARD_VERSION}`,
      builtAt: new Date(env.bootMs).toISOString(),
      version: DASHBOARD_VERSION,
    },
    latestVersions: {
      agentteams: {
        version: DASHBOARD_VERSION,
        url: `${AGENTTEAMS_REPOSITORY}/releases/tag/v${DASHBOARD_VERSION}`,
      },
      dashboard: {
        version: DASHBOARD_VERSION,
        url: `${DASHBOARD_REPOSITORY}/releases/tag/v${DASHBOARD_VERSION}`,
      },
    },
    // 缺省种子预装一个 Vue 契约的示例插件；空种子没有任何服务端插件。
    plugins:
      env.options.seed === 'empty'
        ? {}
        : { [SAMPLE_PLUGIN_ID]: seedSamplePlugin() },
    theme: {
      mode: 'none',
      themes: [],
      defaultTheme: null,
      locked: false,
      warnings: [],
    },
    selfUpdate: { mode: 'uptodate' },
  };
}
