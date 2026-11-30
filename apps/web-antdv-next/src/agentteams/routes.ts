/**
 * 页面清单：section id ↔ 路径 ↔ 标题 ↔ 图标 ↔ 侧栏位置 ↔ 最低级别。
 *
 * 路由（`A/src/router/routes/modules/agentteams.ts`）、独立模式菜单、宿主后端
 * 菜单数据（`buildHostMenus()`）与 section↔路由桥（`@/core/router-bridge`）都由
 * 它生成。三份原版数据各管一件事：
 *
 * - 页面与可见性：`components/dashboard/nav-items.ts`（`navItems`、`minLevel`、
 *   `hiddenByFlag`）；
 * - 路径：`lib/nav-hash.ts`（分层 hash），路径 = 前缀 `/agentteams` + 原版分层
 *   hash 路径；
 * - 侧栏：`components/dashboard/workspace-navigation.tsx`（`workspaceMenus`，实际
 *   渲染的菜单）。菜单树与路径层级是两套，互不推导。
 *
 * 路由名有两套：
 * - `routeName`（`AgentTeams*`）：本模块静态注册的规范路径路由；
 * - `menuRouteName`（`AtMenu*`）：宿主后端菜单生成的路由（yudao 的子菜单路径
 *   恒为"父路径/自身 path"，拼不出规范路径，所以路由桥按路由名而不是路径认页）。
 */
import type { NavArea } from '@/lib/nav-hash';

/** 模块路由统一前缀。 */
export const AT_ROUTE_PREFIX = '/agentteams';

/** 入口缺省页（原版：产品根地址总是打开助手）。 */
export const AT_DEFAULT_SECTION = 'chat';

/** 原版 `nav-items.ts` 的区内分组（薄路由页的目录按 区/组/页 排）。 */
export type AtNavGroup =
  | 'governance'
  | 'loop'
  | 'mine'
  | 'resources'
  | 'space'
  | 'system'
  | 'task-center';

export type AtMenuId =
  | 'admin'
  | 'assets'
  | 'chat'
  | 'members'
  | 'my-teams'
  | 'workbench';

/** 侧栏一级菜单（原版 `workspaceMenus`），外加只进宿主菜单的「管理」组。 */
export interface AtMenuDef {
  /** lucide 图标名（PascalCase，对应 `@lucide/vue` 的同名导出）。 */
  icon: string;
  id: AtMenuId;
  /**
   * 原版侧栏里有没有这一项。「管理」组为 false：原版这几页的入口在
   * 设置 → 管理，侧栏不列，独立模式同样不显示，只出现在宿主菜单数据里。
   */
  inSidebar: boolean;
  /** `link` 直达页面；`group` 可折叠分组（只做菜单目录）。 */
  kind: 'group' | 'link';
  /**
   * 直达项是页面的规范路径；分组是目录路由的路径（访问时重定向到组内第一页），
   * 放在 `/agentteams/group/` 下以免与规范页面路径相撞。
   */
  path: string;
  routeName: string;
  /** 组内页面，按显示顺序。 */
  sections: readonly string[];
  title: string;
}

export interface AtPageDef {
  area: NavArea;
  /** 该页消费的深链查询参数（原版 hash 上的 `?x=` 与 `<roomId>` 段）。 */
  deepLinks?: readonly string[];
  group: AtNavGroup;
  /** 关闭对应开关时从菜单隐藏；路由仍可直达（原版同）。 */
  hiddenByFlag?: 'taskBoard';
  /**
   * lucide 图标名（PascalCase），取自原版 `navItems`；两个手绘图标取最接近的
   * lucide 图标。原版侧栏的子项不带图标，只有「管理」组（设置 → 管理 的按钮）用它。
   */
  icon: string;
  /** 是否出现在侧栏（= 所属菜单的 `inSidebar`）。 */
  inSidebar: boolean;
  /** 所属菜单。 */
  menu: AtMenuId;
  /** 宿主后端菜单路由名（yudao 菜单的 `componentName`）。 */
  menuRouteName: string;
  /** 菜单里的显示名；只有 `humans` 与标题不同（原版侧栏写作「用户」）。 */
  menuTitle: string;
  /** 会话标尺的最低级别（3 管理员 / 2 团队成员 / 1 观察者）；不足则菜单隐藏。 */
  minLevel?: 1 | 2 | 3;
  /** 规范路径（完整，含 `/agentteams` 前缀）。 */
  path: string;
  /** 静态路由名。 */
  routeName: string;
  section: string;
  title: string;
  /** 薄路由页，相对 `A/src/views/`、不带 `.vue`（yudao 菜单的 `component`）。 */
  view: string;
}

