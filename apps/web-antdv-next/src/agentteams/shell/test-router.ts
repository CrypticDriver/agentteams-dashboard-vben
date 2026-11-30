/**
 * 单测辅助（只给 `*.test.ts` 用）：内存历史的路由 + 模块路由（组件换成空壳）+
 * 路由桥。原版测试直接读写 `window.location.hash`，转写后的测试用它建好路由，
 * 再用 `@/core/router-bridge` 的 `getHash()` / `setHash()` 断言。
 */
import type { Router, RouteRecordRaw } from 'vue-router';

import { defineComponent } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';

import {
  __resetRouterBridgeForTests,
  installRouterBridge,
} from '@/core/router-bridge';

import moduleRoutes from '#/router/routes/modules/agentteams';

const Stub = defineComponent({ render: () => null });

function stubbed(routes: RouteRecordRaw[]): RouteRecordRaw[] {
  return routes.map((route) => {
    const next = { ...route } as RouteRecordRaw;
    if ('component' in next && next.component) next.component = Stub;
    if (next.children) next.children = stubbed(next.children);
    return next;
  });
}

/** 等路由导航与 store 订阅的微任务落定。 */
export async function flushRouter(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/**
 * 建路由并装上路由桥；`initialPath` 是进入时的地址（缺省为模块外的宿主首页，
 * 等价于原版「地址栏没有 hash」）。
 */
export async function setupTestRouter(initialPath = '/'): Promise<Router> {
  __resetRouterBridgeForTests();
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { component: Stub, name: 'HostHome', path: '/' },
      ...stubbed(moduleRoutes),
    ],
  });
  installRouterBridge(router);
  await router.push(initialPath);
  await router.isReady();
  await flushRouter();
  return router;
}
