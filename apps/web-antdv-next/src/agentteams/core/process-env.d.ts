/**
 * `process.env.*` 的类型声明（浏览器构建里没有 `@types/node`）。
 *
 * 运行时并不存在 `process`：这些成员表达式由 `A/vite.config.ts` 的 `define`
 * 在构建时替换成常量，取值规则见 `@/core/env`。写法与 `@types/node` 的全局
 * 声明兼容（同名接口合并、同类型 `var`），两者同时出现也不冲突。
 */
declare namespace NodeJS {
  interface ProcessEnv {
    NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL?: string;
    NEXT_PUBLIC_APP_VERSION?: string;
    NEXT_PUBLIC_ARTIFACT_PREVIEW_MAX_BYTES?: string;
    NEXT_PUBLIC_BASE_PATH?: string;
    NEXT_PUBLIC_BUILD_ID?: string;
    NEXT_PUBLIC_BUILT_AT?: string;
    NEXT_PUBLIC_PLUGIN_DEV_URLS?: string;
    NODE_ENV?: string;
  }
  interface Process {
    env: ProcessEnv;
  }
}

// oxlint-disable-next-line no-var, vars-on-top -- 全局声明必须用 var 才能与 @types/node 的同名声明合并
declare var process: NodeJS.Process;
