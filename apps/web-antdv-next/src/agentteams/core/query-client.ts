/**
 * 全局 QueryClient 与模块安装入口。
 *
 * 缺省项照原版 `lib/query-provider.tsx`。原版每个应用实例一个 client；这里导出
 * 单例，供组件外的代码（store、插件 API）直接失效/改写缓存。
 */
import type { App } from 'vue';
import type { Router } from 'vue-router';

import {
  effectiveSection,
  installRouterBridge,
  sectionOfRoute,
} from '@/core/router-bridge';
import { ensureRequestConfigured, setRuntimeApp } from '@/core/runtime-context';
import { getSessionAdapter } from '@/core/session';
import { HOST_EVENTS, pluginEventBus } from '@/lib/plugins/event-bus';
import { setEntryGateEnabled } from '@/shell/entry-gate';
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
  /**
   * 入口鉴权门（`@/shell/entry-gate`）。缺省开启：每个 AgentTeams 页面渲染前先
   * 探测一次会话/部署模式，未登录时渲染登录页等覆盖层。宿主自己管登录、并通过
   * `setSessionAdapter()` 提供会话时传 `false` 关掉 —— 页面直接渲染，不发探测请求。
   */
  entryGate?: boolean;
  /** 传入后安装 section ↔ 路由的双向同步（见 `@/core/router-bridge`）。 */
  router?: Router;
}

let removeSectionChanged: (() => void) | null = null;

/**
 * 原版外壳的 `host:section-changed`（`agent-teams-dashboard.tsx` L218-221）：
 * 挂载时发一次、之后 `activeSection` 每变一次发一次。转写后每个路由页面各有一份
 * 外壳，事件改由 `router.afterEach` 统一发：进入本模块的页面、或在本模块内换到
 * 另一个 section 时发；同一 section 内的地址变化（`?room=`、`?tab=`）不重复发；
 * 离开本模块后清空记录，再回来时照原版「外壳重新挂载」再发一次。
 */
function installSectionChanged(router: Router): void {
  removeSectionChanged?.();
  let last: null | string = null;
  removeSectionChanged = router.afterEach((to, _from, failure) => {
    if (failure) return;
    const routeSection = sectionOfRoute(to);
    if (!routeSection) {
      last = null;
      return;
    }
    const sectionId = effectiveSection(
      routeSection,
      getSessionAdapter().getLevel(),
    );
    if (sectionId === last) return;
    last = sectionId;
    pluginEventBus.emit(HOST_EVENTS.sectionChanged, { sectionId });
  });
}

/**
 * 在宿主 `bootstrap.ts` 里调用一次（pinia 与 router 安装之后）：
 * 注册 vue-query、接口基址、缺省会话适配器、路由桥，并把应用上下文交给应用级
 * 运行时（`@/core/runtime`，第一个 AgentTeams 页面挂载时才启动）。除注册插件外
 * 不发请求、不改宿主状态；路由桥与 `host:section-changed` 只响应 `/agentteams`
 * 下的路由。
 */
export function installAgentTeams(
  app: App,
  options: InstallAgentTeamsOptions = {},
): void {
  app.use(VueQueryPlugin, { queryClient });
  setRuntimeApp(app);
  ensureRequestConfigured();
  setEntryGateEnabled(options.entryGate !== false);
  if (options.router) {
    installRouterBridge(options.router);
    installSectionChanged(options.router);
  }
}

/** Test hook: 卸掉 `host:section-changed` 的路由钩子。 */
export function __resetInstallForTests(): void {
  removeSectionChanged?.();
  removeSectionChanged = null;
}
