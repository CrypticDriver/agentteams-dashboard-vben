/**
 * section ↔ 路由桥。
 *
 * 原版是单页 + `window.location.hash`（`#workbench/space/<roomId>`、
 * `#console/resources/team-agents?tab=agents` …），由
 * `use-active-section.ts` 在 hash 与 `useSectionStore` 之间双向同步。转写后每个
 * section 是一条 vue-router 路由（清单见 `@/routes`），这里做同样的双向同步：
 *
 * - 路由 → store：每次导航完成后把路由对应的 section 写进 store，并落深链
 *   （`?room=` → `pendingChatRoomId`）。
 * - store → 路由：`setActiveSection(x)`（`openChatRoom`、插件 `navigate` 等）
 *   导航到 x 的路由；规则同原版 `hashForActiveSection`（留在同一页时保留查询
 *   参数，房间参数消费后从地址栏去掉）。
 *
 * 原版里读写 hash 的代码不直接碰 `window.location.hash`（宿主生产环境用 hash
 * 路由，真实 hash 是 `#/agentteams/...`），改用这里的"虚拟 hash"：
 * `getHash()` / `setHash()` / `onHashChange()` / `useHash()` /
 * `currentHashParams()`，取值与原版 hash 字面量一致。对应关系：
 *
 * | 路由                                             | 虚拟 hash                                   |
 * | ------------------------------------------------ | ------------------------------------------- |
 * | `/agentteams/workbench/space?room=R&q=x`         | `#workbench/space/R?q=x`                    |
 * | `/agentteams/workbench/teams?room=R`             | `#workbench/teams/R`                        |
 * | `/agentteams/workbench/tasks?project=P`          | `#workbench/tasks?project=P`                |
 * | `/agentteams/console/resources?tab=humans`       | `#console/resources/humans`                 |
 * | `/agentteams/console/resources/team-agents?tab=` | `#console/resources/team-agents?tab=agents` |
 * | `/agentteams/console/resources/files`            | `#files`（原版该页没有分层 hash）           |
 * | `/agentteams/plugin/<routeId>?plugin=<pluginId>` | `#plugin-route:<pluginId>/<routeId>`        |
 */
import type { Ref } from 'vue';
import type {
  LocationQuery,
  LocationQueryRaw,
  RouteLocationNormalized,
  RouteLocationRaw,
  Router,
} from 'vue-router';

import { readonly, shallowRef } from 'vue';

import { getSessionAdapter } from '@/core/session';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import {
  hashForActiveSection,
  hashForSection,
  resolveHash,
  RESOURCE_TABS,
} from '@/lib/nav-hash';
import {
  isPluginSectionId,
  parsePluginSectionId,
  pluginSectionId,
} from '@/lib/plugins/types';
import { useSectionStore } from '@/lib/section-store';
import {
  AT_DEFAULT_SECTION,
  AT_PLUGIN_MENU_ROUTE_NAME,
  AT_PLUGIN_ROUTE_NAME,
  AT_REPLAY_ROUTE_NAME,
  AT_ROUTE_PREFIX,
  atAliases,
  isLevelHidden,
  isPluginRouteName,
  pageByPath,
  pageByRouteName,
  pageBySection,
} from '@/routes';

/** 原版 `nav-items.ts` 的 `STORAGE_KEY`。 */
export const ACTIVE_SECTION_STORAGE_KEY = 'agentteams-active-section';

/** 入口鉴权门的弹回参数：属于地址栏，不属于深链。 */
const BOUNCE_QUERY_KEYS: ReadonlySet<string> = new Set([
  'from',
  'reason',
  'setup',
]);

/** 路由桥只读这几项，方便测试里直接给字面量。 */
export interface RouteLike {
  name?: unknown;
  params?: Record<string, string | string[]>;
  path: string;
  query?: LocationQuery;
}

