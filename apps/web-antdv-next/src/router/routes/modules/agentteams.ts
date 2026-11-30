/**
 * AgentTeams 模块路由，由页面清单（`#/agentteams/routes`）生成：
 *
 * - 菜单树同原版侧栏（`workspace-navigation.tsx`）：助手、我的团队两个直达项，
 *   工作台、资产中心、成员与团队三个分组（分组只是菜单目录，访问时重定向到组内
 *   第一页）；
 * - 页面走规范路径 `/agentteams/<原版分层 hash 路径>`（与菜单层级无关），组件是
 *   `#/views/agentteams/**` 下的薄路由页；
 * - 原版侧栏没有的页面（审计、总览、成员与团队容器页）照常注册、不进侧栏；
 * - 旧 section 别名（workers / teams）重定向到「团队与Agent」并带 `?tab=`；
 * - 回放页、插件页不进菜单；链路追踪演示页（原版 `/tracing-demo`）只在
 *   `VITE_AT_TRACING_DEMO=true` 时注册，同样不进菜单。
 *
 * 默认（yudao）模式菜单来自后端，这里的路由都不进菜单（`hideInMenu`），只保证
 * 规范路径可达；`VITE_AT_STATIC_MENU=true` 时才把这套静态菜单显示出来，并且和
 * 宿主菜单数据（`buildHostMenus()`）一样多一组「管理」。独立运行模式
 * （`VITE_AT_STANDALONE=true`）的侧栏就是原版那五项。
 */
import type { Component } from 'vue';
import type { RouteRecordRaw } from 'vue-router';

import type { AtPageDef } from '#/agentteams/routes';

import {
  Bot,
  Hammer,
  LayoutDashboard,
  Library,
  ScrollText,
  Settings,
  Users,
} from '@lucide/vue';

import {
  AT_DEFAULT_SECTION,
  AT_ROUTE_PREFIX,
  atAliases,
  atHiddenRoutes,
  atMenus,
  atTracingDemoRoute,
  pageBySection,
  pagesOfMenu,
} from '#/agentteams/routes';

const standalone = import.meta.env.VITE_AT_STANDALONE === 'true';
const staticMenu = standalone || import.meta.env.VITE_AT_STATIC_MENU === 'true';
const tracingDemo = import.meta.env.VITE_AT_TRACING_DEMO === 'true';

/**
 * 清单里的 lucide 图标名 → 组件（图标随包内置，不依赖在线图标服务）。只有一级
 * 菜单和「管理」组的页面带图标，原版侧栏的子项没有图标。
 */
const icons: Record<string, Component> = {
  Bot,
  Hammer,
  LayoutDashboard,
  Library,
  ScrollText,
  Settings,
  Users,
};

type ViewLoader = () => Promise<unknown>;

const views: Record<string, ViewLoader> = import.meta.glob(
  '../../../views/agentteams/**/index.vue',
);

const notFound: ViewLoader = () =>
  import('#/views/_core/fallback/not-found.vue');

function viewOf(view: string): ViewLoader {
  return views[`../../../views/${view}.vue`] ?? notFound;
}

const defaultPath =
  pageBySection(AT_DEFAULT_SECTION)?.path ??
  `${AT_ROUTE_PREFIX}/workbench/space`;

function pageRoute(
  page: AtPageDef,
  meta: NonNullable<RouteRecordRaw['meta']>,
): RouteRecordRaw {
  return {
    component: viewOf(page.view),
    meta,
    name: page.routeName,
    path: page.path,
  };
}

const menuRoutes: RouteRecordRaw[] = atMenus.flatMap((menu, menuIndex) => {
  const pages = pagesOfMenu(menu.id);
  // 「管理」组只在宿主的静态菜单里显示；独立模式的侧栏同原版，没有它。
  const shown = staticMenu && (menu.inSidebar || !standalone);
  const meta = {
    hideInMenu: !shown,
    icon: icons[menu.icon],
    order: 1000 + menuIndex,
    title: menu.title,
  };
  if (menu.kind === 'link') {
    return pages.map((page) => pageRoute(page, meta));
  }
  if (!menu.inSidebar && !shown) {
    return pages.map((page) =>
      pageRoute(page, { hideInMenu: true, title: page.title }),
    );
  }
  return [
    {
      children: pages.map((page, pageIndex) =>
        pageRoute(page, {
          order: pageIndex + 1,
          title: page.menuTitle,
          ...(menu.inSidebar ? {} : { icon: icons[page.icon] }),
        }),
      ),
      meta,
      name: menu.routeName,
      path: menu.path,
      redirect: pages[0]?.path ?? defaultPath,
    },
  ];
});

const aliasRoutes: RouteRecordRaw[] = atAliases.map((alias) => ({
  meta: {
    hideInMenu: true,
    title: pageBySection(alias.target)?.title ?? alias.section,
  },
  name: alias.routeName,
  path: alias.path,
  redirect: (to) => ({
    path: pageBySection(alias.target)?.path ?? defaultPath,
    query: { ...to.query, ...alias.query },
  }),
}));

const hiddenRoutes: RouteRecordRaw[] = [
  ...atHiddenRoutes,
  ...(tracingDemo ? [atTracingDemoRoute] : []),
].map((route) => ({
  component: viewOf(route.view),
  meta: { hideInMenu: true, title: route.title },
  name: route.routeName,
  path: route.path,
}));

const routes: RouteRecordRaw[] = [
  {
    meta: { hideInMenu: true, title: 'AgentTeams' },
    name: 'AgentTeams',
    path: AT_ROUTE_PREFIX,
    redirect: defaultPath,
  },
  ...menuRoutes,
  ...aliasRoutes,
  ...hiddenRoutes,
];

// 独立模式下模块内的未知地址回到助手（原版未知 hash 的处理）；宿主模式不加，
// 否则会抢在后端菜单路由注册之前把 `/agentteams/menu/...` 的深链重定向走。
if (standalone) {
  routes.push({
    meta: { hideInMenu: true, title: 'AgentTeams' },
    name: 'AgentTeamsFallback',
    path: `${AT_ROUTE_PREFIX}/:pathMatch(.*)*`,
    redirect: defaultPath,
  });
}

export default routes;
