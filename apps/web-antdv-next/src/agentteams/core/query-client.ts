/**
 * 全局 QueryClient 与模块安装入口。
 *
 * 缺省项照原版 `lib/query-provider.tsx`。原版每个应用实例一个 client；这里导出
 * 单例，供组件外的代码（store、插件 API）直接失效/改写缓存。
 */
import type { App } from 'vue';
import type { Router } from 'vue-router';

import { apiBase } from '@/core/env';
import { configureRequest } from '@/core/request';
import { installRouterBridge } from '@/core/router-bridge';
import { getSessionAdapter } from '@/core/session';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 10_000,
    },
  },
});

export interface InstallAgentTeamsOptions {
  /** 传入后安装 section ↔ 路由的双向同步（见 `@/core/router-bridge`）。 */
  router?: Router;
}

/**
 * 在宿主 `bootstrap.ts` 里调用一次（pinia 与 router 安装之后）：
 * 注册 vue-query、接口基址、缺省会话适配器与路由桥。除注册插件外不发请求、
 * 不改宿主状态；路由桥只响应 `/agentteams` 下的路由。
 */
export function installAgentTeams(
  app: App,
  options: InstallAgentTeamsOptions = {},
): void {
  app.use(VueQueryPlugin, { queryClient });
  configureRequest({ baseUrl: apiBase() });
  // 惰性安装缺省适配器；宿主已先行 setSessionAdapter 时保持宿主的。
  getSessionAdapter();
  if (options.router) installRouterBridge(options.router);
}