/** 模块内的导航目标（`router.push` / `router.resolve` 可直接用）。 */
export type AtLocation =
  | { name: string; params: Record<string, string>; query: LocationQueryRaw }
  | { path: string; query: LocationQueryRaw };

export interface SectionDeepLink {
  /** 其余深链参数（`tab` / `project` / `loop` / `entity` / `q` …）。 */
  query?: Record<string, string> | URLSearchParams;
  /** 房间 id（仅助手 / 我的团队消费）。 */
  roomId?: string;
}

function first(value: unknown): null | string {
  const item = Array.isArray(value) ? value[0] : value;
  return typeof item === 'string' ? item : null;
}

function queryOf(params: URLSearchParams): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    query[key] = values.length > 1 ? values : (values[0] ?? '');
  }
  return query;
}

function paramsOf(query: LocationQuery | undefined): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (BOUNCE_QUERY_KEYS.has(key)) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      params.append(key, item ?? '');
    }
  }
  return params;
}

/** 清单内的 section 或插件 section（原版 `isKnownSection`）。 */
export function isKnownSection(section: string): boolean {
  return Boolean(pageBySection(section)) || isPluginSectionId(section);
}

/**
 * 等级不足时实际呈现的 section：原版外壳把它换成「成员与团队」
 * （`levelHidden` → `setActiveSection('resources')`）。
 */
export function effectiveSection(
  section: string,
  level: null | number | undefined,
): string {
  return isLevelHidden(section, level) ? 'resources' : section;
}

/** 路由对应的 section；不是本模块的 section 路由（回放、宿主页面）时为 null。 */
export function sectionOfRoute(route: RouteLike): null | string {
  if (isPluginRouteName(route.name)) {
    const routeId = first(route.params?.routeId);
    const pluginId = first(route.query?.plugin);
    return routeId && pluginId ? pluginSectionId(pluginId, routeId) : null;
  }
  const page = pageByRouteName(route.name) ?? pageByPath(route.path);
  return page?.section ?? null;
}