/** 旧 section id 的别名路由：重定向到目标页并带查询参数。 */
export interface AtAliasDef {
  path: string;
  query: Readonly<Record<string, string>>;
  routeName: string;
  /** 旧 section id（原版 `sectionMap` 里保留的别名）。 */
  section: string;
  /** 重定向目标的 section id。 */
  target: string;
}

/** 不进菜单的页面（回放、插件注册的页面、链路追踪演示页）。 */
export interface AtHiddenRouteDef {
  id: 'plugin' | 'replay' | 'tracing-demo';
  /** 宿主后端菜单路由名（只有插件页有：宿主菜单的「管理」组里带一条隐藏项）。 */
  menuRouteName?: string;
  path: string;
  routeName: string;
  title: string;
  view: string;
}

function pascal(id: string): string {
  return id
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

type MenuSeed = Omit<AtMenuDef, 'path' | 'routeName'>;

const menuSeeds: readonly MenuSeed[] = [
  {
    icon: 'Bot',
    id: 'chat',
    inSidebar: true,
    kind: 'link',
    sections: ['chat'],
    title: '助手',
  },
  {
    icon: 'Users',
    id: 'my-teams',
    inSidebar: true,
    kind: 'link',
    sections: ['my-teams'],
    title: '我的团队',
  },
  {
    icon: 'Hammer',
    id: 'workbench',
    inSidebar: true,
    kind: 'group',
    sections: [
      'my-workbench',
      'tasks',
      'artifacts',
      'coding-runs',
      'loops',
      'tracing',
    ],
    title: '工作台',
  },
  {
    icon: 'Library',
    id: 'assets',
    inSidebar: true,
    kind: 'group',
    sections: ['models', 'tools', 'skills', 'knowledge', 'files'],
    title: '资产中心',
  },
  {
    icon: 'Users',
    id: 'members',
    inSidebar: true,
    kind: 'group',
    sections: ['team-agents', 'humans', 'managers'],
    title: '成员与团队',
  },
  // 原版侧栏没有的页面：审计、总览的入口在 设置 → 管理（顺序同那里），
  // 「成员与团队」容器页只能经链接或等级回退到达。
  {
    icon: 'Settings',
    id: 'admin',
    inSidebar: false,
    kind: 'group',
    sections: ['audit', 'overview', 'resources'],
    title: '管理',
  },
];

type PageSeed = {
  /** 规范路径去掉 `/agentteams/` 后的部分（= 原版分层 hash 路径）。 */
  hashPath: string;
} & Omit<
  AtPageDef,
  | 'inSidebar'
  | 'menu'
  | 'menuRouteName'
  | 'menuTitle'
  | 'path'
  | 'routeName'
  | 'view'
>;

/** 侧栏显示名与 `navItems` 标签不同的页面。 */
const menuTitles: Readonly<Record<string, string>> = { humans: '用户' };

const pageSeeds: readonly PageSeed[] = [
  // ── 工作台区（workbench） ──
  {
    area: 'workbench',
    group: 'mine',
    hashPath: 'workbench/me',
    icon: 'Inbox',
    section: 'my-workbench',
    title: '待你处理',
  },
  {
    area: 'workbench',
    deepLinks: ['room', 'q'],
    group: 'space',
    hashPath: 'workbench/space',
    icon: 'MessageSquare',
    section: 'chat',
    title: '助手',
  },
  {
    area: 'workbench',
    deepLinks: ['room'],
    group: 'space',
    hashPath: 'workbench/teams',
    icon: 'Users',
    section: 'my-teams',
    title: '我的团队',
  },
  {
    area: 'workbench',
    deepLinks: ['project'],
    group: 'task-center',
    hashPath: 'workbench/tasks',
    hiddenByFlag: 'taskBoard',
    icon: 'ListTodo',
    section: 'tasks',
    title: '任务看板',
  },
  {
    area: 'workbench',
    group: 'task-center',
    hashPath: 'workbench/tasks/artifacts',
    hiddenByFlag: 'taskBoard',
    icon: 'Package',
    section: 'artifacts',
    title: '产物',
  },
  {
    area: 'workbench',
    group: 'task-center',
    hashPath: 'workbench/tasks/coding-runs',
    icon: 'SquareTerminal',
    section: 'coding-runs',
    title: '编码执行',
  },
  {
    area: 'workbench',
    deepLinks: ['loop'],
    group: 'loop',
    hashPath: 'workbench/loop',
    icon: 'RefreshCcw',
    section: 'loops',
    title: '自动化',
  },
  // ── 控制台区（console） ──
  {
    area: 'console',
    deepLinks: ['tab'],
    group: 'resources',
    hashPath: 'console/resources',
    icon: 'Users',
    section: 'resources',
    title: '成员与团队',
  },
  {
    area: 'console',
    deepLinks: ['tab'],
    group: 'resources',
    hashPath: 'console/resources/team-agents',
    icon: 'Users',
    section: 'team-agents',
    title: '团队与Agent',
  },
  {
    area: 'console',
    group: 'resources',
    hashPath: 'console/resources/managers',
    icon: 'Crown',
    minLevel: 3,
    section: 'managers',
    title: 'Managers',
  },
  {
    area: 'console',
    group: 'resources',
    hashPath: 'console/resources/humans',
    icon: 'UserCheck',
    minLevel: 3,
    section: 'humans',
    title: 'Humans',
  },
  {
    area: 'console',
    group: 'resources',
    hashPath: 'console/resources/skills',
    icon: 'Sparkles',
    section: 'skills',
    title: '技能',
  },
  {
    area: 'console',
    deepLinks: ['manager', 'returnTo'],
    group: 'resources',
    hashPath: 'console/resources/models',
    icon: 'Brain',
    section: 'models',
    title: '模型',
  },
  {
    area: 'console',
    group: 'resources',
    hashPath: 'console/resources/tools',
    icon: 'Wrench',
    section: 'tools',
    title: '工具',
  },
  {
    area: 'console',
    group: 'resources',
    hashPath: 'console/resources/knowledge',
    icon: 'BookOpen',
    section: 'knowledge',
    title: '知识库',
  },
  {
    area: 'console',
    group: 'resources',
    hashPath: 'console/resources/files',
    icon: 'FolderOpen',
    minLevel: 2,
    section: 'files',
    title: '文件',
  },
  {
    area: 'console',
    deepLinks: ['entity'],
    group: 'governance',
    hashPath: 'console/governance/audit',
    icon: 'ScrollText',
    section: 'audit',
    title: '审计',
  },
  {
    area: 'console',
    group: 'governance',
    hashPath: 'console/governance/tracing',
    icon: 'Activity',
    minLevel: 1,
    section: 'tracing',
    title: 'Tracing',
  },
  {
    area: 'console',
    group: 'system',
    hashPath: 'console/system/overview',
    icon: 'LayoutDashboard',
    section: 'overview',
    title: '总览',
  },
];

function menuSeedOf(section: string): MenuSeed {
  const seed = menuSeeds.find((menu) => menu.sections.includes(section));
  if (!seed) throw new Error(`section "${section}" 不属于任何菜单`);
  return seed;
}

export const atPages: readonly AtPageDef[] = pageSeeds.map(
  ({ hashPath, ...page }) => {
    const menu = menuSeedOf(page.section);
    return {
      ...page,
      inSidebar: menu.inSidebar,
      menu: menu.id,
      menuRouteName: `AtMenu${pascal(page.section)}`,
      menuTitle: menuTitles[page.section] ?? page.title,
      path: `${AT_ROUTE_PREFIX}/${hashPath}`,
      routeName: `AgentTeams${pascal(page.section)}`,
      view: `agentteams/${page.area}/${page.group}/${page.section}/index`,
    };
  },
);

export const atAliases: readonly AtAliasDef[] = [
  {
    path: `${AT_ROUTE_PREFIX}/console/resources/workers`,
    query: { tab: 'agents' },
    routeName: 'AgentTeamsAliasWorkers',
    section: 'workers',
    target: 'team-agents',
  },
  {
    path: `${AT_ROUTE_PREFIX}/console/resources/teams`,
    query: { tab: 'teams' },
    routeName: 'AgentTeamsAliasTeams',
    section: 'teams',
    target: 'team-agents',
  },
];

export const AT_REPLAY_ROUTE_NAME = 'AgentTeamsReplay';
export const AT_PLUGIN_ROUTE_NAME = 'AgentTeamsPlugin';
export const AT_TRACING_DEMO_ROUTE_NAME = 'AgentTeamsTracingDemo';
/** 宿主后端菜单里插件页的路由名。 */
export const AT_PLUGIN_MENU_ROUTE_NAME = 'AtMenuPlugin';

/** 是不是插件页的路由（静态路由与宿主菜单路由都认）。 */
export function isPluginRouteName(name: unknown): boolean {
  return name === AT_PLUGIN_ROUTE_NAME || name === AT_PLUGIN_MENU_ROUTE_NAME;
}

export const atHiddenRoutes: readonly AtHiddenRouteDef[] = [
  {
    id: 'replay',
    path: `${AT_ROUTE_PREFIX}/replay/:id`,
    routeName: AT_REPLAY_ROUTE_NAME,
    title: '回放',
    view: 'agentteams/replay/index',
  },
  {
    id: 'plugin',
    menuRouteName: AT_PLUGIN_MENU_ROUTE_NAME,
    path: `${AT_ROUTE_PREFIX}/plugin/:routeId`,
    routeName: AT_PLUGIN_ROUTE_NAME,
    title: '插件页面',
    view: 'agentteams/plugin/index',
  },
];

/**
 * 链路追踪演示页（原版 `app/tracing-demo`）。原版只在服务端环境变量
 * `AGENTTEAMS_TRACING_DEMO=true` 时可见，否则 404；这里对应构建变量
 * `VITE_AT_TRACING_DEMO=true`，路由模块据此决定注册与否，所以不放进
 * `atHiddenRoutes`。
 */
export const atTracingDemoRoute: AtHiddenRouteDef = {
  id: 'tracing-demo',
  path: `${AT_ROUTE_PREFIX}/tracing-demo`,
  routeName: AT_TRACING_DEMO_ROUTE_NAME,
  title: '链路追踪演示',
  view: 'agentteams/tracing-demo/index',
};

/** 不套外壳、独立模式下也不套布局的路由（回放页、链路追踪演示页）。 */
export function isBareRouteName(name: unknown): boolean {
  return name === AT_REPLAY_ROUTE_NAME || name === AT_TRACING_DEMO_ROUTE_NAME;
}

const pagesBySection = new Map(atPages.map((page) => [page.section, page]));
const pagesByRouteName = new Map<string, AtPageDef>();
const pagesByPath = new Map(atPages.map((page) => [page.path, page]));
for (const page of atPages) {
  pagesByRouteName.set(page.routeName, page);
  pagesByRouteName.set(page.menuRouteName, page);
}

export function pageBySection(section: string): AtPageDef | undefined {
  return pagesBySection.get(section);
}

export const atMenus: readonly AtMenuDef[] = menuSeeds.map((menu) => {
  const page =
    menu.kind === 'link' ? pagesBySection.get(menu.sections[0] ?? '') : null;
  return {
    ...menu,
    path: page?.path ?? `${AT_ROUTE_PREFIX}/group/${menu.id}`,
    routeName: page?.routeName ?? `AgentTeamsGroup${pascal(menu.id)}`,
  };
});

/** 菜单下的页面，按显示顺序。 */
export function pagesOfMenu(menu: AtMenuId): AtPageDef[] {
  const def = atMenus.find((item) => item.id === menu);
  return (def?.sections ?? []).flatMap((section) => {
    const page = pagesBySection.get(section);
    return page ? [page] : [];
  });
}

/** 按路由名找页面；静态路由名与宿主菜单路由名都认。 */
export function pageByRouteName(name: unknown): AtPageDef | undefined {
  return typeof name === 'string' ? pagesByRouteName.get(name) : undefined;
}

/** 按规范路径找页面（末尾 `/` 忽略）。 */
export function pageByPath(path: string): AtPageDef | undefined {
  return pagesByPath.get(path.length > 1 ? path.replace(/\/+$/, '') : path);
}

interface MenuPathNode {
  children?: readonly MenuPathNode[];
  path: string;
}

/** 菜单树里有没有本模块的菜单项（规范路径或宿主后端菜单路径，嵌在宿主目录下也算）。 */
export function menusIncludeAgentTeams(
  menus: readonly MenuPathNode[],
): boolean {
  return menus.some(
    (menu) =>
      menu.path === AT_ROUTE_PREFIX ||
      menu.path.startsWith(`${AT_ROUTE_PREFIX}/`) ||
      (menu.children ? menusIncludeAgentTeams(menu.children) : false),
  );
}

export interface AtVisibilityContext {
  /** 会话等级；缺省按 3（与原版 `isNavItemVisible` 一致）。 */
  level?: null | number;
  /** `taskBoard` 开关；缺省视为开启。 */
  taskBoardVisible?: boolean;
}

/** 菜单可见性，规则同原版 `isNavItemVisible`（不含部署模式——清单里没有模式限定项）。 */
export function isPageVisible(
  page: Pick<AtPageDef, 'hiddenByFlag' | 'minLevel'>,
  context: AtVisibilityContext = {},
): boolean {
  if (page.minLevel && (context.level ?? 3) < page.minLevel) return false;
  if (
    page.hiddenByFlag === 'taskBoard' &&
    !(context.taskBoardVisible ?? true)
  ) {
    return false;
  }
  return true;
}

/** 等级不足（原版 `levelHidden`）：页面回退渲染「成员与团队」。 */
export function isLevelHidden(
  section: string,
  level: null | number | undefined,
): boolean {
  const page = pagesBySection.get(section);
  return Boolean(page?.minLevel && (level ?? 3) < page.minLevel);
}

export function visiblePages(context: AtVisibilityContext = {}): AtPageDef[] {
  return atPages.filter((page) => isPageVisible(page, context));
}

function kebab(name: string): string {
  return name.replaceAll(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

/**
 * 宿主（yudao）后端菜单的一个节点，字段与 `system_menu` 对应：
 * `type` 1 目录 / 2 菜单；子节点 `path` 是相对段，最终路径 = 父路径 + `/` + 段。
 * `at`、`note` 是给生成 SQL / 角色授权的人看的补充信息，不入库。
 */
export interface AtHostMenu {
  alwaysShow: boolean;
  at?: {
    /** 该页的规范路径（静态路由，宿主菜单存在时自动跳到菜单路由）。 */
    canonicalPath: string;
    hiddenByFlag?: 'taskBoard';
    minLevel?: 1 | 2 | 3;
    section: string;
  };
  children?: AtHostMenu[];
  /** 页面：`A/src/views/` 下的薄路由页；目录为空串。 */
  component: string;
  componentName: string;
  /** Iconify 名（`lucide:*`）；原版不带图标的项为空串。 */
  icon: string;
  keepAlive: boolean;
  name: string;
  note?: string;
  path: string;
  permission: string;
  sort: number;
  status: 0;
  type: 1 | 2;
  visible: boolean;
}

/** 宿主菜单的顶层路径前缀（与规范路径错开，避免目录路由和页面路由相撞）。 */
export const AT_HOST_MENU_PREFIX = `${AT_ROUTE_PREFIX}/menu`;

function lucide(icon: string): string {
  return `lucide:${kebab(icon)}`;
}

function hostNode(
  node: Partial<AtHostMenu> &
    Pick<AtHostMenu, 'componentName' | 'name' | 'path' | 'sort' | 'type'>,
): AtHostMenu {
  return {
    alwaysShow: false,
    component: '',
    icon: '',
    keepAlive: false,
    permission: '',
    status: 0,
    visible: true,
    ...node,
  };
}

function hostPage(
  page: AtPageDef,
  node: Pick<AtHostMenu, 'icon' | 'name' | 'path' | 'sort'>,
): AtHostMenu {
  return hostNode({
    ...node,
    at: {
      canonicalPath: page.path,
      hiddenByFlag: page.hiddenByFlag,
      minLevel: page.minLevel,
      section: page.section,
    },
    component: page.view,
    componentName: page.menuRouteName,
    type: 2,
  });
}

/**
 * 宿主后端菜单数据（纯 JSON），B/D 阶段据此生成菜单 SQL。顶层六项：两个直达
 * 菜单（助手、我的团队）、三个分组（工作台、资产中心、成员与团队），以及原版
 * 侧栏没有的「管理」组（审计、总览、成员与团队容器页，外加一条隐藏的插件页）。
 * 最终路径形如 `/agentteams/menu/chat`、`/agentteams/menu/workbench/tasks`；
 * `minLevel` 不为空的页应只授权给对应角色。
 */
export function buildHostMenus(): AtHostMenu[] {
  return atMenus.map((menu, menuIndex) => {
    const pages = pagesOfMenu(menu.id);
    const path = `${AT_HOST_MENU_PREFIX}/${menu.id}`;
    const sort = 1000 + menuIndex;
    const [first] = pages;
    if (menu.kind === 'link' && first) {
      return hostPage(first, {
        icon: lucide(menu.icon),
        name: menu.title,
        path,
        sort,
      });
    }
    const children = pages.map((page, pageIndex) =>
      hostPage(page, {
        icon: menu.inSidebar ? '' : lucide(page.icon),
        name: page.menuTitle,
        path: page.section,
        sort: pageIndex + 1,
      }),
    );
    if (!menu.inSidebar) {
      for (const route of atHiddenRoutes) {
        if (!route.menuRouteName) continue;
        children.push(
          hostNode({
            component: route.view,
            componentName: route.menuRouteName,
            name: route.title,
            path: route.path.slice(AT_ROUTE_PREFIX.length + 1),
            sort: children.length + 1,
            type: 2,
            visible: false,
          }),
        );
      }
    }
    return hostNode({
      alwaysShow: true,
      children,
      componentName: `AtMenuGroup${pascal(menu.id)}`,
      icon: lucide(menu.icon),
      name: menu.title,
      path,
      sort,
      type: 1,
      ...(menu.inSidebar
        ? {}
        : { note: '原版侧栏没有这一组，入口在 设置 → 管理' }),
    });
  });
}
