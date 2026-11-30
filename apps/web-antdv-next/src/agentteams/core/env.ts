/**
 * 构建期环境变量。
 *
 * 原版的 `process.env.NEXT_PUBLIC_*` 与 `process.env.NODE_ENV` 在转写后的代码里
 * 保持原写法：`A/vite.config.ts` 用 Vite `define` 把下列字面量在构建时替换成
 * 常量（浏览器里没有 `process`，所以只支持这种"完整成员表达式"的写法，
 * `process.env[name]`、解构 `const { X } = process.env`、`typeof process` 不会被替换）。
 * vitest 不走 `define`，读到的是真实的 `process.env`，`vi.stubEnv` 照常可用。
 *
 * | 原版                                          | 取值来源（`.env*` 或构建环境变量）            | 缺省                 |
 * | --------------------------------------------- | --------------------------------------------- | -------------------- |
 * | `NEXT_PUBLIC_BASE_PATH`                       | `VITE_AT_BASE_PATH`                           | `''`                 |
 * | `NEXT_PUBLIC_ARTIFACT_PREVIEW_MAX_BYTES`      | `VITE_AT_ARTIFACT_PREVIEW_MAX_BYTES`          | 未定义（用代码缺省） |
 * | `NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL`       | `VITE_AT_CONTROLLER_URL`                      | 未定义               |
 * | `NEXT_PUBLIC_APP_VERSION`                     | 固定 `AT_APP_VERSION`                         | `1.4.1`              |
 * | `NEXT_PUBLIC_BUILD_ID`                        | `VITE_AT_BUILD_ID` → `git-<short sha>`        | `dash-<时间戳>`      |
 * | `NEXT_PUBLIC_BUILT_AT`                        | `VITE_AT_BUILT_AT` → 构建（或开发服务启动）时刻 | —                    |
 * | `NEXT_PUBLIC_PLUGIN_DEV_URLS`                 | `VITE_AT_PLUGIN_DEV_URLS`                     | 未定义               |
 * | `NODE_ENV`                                    | `vite build` → `production`，否则 `development` | —                    |
 *
 * 模块自有的开关（不经 `process.env`）：
 * - `VITE_AT_STANDALONE=true`：独立运行模式（不依赖 yudao 后端）。
 * - `VITE_AT_API_BASE`：接口基址，空 = 同源（开发期由 Vite 代理 `/api`）。
 * - `VITE_AT_MOCK_TARGET`：开发期 `/api` 代理目标，仅 `vite.config.ts` 使用。
 */

/** 转写所依据的源版本（`NEXT_PUBLIC_APP_VERSION` 固定为它）。 */
export const AT_APP_VERSION = '1.4.1';

function viteEnv(name: string): string | undefined {
  const value: unknown = (
    import.meta.env as Record<string, unknown> | undefined
  )?.[name];
  return typeof value === 'string' ? value : undefined;
}

/** 是否独立运行模式（`VITE_AT_STANDALONE=true`）。 */
export function isStandalone(): boolean {
  return viteEnv('VITE_AT_STANDALONE') === 'true';
}

/** 接口基址（`VITE_AT_API_BASE`），空串 = 同源。 */
export function apiBase(): string {
  return viteEnv('VITE_AT_API_BASE') ?? '';
}

export interface AtBuildEnv {
  appVersion: string;
  artifactPreviewMaxBytes: string | undefined;
  basePath: string;
  buildId: string | undefined;
  builtAt: string | undefined;
  controllerUrl: string | undefined;
  nodeEnv: string | undefined;
  pluginDevUrls: string | undefined;
}

/** 汇总读取一次全部构建期变量（诊断/关于页用；业务代码沿用原写法即可）。 */
export function readBuildEnv(): AtBuildEnv {
  return {
    appVersion: process.env.NEXT_PUBLIC_APP_VERSION || AT_APP_VERSION,
    artifactPreviewMaxBytes: process.env.NEXT_PUBLIC_ARTIFACT_PREVIEW_MAX_BYTES,
    basePath: process.env.NEXT_PUBLIC_BASE_PATH || '',
    buildId: process.env.NEXT_PUBLIC_BUILD_ID,
    builtAt: process.env.NEXT_PUBLIC_BUILT_AT,
    controllerUrl: process.env.NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL,
    nodeEnv: process.env.NODE_ENV,
    pluginDevUrls: process.env.NEXT_PUBLIC_PLUGIN_DEV_URLS,
  };
}