/** 路由 → 虚拟 hash（不带 `#`）；非 section 路由返回空串。 */
export function routeToHash(route: RouteLike): string {
  const section = sectionOfRoute(route);
  if (!section) return '';
  if (isPluginSectionId(section)) return section;

  let path = hashForSection(section);
  const params = paramsOf(route.query);
  if (section === 'chat' || section === 'my-teams') {
    const room = params.get('room');
    params.delete('room');
    // Matrix room id 原样可放进路径段；含分隔符的才转义（解析侧会解码）。
    if (room)
      path += `/${/[#%/?]/.test(room) ? encodeURIComponent(room) : room}`;
  } else if (section === 'resources') {
    const tab = params.get('tab');
    if (tab && (RESOURCE_TABS as readonly string[]).includes(tab)) {
      params.delete('tab');
      path += `/${tab}`;
    }
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

let activeRouter: null | Router = null;

/** section → 导航目标；未知 section 返回 null。 */
export function sectionToLocation(
  section: string,
  deep: SectionDeepLink = {},
): AtLocation | null {
  const params = new URLSearchParams(deep.query);
  if (deep.roomId) params.set('room', deep.roomId);

  const plugin = parsePluginSectionId(section);
  if (plugin) {
    params.set('plugin', plugin.pluginId);
    return {
      name: activeRouter?.hasRoute(AT_PLUGIN_MENU_ROUTE_NAME)
        ? AT_PLUGIN_MENU_ROUTE_NAME
        : AT_PLUGIN_ROUTE_NAME,
      params: { routeId: plugin.routeId },
      query: queryOf(params),
    };
  }

  const alias = atAliases.find((item) => item.section === section);
  if (alias) {
    for (const [key, value] of Object.entries(alias.query)) {
      if (!params.get(key)) params.set(key, value);
    }
  }
  const page = pageBySection(alias?.target ?? section);
  if (!page) return null;
  if (page.section !== 'chat' && page.section !== 'my-teams') {
    params.delete('room');
  }
  const query = queryOf(params);
  // 宿主后端菜单生成了该页的路由时走它（菜单高亮跟随），否则走规范路径。
  return activeRouter?.hasRoute(page.menuRouteName)
    ? { name: page.menuRouteName, params: {}, query }
    : { path: page.path, query };
}

/** section 的规范路径（不含深链）；未知 section 返回 null。 */
export function sectionPath(section: string): null | string {
  const alias = atAliases.find((item) => item.section === section);
  return pageBySection(alias?.target ?? section)?.path ?? null;
}

/**
 * 原版 hash 字面量（带不带 `#` 都行）→ 导航目标；解析不了返回 null。
 *
 * 解析规则就是原版 `resolveHash`（分层、旧的扁平 hash、插件路由），另外多认
 * 两种原版解析不了、但清单里有路由的写法：`console/resources/files`，以及
 * 清单内任意 section id 的扁平写法（`files`、`loops`、`my-workbench` …，可带
 * `?query`）。
 */
export function hashToLocation(hash: string): AtLocation | null {
  const raw = hash.replace(/^#/, '');
  if (!raw) return null;

  const resolved = resolveHash(raw, isKnownSection);
  if (resolved) {
    return sectionToLocation(resolved.section, {
      query: resolved.params,
      roomId: resolved.roomId,
    });
  }

  const sep = raw.indexOf('?');
  const path = sep === -1 ? raw : raw.slice(0, sep);
  const query = new URLSearchParams(sep === -1 ? '' : raw.slice(sep + 1));
  const section =
    pageByPath(`${AT_ROUTE_PREFIX}/${path}`)?.section ??
    (sectionPath(path) ? path : null);
  return section ? sectionToLocation(section, { query }) : null;
}

/** 回放页的导航目标（原版 `/replay/<id>?eventId=`）。 */
export function replayLocation(id: string, eventId?: string): AtLocation {
  return {
    name: AT_REPLAY_ROUTE_NAME,
    params: { id },
    query: eventId ? { eventId } : {},
  };
}

/** 回放页地址（给 `window.open` / `<a href>`）。 */
export function replayHref(id: string, eventId?: string): string {
  if (activeRouter) {
    return activeRouter.resolve(replayLocation(id, eventId) as RouteLocationRaw)
      .href;
  }
  const query = eventId ? `?eventId=${encodeURIComponent(eventId)}` : '';
  return `${AT_ROUTE_PREFIX}/replay/${encodeURIComponent(id)}${query}`;
}

// ───────────────────────────── 虚拟 hash ─────────────────────────────

const hashRef = shallowRef('');
const hashListeners = new Set<() => void>();

/** 当前虚拟 hash，带 `#`（等价原版 `window.location.hash`）；不在 section 路由上为空串。 */
export function getHash(): string {
  if (!activeRouter) return hashRef.value;
  const hash = routeToHash(activeRouter.currentRoute.value);
  return hash ? `#${hash}` : '';
}

/** 响应式的虚拟 hash（等价原版对 hash 的 `useSyncExternalStore`）。 */
export function useHash(): Readonly<Ref<string>> {
  return readonly(hashRef);
}

/** 订阅虚拟 hash 变化（等价 `window.addEventListener('hashchange', …)`）；返回退订函数。 */
export function onHashChange(listener: () => void): () => void {
  hashListeners.add(listener);
  return () => {
    hashListeners.delete(listener);
  };
}

/**
 * 当前虚拟 hash 上的深链查询参数（等价原版 `nav-hash.currentHashParams()`，
 * 后者读的是真实 `window.location.hash`，转写后不能再用）。
 */
export function currentHashParams(): null | URLSearchParams {
  const raw = getHash().slice(1);
  const sep = raw.indexOf('?');
  return sep === -1 ? null : new URLSearchParams(raw.slice(sep + 1));
}

function bounceQueryOf(query: LocationQuery): LocationQueryRaw {
  const kept: LocationQueryRaw = {};
  for (const key of BOUNCE_QUERY_KEYS) {
    if (key in query) kept[key] = query[key];
  }
  return kept;
}

function resyncStoreFromRoute(router: Router): void {
  const section = sectionOfRoute(router.currentRoute.value);
  if (!section) return;
  const target = effectiveSection(section, getSessionAdapter().getLevel());
  if (useSectionStore.getState().activeSection !== target) {
    useSectionStore.getState().setActiveSection(target);
  }
}

function go(router: Router, location: AtLocation, replace: boolean): void {
  const target = {
    ...location,
    query: {
      ...bounceQueryOf(router.currentRoute.value.query),
      ...location.query,
    },
    replace,
  } as RouteLocationRaw;
  router.push(target).then(
    (failure) => {
      // 导航被拦下（守卫中止等）：store 退回到地址栏实际所在的页。
      if (failure) resyncStoreFromRoute(router);
    },
    () => resyncStoreFromRoute(router),
  );
}

export interface SetHashOptions {
  /** 不新增历史记录（原版用 `history.replaceState` 写 hash 的地方）。 */
  replace?: boolean;
}

/**
 * 导航到原版 hash 字面量指向的页面（等价 `window.location.hash = x`）。
 * 与当前相同则不动；解析不了的回到助手（原版 hashchange 处理器同）。
 */
export function setHash(hash: string, options: SetHashOptions = {}): void {
  const router = activeRouter;
  if (!router) return;
  const raw = hash.replace(/^#/, '');
  if (`#${raw}` === getHash()) return;
  const location = hashToLocation(raw) ?? sectionToLocation(AT_DEFAULT_SECTION);
  if (location) go(router, location, options.replace ?? false);
}

/** 原版 hash 字面量 → 可放进 `<a href>` 的地址；解析不了返回 null。 */
export function hashHref(hash: string): null | string {
  const location = hashToLocation(hash);
  if (!location) return null;
  if (activeRouter) {
    return activeRouter.resolve(location as RouteLocationRaw).href;
  }
  if (!('path' in location)) return null;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(location.query)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      params.append(key, String(item ?? ''));
    }
  }
  const query = params.toString();
  return query ? `${location.path}?${query}` : location.path;
}

/** 导航到某个 section（不依赖当前是否在本模块页面上）。 */
export function navigateToSection(
  section: string,
  deep: SectionDeepLink = {},
): void {
  const router = activeRouter;
  const location = sectionToLocation(section, deep);
  if (router && location) go(router, location, false);
}

// ───────────────────────────── 双向同步 ─────────────────────────────

let syncingFromRoute = false;
let lastSyncedPath: null | string = null;

function syncFromRoute(route: RouteLike & { fullPath: string }): void {
  lastSyncedPath = route.fullPath;
  const routeSection = sectionOfRoute(route);
  if (routeSection) {
    const section = effectiveSection(
      routeSection,
      getSessionAdapter().getLevel(),
    );
    syncingFromRoute = true;
    try {
      const room = first(route.query?.room);
      if ((routeSection === 'chat' || routeSection === 'my-teams') && room) {
        useHitlInboxStore.getState().setPendingChatRoomId(room);
      }
      if (useSectionStore.getState().activeSection !== section) {
        useSectionStore.getState().setActiveSection(section);
      }
    } finally {
      syncingFromRoute = false;
    }
  }

  const hash = routeToHash(route);
  const next = hash ? `#${hash}` : '';
  if (next !== hashRef.value) {
    hashRef.value = next;
    for (const listener of hashListeners) listener();
  }
}

function syncFromStore(router: Router, section: string): void {
  try {
    localStorage.setItem(ACTIVE_SECTION_STORAGE_KEY, section);
  } catch {
    /* localStorage unavailable */
  }

  // 不在 section 路由上（回放页、宿主自己的页面）时 store 变化不带动导航；
  // 需要从外面跳进来的用 navigateToSection()。
  const currentHash = routeToHash(router.currentRoute.value);
  if (!currentHash) return;

  // Preserve a valid resource-tab deep link and the query of the page we are
  // staying on — same canonical form as the original hash-sync effect.
  const canonical = hashForActiveSection(section, currentHash);
  if (canonical === currentHash) return;

  // 解析不了的 section（未知 id、格式不对的插件 id）按原版外壳的兜底去总览。
  const location = hashToLocation(canonical) ?? sectionToLocation('overview');
  // 由路由带动的 store 变化引起的二次导航只是归一化（去掉已消费的房间参数、
  // 等级不足的回退），不新增历史记录。
  if (location) go(router, location, syncingFromRoute);
}

/** 规范路径的访问在宿主后端菜单里有对应路由时，返回要换去的菜单路由位置。 */
function menuLocationOf(
  router: Router,
  to: RouteLocationNormalized,
): null | (RouteLocationRaw & { replace: true }) {
  if (
    to.name === AT_PLUGIN_ROUTE_NAME &&
    router.hasRoute(AT_PLUGIN_MENU_ROUTE_NAME)
  ) {
    return {
      hash: to.hash,
      name: AT_PLUGIN_MENU_ROUTE_NAME,
      params: to.params,
      query: to.query,
      replace: true,
    };
  }
  const page = pageByRouteName(to.name);
  if (
    page &&
    to.name === page.routeName &&
    router.hasRoute(page.menuRouteName)
  ) {
    return {
      hash: to.hash,
      name: page.menuRouteName,
      query: to.query,
      replace: true,
    };
  }
  return null;
}

/**
 * 安装双向同步；返回卸载函数。同一时刻只有一个 router 生效，重复安装会先卸掉
 * 上一个。只响应清单内的 section 路由，对宿主其它路由没有任何动作。
 */
let uninstallCurrent: (() => void) | null = null;

export function installRouterBridge(router: Router): () => void {
  uninstallCurrent?.();
  activeRouter = router;
  lastSyncedPath = null;

  // 宿主后端菜单里有这页时，把规范路径的访问换到菜单路由上，菜单/面包屑/标签
  // 页才认得。独立模式没有菜单路由，这里什么都不做。
  const removeBefore = router.beforeEach(
    (to) => menuLocationOf(router, to) ?? true,
  );

  // 整页加载时宿主的首次导航可能抢在这里安装之前跑完守卫（本模块是懒加载的），
  // 上面的守卫收不到；落在规范路径上时在这里补换一次。
  function settle(to: RouteLocationNormalized): void {
    const menuLocation = menuLocationOf(router, to);
    if (menuLocation) {
      router.replace(menuLocation).catch(() => {});
      return;
    }
    syncFromRoute(to);
  }

  const removeAfter = router.afterEach((to, _from, failure) => {
    if (!failure) settle(to);
  });

  const unsubscribe = useSectionStore.subscribe((state, prev) => {
    if (state.activeSection === prev.activeSection) return;
    syncFromStore(router, state.activeSection);
  });

  // 安装时首次导航可能已经结束（afterEach 收不到），补一次。
  let cancelled = false;
  router.isReady().then(
    () => {
      if (!cancelled && lastSyncedPath === null) {
        settle(router.currentRoute.value);
      }
    },
    () => {},
  );

  const uninstall = () => {
    cancelled = true;
    removeBefore();
    removeAfter();
    unsubscribe();
    if (activeRouter === router) {
      activeRouter = null;
      hashRef.value = '';
    }
    if (uninstallCurrent === uninstall) uninstallCurrent = null;
  };
  uninstallCurrent = uninstall;
  return uninstall;
}

/** Test hook: 卸载路由桥并清空监听。 */
export function __resetRouterBridgeForTests(): void {
  uninstallCurrent?.();
  hashListeners.clear();
  hashRef.value = '';
  lastSyncedPath = null;
  syncingFromRoute = false;
}
