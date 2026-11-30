/**
 * 应用级运行时的「轻」部分：保存下来的应用上下文与请求配置。
 *
 * 单独成文件是为了让 `installAgentTeams()`（宿主 `bootstrap.ts` 启动时就加载）
 * 不必把 `core/runtime.ts` 依赖的全部常驻组合式函数与内置插件一起拉进启动包；
 * 那些只在第一个 AgentTeams 页面挂载、`acquireRuntime()` 时才需要。
 */
import type { App } from 'vue';

import { apiBase } from '@/core/env';
import { configureRequest } from '@/core/request';
import { getSessionAdapter } from '@/core/session';

let runtimeApp: App | null = null;
let requestConfigured = false;

/**
 * 请求配置（接口基址 + 缺省会话适配器）。`installAgentTeams()` 安装时调用一次，
 * 运行时启动时再确认一次；只生效一次，宿主之后自己 `configureRequest()` /
 * `setSessionAdapter()` 的值不会被覆盖。
 */
export function ensureRequestConfigured(): void {
  if (requestConfigured) return;
  requestConfigured = true;
  configureRequest({ baseUrl: apiBase() });
  // 惰性安装缺省适配器；宿主已先行 setSessionAdapter 时保持宿主的。
  getSessionAdapter();
}

/** 保存应用上下文（`installAgentTeams()` 调用）；运行时在它里面跑，才能拿到 vue-query 等注入。 */
export function setRuntimeApp(app: App | null): void {
  runtimeApp = app;
}

export function getRuntimeApp(): App | null {
  return runtimeApp;
}

/** Test hook: 清空应用上下文与请求配置标记。 */
export function __resetRuntimeContextForTests(): void {
  runtimeApp = null;
  requestConfigured = false;
}
