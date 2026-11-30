import type { Router, RouteRecordRaw } from 'vue-router';

import { defineComponent } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';

import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import {
  atAliases,
  atHiddenRoutes,
  atMenus,
  atPages,
  atTracingDemoRoute,
  buildHostMenus,
  isBareRouteName,
  isPageVisible,
  isPluginRouteName,
  menusIncludeAgentTeams,
  pageByPath,
  pageByRouteName,
  pageBySection,
  pagesOfMenu,
  visiblePages,
} from '@/routes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import moduleRoutes from '#/router/routes/modules/agentteams';

import {
  __resetRouterBridgeForTests,
  ACTIVE_SECTION_STORAGE_KEY,
  currentHashParams,
  effectiveSection,
  getHash,
  hashHref,
  hashToLocation,
  installRouterBridge,
  isKnownSection,
  navigateToSection,
  onHashChange,
  replayHref,
  replayLocation,
  routeToHash,
  sectionOfRoute,
  sectionPath,
  sectionToLocation,
  setHash,
  useHash,
} from './router-bridge';
import { __resetSessionForTests } from './session';

/** section → 规范路径 → 原版 hash；与原版 `SECTION_TO_HASH` 逐项对应（`files` 原版没有分层 hash）。 */
const PAGE_TABLE: ReadonlyArray<
  readonly [section: string, path: string, hash: string]
> = [
  ['my-workbench', '/agentteams/workbench/me', 'workbench/me'],
  ['chat', '/agentteams/workbench/space', 'workbench/space'],
  ['my-teams', '/agentteams/workbench/teams', 'workbench/teams'],
  ['tasks', '/agentteams/workbench/tasks', 'workbench/tasks'],
  [
    'artifacts',
    '/agentteams/workbench/tasks/artifacts',
    'workbench/tasks/artifacts',
  ],
  [
    'coding-runs',
    '/agentteams/workbench/tasks/coding-runs',
    'workbench/tasks/coding-runs',
  ],
  ['loops', '/agentteams/workbench/loop', 'workbench/loop'],
  ['resources', '/agentteams/console/resources', 'console/resources'],
  [
    'team-agents',
    '/agentteams/console/resources/team-agents',
    'console/resources/team-agents',
  ],
  [
    'managers',
    '/agentteams/console/resources/managers',
    'console/resources/managers',
  ],
  [
    'humans',
    '/agentteams/console/resources/humans',
    'console/resources/humans',
  ],
  [
    'skills',
    '/agentteams/console/resources/skills',
    'console/resources/skills',
  ],
  [
    'models',
    '/agentteams/console/resources/models',
    'console/resources/models',
  ],
  ['tools', '/agentteams/console/resources/tools', 'console/resources/tools'],
  [
    'knowledge',
    '/agentteams/console/resources/knowledge',
    'console/resources/knowledge',
  ],
  ['files', '/agentteams/console/resources/files', 'files'],
  ['audit', '/agentteams/console/governance/audit', 'console/governance/audit'],
  [
    'tracing',
    '/agentteams/console/governance/tracing',
    'console/governance/tracing',
  ],
  [
    'overview',
    '/agentteams/console/system/overview',
    'console/system/overview',
  ],
];

const TEAM_AGENTS = '/agentteams/console/resources/team-agents';

const Stub = defineComponent({ render: () => null });

/** 用真实的模块路由表建 router，只把页面组件换成空壳（不加载页面实现）。 */
function stubbed(records: readonly RouteRecordRaw[]): RouteRecordRaw[] {
  return records.map((record) => {
    const copy = { ...record } as RouteRecordRaw;
    if (copy.component) copy.component = Stub;
    if (copy.children) copy.children = stubbed(copy.children);
    return copy;
  });
}

function makeRouter(extra: RouteRecordRaw[] = []): Router {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { component: Stub, name: 'HostHome', path: '/' },
      { component: Stub, name: 'HostPage', path: '/system/user' },
      ...stubbed(moduleRoutes),
      ...extra,
    ],
  });
}

/** 等所有已排队的导航与微任务跑完（用在"不应发生导航"的断言前）。 */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function current(router: Router) {
  return router.currentRoute.value;
}

beforeEach(() => {
  __resetRouterBridgeForTests();
  __resetSessionForTests();
  useAgentTeamsStore.setState({ userLevel: 3 });
  useSectionStore.setState({ activeSection: 'overview' });
  useHitlInboxStore.setState({ pendingChatRoomId: null });
});

afterEach(() => {
  __resetRouterBridgeForTests();
  vi.restoreAllMocks();
});

const groupMenus = atMenus.filter((menu) => menu.kind === 'group');

/** 侧栏（不含「管理」组）在给定等级 / 开关下的 [菜单, [可见子项显示名]]。 */
function sidebarTree(
  context: Parameters<typeof isPageVisible>[1],
): Array<[string, string[]]> {
  return atMenus
    .filter((menu) => menu.inSidebar)
    .map((menu) => [
      menu.title,
      pagesOfMenu(menu.id)
        .filter((page) => isPageVisible(page, context))
        .map((page) => page.menuTitle),
    ]);
}

describe('页面清单', () => {
  it('覆盖原版全部 section，路径 = /agentteams + 原版分层 hash', () => {
    expect(atPages.map((page) => [page.section, page.path])).toEqual(
      PAGE_TABLE.map(([section, path]) => [section, path]),
    );
  });

  it('路径、路由名、section 都不重复', () => {
    for (const key of [
      'path',
      'routeName',
      'menuRouteName',
      'section',
    ] as const) {
      const values = atPages.map((page) => page[key]);
      expect(new Set(values).size).toBe(values.length);
    }
    const names = [
      ...groupMenus.map((menu) => menu.routeName),
      ...atPages.flatMap((page) => [page.routeName, page.menuRouteName]),
      ...atAliases.map((alias) => alias.routeName),
      ...[...atHiddenRoutes, atTracingDemoRoute].flatMap((route) => [
        route.routeName,
        ...(route.menuRouteName ? [route.menuRouteName] : []),
      ]),
    ];
    expect(new Set(names).size).toBe(names.length);
  });

  it('目录路由的路径不与页面路径相撞', () => {
    const pagePaths = new Set(atPages.map((page) => page.path));
    expect(groupMenus.map((menu) => menu.path)).toEqual([
      '/agentteams/group/workbench',
      '/agentteams/group/assets',
      '/agentteams/group/members',
      '/agentteams/group/admin',
    ]);
    for (const dir of groupMenus) {
      expect(pagePaths.has(dir.path)).toBe(false);
    }
  });

  it('菜单树同原版侧栏：两个直达项 + 三个分组，另有不进侧栏的「管理」组', () => {
    expect(
      atMenus.map((menu) => [menu.title, menu.icon, menu.kind, menu.inSidebar]),
    ).toEqual([
      ['助手', 'Bot', 'link', true],
      ['我的团队', 'Users', 'link', true],
      ['工作台', 'Hammer', 'group', true],
      ['资产中心', 'Library', 'group', true],
      ['成员与团队', 'Users', 'group', true],
      ['管理', 'Settings', 'group', false],
    ]);
    expect(sidebarTree({})).toEqual([
      ['助手', ['助手']],
      ['我的团队', ['我的团队']],
      [
        '工作台',
        ['待你处理', '任务看板', '产物', '编码执行', '自动化', 'Tracing'],
      ],
      ['资产中心', ['模型', '工具', '技能', '知识库', '文件']],
      ['成员与团队', ['团队与Agent', '用户', 'Managers']],
    ]);
    expect(pagesOfMenu('admin').map((page) => page.title)).toEqual([
      '审计',
      '总览',
      '成员与团队',
    ]);
  });

  it('直达项就是页面本身，路径与路由名取页面的', () => {
    for (const menu of atMenus.filter((item) => item.kind === 'link')) {
      const [page] = pagesOfMenu(menu.id);
      expect(menu.sections).toHaveLength(1);
      expect(menu.path).toBe(page?.path);
      expect(menu.routeName).toBe(page?.routeName);
    }
  });

  it('每个页面恰好属于一个菜单；不进侧栏的只有审计、总览、成员与团队容器页', () => {
    const listed = atMenus.flatMap((menu) => menu.sections);
    const byName = (x: string, y: string) => x.localeCompare(y);
    expect(listed.toSorted(byName)).toEqual(
      atPages.map((page) => page.section).toSorted(byName),
    );
    for (const page of atPages) {
      const menu = atMenus.find((item) => item.id === page.menu);
      expect(menu?.sections).toContain(page.section);
      expect(page.inSidebar).toBe(menu?.inSidebar);
    }
    expect(
      atPages.filter((page) => !page.inSidebar).map((page) => page.section),
    ).toEqual(['resources', 'audit', 'overview']);
  });

  it('菜单显示名只有 humans 与标题不同（侧栏写作「用户」）', () => {
    expect(
      atPages
        .filter((page) => page.menuTitle !== page.title)
        .map((page) => [page.section, page.title, page.menuTitle]),
    ).toEqual([['humans', 'Humans', '用户']]);
  });

  it('侧栏可见项：level 3 / 2 / 1 与任务看板开关', () => {
    const group = (context: Parameters<typeof sidebarTree>[0], title: string) =>
      sidebarTree(context).find(([name]) => name === title)?.[1];

    expect(sidebarTree({ level: 3 })).toEqual(sidebarTree({}));
    expect(sidebarTree({ level: null })).toEqual(sidebarTree({}));

    expect(group({ level: 2 }, '成员与团队')).toEqual(['团队与Agent']);
    expect(group({ level: 2 }, '资产中心')).toEqual([
      '模型',
      '工具',
      '技能',
      '知识库',
      '文件',
    ]);
    expect(group({ level: 2 }, '工作台')).toEqual(group({}, '工作台'));

    expect(group({ level: 1 }, '成员与团队')).toEqual(['团队与Agent']);
    expect(group({ level: 1 }, '资产中心')).toEqual([
      '模型',
      '工具',
      '技能',
      '知识库',
    ]);
    expect(group({ level: 1 }, '工作台')).toContain('Tracing');
    expect(sidebarTree({ level: 1 }).map(([name]) => name)).toEqual([
      '助手',
      '我的团队',
      '工作台',
      '资产中心',
      '成员与团队',
    ]);

    expect(group({ taskBoardVisible: false }, '工作台')).toEqual([
      '待你处理',
      '编码执行',
      '自动化',
      'Tracing',
    ]);
  });

  it('查找函数', () => {
    expect(pageBySection('chat')?.path).toBe('/agentteams/workbench/space');
    expect(pageByRouteName('AgentTeamsChat')?.section).toBe('chat');
    expect(pageByRouteName('AtMenuChat')?.section).toBe('chat');
    expect(pageByRouteName(Symbol('x'))).toBeUndefined();
    expect(pageByPath('/agentteams/workbench/space/')?.section).toBe('chat');
    expect(pageByPath('/agentteams')).toBeUndefined();
  });

  it('菜单可见性：minLevel 与 taskBoard 开关，级别未知按 3', () => {
    const titles = (context: Parameters<typeof visiblePages>[0]) =>
      visiblePages(context).map((page) => page.section);

    expect(titles({})).toHaveLength(atPages.length);
    expect(titles({ level: null })).toHaveLength(atPages.length);

    const level2 = titles({ level: 2 });
    expect(level2).not.toContain('managers');
    expect(level2).not.toContain('humans');
    expect(level2).toContain('files');
    expect(level2).toContain('tracing');

    const level1 = titles({ level: 1 });
    expect(level1).not.toContain('files');
    expect(level1).toContain('tracing');
    expect(titles({ level: 0 })).not.toContain('tracing');

    const noBoard = titles({ taskBoardVisible: false });
    expect(noBoard).not.toContain('tasks');
    expect(noBoard).not.toContain('artifacts');
    expect(noBoard).toContain('coding-runs');

    expect(isPageVisible({ minLevel: 3 }, { level: 3 })).toBe(true);
    expect(isPageVisible({ hiddenByFlag: 'taskBoard' })).toBe(true);
  });

  it('宿主菜单数据：直达项 + 分组两级，另有「管理」组', () => {
    const menus = buildHostMenus();
    expect(
      menus.map((menu) => [menu.name, menu.type, menu.path, menu.icon]),
    ).toEqual([
      ['助手', 2, '/agentteams/menu/chat', 'lucide:bot'],
      ['我的团队', 2, '/agentteams/menu/my-teams', 'lucide:users'],
      ['工作台', 1, '/agentteams/menu/workbench', 'lucide:hammer'],
      ['资产中心', 1, '/agentteams/menu/assets', 'lucide:library'],
      ['成员与团队', 1, '/agentteams/menu/members', 'lucide:users'],
      ['管理', 1, '/agentteams/menu/admin', 'lucide:settings'],
    ]);
    expect(
      menus.map((menu) => menu.children?.map((child) => child.name)),
    ).toEqual([
      undefined,
      undefined,
      ['待你处理', '任务看板', '产物', '编码执行', '自动化', 'Tracing'],
      ['模型', '工具', '技能', '知识库', '文件'],
      ['团队与Agent', '用户', 'Managers'],
      ['审计', '总览', '成员与团队', '插件页面'],
    ]);
    expect(menus.map((menu) => menu.sort)).toEqual([
      1000, 1001, 1002, 1003, 1004, 1005,
    ]);
    expect(menus.map((menu) => Boolean(menu.note))).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
    expect(menus.at(-1)?.note).toContain('设置 → 管理');

    const pageNodes = menus.flatMap((menu) =>
      [menu, ...(menu.children ?? [])].filter((node) => node.at),
    );
    expect(pageNodes.map((node) => node.at?.section).toSorted()).toEqual(
      atPages.map((page) => page.section).toSorted(),
    );
    for (const node of pageNodes) {
      const page = pageBySection(node.at?.section ?? '');
      expect(node.type).toBe(2);
      expect(node.visible).toBe(true);
      expect(node.component).toBe(page?.view);
      expect(node.componentName).toBe(page?.menuRouteName);
      expect(node.at?.canonicalPath).toBe(page?.path);
      expect(node.at?.minLevel).toBe(page?.minLevel);
      expect(node.at?.hiddenByFlag).toBe(page?.hiddenByFlag);
    }
    for (const dir of menus.filter((menu) => menu.type === 1)) {
      expect(dir.component).toBe('');
      expect(dir.componentName).toMatch(/^AtMenuGroup[A-Z]/);
      expect(dir.children?.map((child) => child.sort)).toEqual(
        dir.children?.map((_, index) => index + 1),
      );
    }
  });

  it('宿主菜单数据：子项路径是相对段，图标只给一级菜单与「管理」组', () => {
    const menus = buildHostMenus();
    const byId = (id: string) =>
      menus.find((menu) => menu.path === `/agentteams/menu/${id}`);
    const workbench = byId('workbench');
    const assets = byId('assets');
    const members = byId('members');
    const admin = byId('admin');
    expect(workbench?.children?.map((child) => child.path)).toEqual([
      'my-workbench',
      'tasks',
      'artifacts',
      'coding-runs',
      'loops',
      'tracing',
    ]);
    for (const dir of [workbench, assets, members]) {
      expect(dir?.children?.map((child) => child.icon)).toEqual(
        dir?.children?.map(() => ''),
      );
    }
    expect(admin?.children?.map((child) => [child.path, child.icon])).toEqual([
      ['audit', 'lucide:scroll-text'],
      ['overview', 'lucide:layout-dashboard'],
      ['resources', 'lucide:users'],
      ['plugin/:routeId', ''],
    ]);
  });

  it('宿主菜单数据：插件页是「管理」组里的隐藏项', () => {
    const plugin = buildHostMenus().at(-1)?.children?.at(-1);
    expect(plugin).toMatchObject({
      component: 'agentteams/plugin/index',
      componentName: 'AtMenuPlugin',
      type: 2,
      visible: false,
    });
    expect(plugin?.at).toBeUndefined();
    expect(isPluginRouteName('AtMenuPlugin')).toBe(true);
    expect(isPluginRouteName('AgentTeamsPlugin')).toBe(true);
    expect(isPluginRouteName('AgentTeamsReplay')).toBe(false);
    expect(isPluginRouteName(undefined)).toBe(false);
  });

  it('宿主菜单数据是纯 JSON', () => {
    const menus = buildHostMenus();
    expect(JSON.parse(JSON.stringify(menus))).toEqual(menus);
  });
});

describe('模块路由表', () => {
  function flatten(records: readonly RouteRecordRaw[]): RouteRecordRaw[] {
    return records.flatMap((record) => [
      record,
      ...flatten(record.children ?? []),
    ]);
  }

  /** 路由表里的菜单树：[标题, 子项标题[]]，直达项没有子项。 */
  function menuTree(
    records: readonly RouteRecordRaw[],
  ): Array<[unknown, undefined | unknown[]]> {
    return records
      .filter((route) => !route.meta?.hideInMenu)
      .toSorted((a, b) => (a.meta?.order ?? 999) - (b.meta?.order ?? 999))
      .map((route) => [
        route.meta?.title,
        route.children
          ?.toSorted((a, b) => (a.meta?.order ?? 999) - (b.meta?.order ?? 999))
          .map((child) => child.meta?.title),
      ]);
  }

  async function withEnv<T>(
    env: Record<string, string>,
    run: (records: RouteRecordRaw[]) => Promise<T> | T,
  ): Promise<T> {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    vi.resetModules();
    try {
      const { default: records } =
        await import('#/router/routes/modules/agentteams');
      return await run(records);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  }

  const SIDEBAR = [
    ['助手', undefined],
    ['我的团队', undefined],
    [
      '工作台',
      ['待你处理', '任务看板', '产物', '编码执行', '自动化', 'Tracing'],
    ],
    ['资产中心', ['模型', '工具', '技能', '知识库', '文件']],
    ['成员与团队', ['团队与Agent', '用户', 'Managers']],
  ];

  it('分组目录与页面：结构、标题、顺序同原版侧栏', () => {
    const groups = moduleRoutes.filter((route) =>
      groupMenus.some((menu) => menu.routeName === route.name),
    );
    expect(
      groups.map((group) => [
        group.meta?.title,
        (group.children ?? []).map((page) => page.meta?.title),
      ]),
    ).toEqual(SIDEBAR.filter(([, children]) => children));
    for (const group of groups) {
      expect(group.component).toBeUndefined();
      expect(group.meta?.icon).toBeTruthy();
      expect(group.redirect).toBe(group.children?.[0]?.path);
      // 原版侧栏的子项不带图标。
      for (const child of group.children ?? []) {
        expect(child.meta?.icon).toBeUndefined();
      }
    }
  });

  it('每个页面一条路由，路径与路由名取自清单', () => {
    const all = flatten(moduleRoutes);
    for (const page of atPages) {
      const records = all.filter((route) => route.name === page.routeName);
      expect(records).toHaveLength(1);
      expect(records[0]?.path).toBe(page.path);
      expect(records[0]?.component).toBeTypeOf('function');
    }
    for (const hidden of atHiddenRoutes) {
      const record = all.find((route) => route.name === hidden.routeName);
      expect(record?.path).toBe(hidden.path);
      expect(record?.meta?.hideInMenu).toBe(true);
    }
  });

  it('直达项是带图标的顶层页面路由', () => {
    const chat = moduleRoutes.find((route) => route.name === 'AgentTeamsChat');
    const teams = moduleRoutes.find(
      (route) => route.name === 'AgentTeamsMyTeams',
    );
    expect(chat?.meta?.title).toBe('助手');
    expect(teams?.meta?.title).toBe('我的团队');
    expect(chat?.meta?.icon).toBeTruthy();
    expect(teams?.meta?.icon).toBeTruthy();
    expect(chat?.meta?.order).toBeLessThan(teams?.meta?.order ?? 0);
  });

  it('不进侧栏的页面是隐藏的顶层路由（面包屑只有页面自己）', () => {
    for (const section of ['audit', 'overview', 'resources']) {
      const page = pageBySection(section);
      const record = moduleRoutes.find(
        (route) => route.name === page?.routeName,
      );
      expect(record?.path).toBe(page?.path);
      expect(record?.meta?.hideInMenu).toBe(true);
      expect(record?.meta?.title).toBe(page?.title);
    }
    expect(
      moduleRoutes.some((route) => route.name === 'AgentTeamsGroupAdmin'),
    ).toBe(false);
  });

  it('缺省（宿主）模式：整套路由都不进菜单，也没有模块内兜底路由', () => {
    expect(menuTree(moduleRoutes)).toEqual([]);
    expect(
      moduleRoutes.some((route) => route.name === 'AgentTeamsFallback'),
    ).toBe(false);
  });

  it('独立模式：侧栏就是原版五项，没有「管理」组；未知地址回到助手', async () => {
    await withEnv({ VITE_AT_STANDALONE: 'true' }, async (records) => {
      expect(menuTree(records)).toEqual(SIDEBAR);
      expect(
        records.some((route) => route.name === 'AgentTeamsGroupAdmin'),
      ).toBe(false);
      const router = createRouter({
        history: createMemoryHistory(),
        routes: stubbed(records),
      });
      await router.push('/agentteams/no/such/page');
      expect(current(router).path).toBe('/agentteams/workbench/space');
      // 不进侧栏的页面照常可达，匹配链上只有它自己。
      for (const section of ['audit', 'overview', 'resources']) {
        const page = pageBySection(section);
        await router.push(page?.path ?? '');
        expect(current(router).name).toBe(page?.routeName);
        expect(current(router).matched).toHaveLength(1);
      }
    });
  });

  it('链路追踪演示页：缺省不注册（原版未开演示开关时 404）', () => {
    expect(
      flatten(moduleRoutes).some(
        (route) => route.name === atTracingDemoRoute.routeName,
      ),
    ).toBe(false);
    expect(
      JSON.stringify(buildHostMenus()).includes(atTracingDemoRoute.view),
    ).toBe(false);
  });

  it('链路追踪演示页：VITE_AT_TRACING_DEMO=true 时注册为不进菜单的独立路由', async () => {
    await withEnv(
      { VITE_AT_STANDALONE: 'true', VITE_AT_TRACING_DEMO: 'true' },
      async (records) => {
        const record = records.find(
          (route) => route.name === atTracingDemoRoute.routeName,
        );
        expect(record?.path).toBe('/agentteams/tracing-demo');
        expect(record?.meta?.hideInMenu).toBe(true);
        expect(record?.component).toBeTypeOf('function');
        expect(menuTree(records)).toEqual(SIDEBAR);
        const router = createRouter({
          history: createMemoryHistory(),
          routes: stubbed(records),
        });
        // 不被独立模式的兜底路由抢走。
        await router.push('/agentteams/tracing-demo');
        expect(current(router).name).toBe(atTracingDemoRoute.routeName);
        expect(isBareRouteName(current(router).name)).toBe(true);
      },
    );
  });

  it('不套布局的路由只有回放页和链路追踪演示页', () => {
    expect(isBareRouteName('AgentTeamsReplay')).toBe(true);
    expect(isBareRouteName(atTracingDemoRoute.routeName)).toBe(true);
    for (const page of atPages) {
      expect(isBareRouteName(page.routeName)).toBe(false);
    }
    expect(isBareRouteName(undefined)).toBe(false);
  });

  it('宿主静态菜单（VITE_AT_STATIC_MENU）：五项之外多一组「管理」', async () => {
    await withEnv({ VITE_AT_STATIC_MENU: 'true' }, async (records) => {
      expect(menuTree(records)).toEqual([
        ...SIDEBAR,
        ['管理', ['审计', '总览', '成员与团队']],
      ]);
      const admin = records.find(
        (route) => route.name === 'AgentTeamsGroupAdmin',
      );
      for (const child of admin?.children ?? []) {
        expect(child.meta?.icon).toBeTruthy();
      }
      expect(records.some((route) => route.name === 'AgentTeamsFallback')).toBe(
        false,
      );
      const router = createRouter({
        history: createMemoryHistory(),
        routes: stubbed(records),
      });
      await router.push('/agentteams/group/admin');
      expect(current(router).path).toBe('/agentteams/console/governance/audit');
      expect(current(router).matched.map((match) => match.meta.title)).toEqual([
        '管理',
        '审计',
      ]);
    });
  });

  it('匹配链（面包屑）跟菜单树走，不跟路径层级走', async () => {
    const router = makeRouter();
    const cases: Array<[path: string, titles: string[]]> = [
      ['/agentteams/workbench/space', ['助手']],
      ['/agentteams/workbench/teams', ['我的团队']],
      ['/agentteams/workbench/me', ['工作台', '待你处理']],
      ['/agentteams/workbench/tasks/artifacts', ['工作台', '产物']],
      ['/agentteams/console/governance/tracing', ['工作台', 'Tracing']],
      ['/agentteams/console/resources/files', ['资产中心', '文件']],
      ['/agentteams/console/resources/skills', ['资产中心', '技能']],
      ['/agentteams/console/resources/humans', ['成员与团队', '用户']],
      [
        '/agentteams/console/resources/team-agents',
        ['成员与团队', '团队与Agent'],
      ],
      ['/agentteams/console/resources', ['成员与团队']],
      ['/agentteams/console/governance/audit', ['审计']],
      ['/agentteams/console/system/overview', ['总览']],
    ];
    for (const [path, titles] of cases) {
      await router.push(path);
      expect(current(router).path).toBe(path);
      expect(current(router).matched.map((match) => match.meta.title)).toEqual(
        titles,
      );
    }
  });

  it('入口与目录地址重定向到页面', async () => {
    const router = makeRouter();
    const cases: Array<[from: string, to: string]> = [
      ['/agentteams', '/agentteams/workbench/space'],
      ['/agentteams/group/workbench', '/agentteams/workbench/me'],
      ['/agentteams/group/assets', '/agentteams/console/resources/models'],
      [
        '/agentteams/group/members',
        '/agentteams/console/resources/team-agents',
      ],
    ];
    for (const [from, to] of cases) {
      await router.push(from);
      expect(current(router).path).toBe(to);
    }
  });

  it('别名路由重定向到「团队与Agent」并带页签，保留其它查询参数', async () => {
    const router = makeRouter();
    await router.push('/agentteams/console/resources/workers');
    expect(current(router).path).toBe(TEAM_AGENTS);
    expect(current(router).query).toEqual({ tab: 'agents' });

    await router.push('/agentteams/console/resources/teams?x=1');
    expect(current(router).path).toBe(TEAM_AGENTS);
    expect(current(router).query).toEqual({ tab: 'teams', x: '1' });
  });
});

describe('section ↔ 路径 ↔ 虚拟 hash', () => {
  it.each(PAGE_TABLE)('%s ↔ %s ↔ #%s', (section, path, hash) => {
    const page = pageBySection(section);
    expect(sectionToLocation(section)).toEqual({ path, query: {} });
    expect(sectionPath(section)).toBe(path);
    expect(sectionOfRoute({ path })).toBe(section);
    expect(sectionOfRoute({ path: `${path}/` })).toBe(section);
    expect(sectionOfRoute({ name: page?.routeName, path: '/x' })).toBe(section);
    expect(sectionOfRoute({ name: page?.menuRouteName, path: '/x' })).toBe(
      section,
    );
    expect(routeToHash({ path })).toBe(hash);
    expect(hashToLocation(hash)).toEqual({ path, query: {} });
    expect(hashToLocation(`#${hash}`)).toEqual({ path, query: {} });
    expect(isKnownSection(section)).toBe(true);
  });

  it.each(PAGE_TABLE)('扁平写法 #%s 也能解析', (section, path) => {
    expect(hashToLocation(section)).toEqual({ path, query: {} });
  });

  it('`console/resources/files` 给文件页（原版没有这条 hash）', () => {
    expect(hashToLocation('console/resources/files')).toEqual({
      path: '/agentteams/console/resources/files',
      query: {},
    });
  });

  it('旧的扁平 hash（原版 LEGACY_HASH_TO_SECTION）', () => {
    expect(hashToLocation('projects')).toEqual({
      path: '/agentteams/workbench/tasks',
      query: {},
    });
    expect(hashToLocation('workers')).toEqual({
      path: TEAM_AGENTS,
      query: { tab: 'agents' },
    });
    expect(hashToLocation('teams')).toEqual({
      path: TEAM_AGENTS,
      query: { tab: 'teams' },
    });
  });

  it('扁平写法可带查询参数', () => {
    expect(hashToLocation('loops?loop=L1')).toEqual({
      path: '/agentteams/workbench/loop',
      query: { loop: 'L1' },
    });
    expect(hashToLocation('workers?x=1')).toEqual({
      path: TEAM_AGENTS,
      query: { tab: 'agents', x: '1' },
    });
  });

  it('解析不了的返回 null', () => {
    for (const hash of [
      '',
      '#',
      'nope',
      'workbench',
      'workbench/unknown',
      'console/system',
      'console/resources/nope',
      'workbench/space/%E0%A4%A',
    ]) {
      expect(hashToLocation(hash)).toBeNull();
    }
    expect(sectionToLocation('nope')).toBeNull();
    expect(sectionPath('nope')).toBeNull();
    expect(isKnownSection('nope')).toBe(false);
  });

  it('不是本模块 section 的路由', () => {
    expect(sectionOfRoute({ path: '/system/user' })).toBeNull();
    expect(sectionOfRoute({ path: '/agentteams' })).toBeNull();
    expect(
      sectionOfRoute({
        name: 'AgentTeamsReplay',
        params: { id: 'r1' },
        path: '/agentteams/replay/r1',
      }),
    ).toBeNull();
    expect(routeToHash({ path: '/system/user' })).toBe('');
  });
});

describe('别名 section', () => {
  it.each([
    ['workers', 'agents'],
    ['teams', 'teams'],
  ])('%s → 团队与Agent ?tab=%s', (section, tab) => {
    expect(sectionToLocation(section)).toEqual({
      path: TEAM_AGENTS,
      query: { tab },
    });
    expect(sectionPath(section)).toBe(TEAM_AGENTS);
    expect(hashToLocation(`console/resources/${section}`)).toEqual({
      path: TEAM_AGENTS,
      query: { tab },
    });
  });

  it('显式给了页签时不被别名覆盖', () => {
    expect(sectionToLocation('workers', { query: { tab: 'teams' } })).toEqual({
      path: TEAM_AGENTS,
      query: { tab: 'teams' },
    });
    expect(hashToLocation('console/resources/teams?tab=agents')).toEqual({
      path: TEAM_AGENTS,
      query: { tab: 'agents' },
    });
  });

  it('清单里的别名路由都指向存在的页面', () => {
    for (const alias of atAliases) {
      expect(pageBySection(alias.target)).toBeDefined();
      expect(pageBySection(alias.section)).toBeUndefined();
    }
  });
});

describe('深链', () => {
  it('助手 / 我的团队的房间段 ↔ ?room=', () => {
    expect(hashToLocation('workbench/space/!abc:hs.example?q=hi')).toEqual({
      path: '/agentteams/workbench/space',
      query: { q: 'hi', room: '!abc:hs.example' },
    });
    expect(hashToLocation('workbench/teams/!t:hs.example')).toEqual({
      path: '/agentteams/workbench/teams',
      query: { room: '!t:hs.example' },
    });
    expect(
      routeToHash({
        path: '/agentteams/workbench/space',
        query: { q: 'hi', room: '!abc:hs.example' },
      }),
    ).toBe('workbench/space/!abc:hs.example?q=hi');
    expect(
      routeToHash({
        path: '/agentteams/workbench/teams',
        query: { room: '!t:hs.example' },
      }),
    ).toBe('workbench/teams/!t:hs.example');
  });

  it('房间 id 含分隔符时转义，解析侧解码', () => {
    const hash = routeToHash({
      path: '/agentteams/workbench/space',
      query: { room: 'a/b?c' },
    });
    expect(hash).toBe('workbench/space/a%2Fb%3Fc');
    expect(hashToLocation(hash)).toEqual({
      path: '/agentteams/workbench/space',
      query: { room: 'a/b?c' },
    });
  });

  it('sectionToLocation 的 roomId 只给会话页', () => {
    expect(sectionToLocation('chat', { roomId: '!r:hs' })).toEqual({
      path: '/agentteams/workbench/space',
      query: { room: '!r:hs' },
    });
    expect(sectionToLocation('tasks', { roomId: '!r:hs' })).toEqual({
      path: '/agentteams/workbench/tasks',
      query: {},
    });
  });

  it.each([
    [
      'workbench/tasks?project=P1',
      '/agentteams/workbench/tasks',
      { project: 'P1' },
    ],
    ['workbench/loop?loop=L1', '/agentteams/workbench/loop', { loop: 'L1' }],
    [
      'console/governance/audit?entity=worker',
      '/agentteams/console/governance/audit',
      { entity: 'worker' },
    ],
    [
      'console/resources/team-agents?tab=agents',
      TEAM_AGENTS,
      { tab: 'agents' },
    ],
    [
      'console/resources/models?manager=m1&returnTo=chat',
      '/agentteams/console/resources/models',
      { manager: 'm1', returnTo: 'chat' },
    ],
  ])('#%s', (hash, path, query) => {
    expect(hashToLocation(hash)).toEqual({ path, query });
    expect(routeToHash({ path, query })).toBe(hash);
  });

  it('成员与团队的页签写成第三段（原版 resourceHash）', () => {
    expect(
      routeToHash({
        path: '/agentteams/console/resources',
        query: { tab: 'humans' },
      }),
    ).toBe('console/resources/humans');
    // 不是资源页签的 tab 留在查询里。
    expect(
      routeToHash({
        path: '/agentteams/console/resources',
        query: { tab: 'nope' },
      }),
    ).toBe('console/resources?tab=nope');
  });

  it('多值参数保留', () => {
    expect(
      sectionToLocation('tasks', { query: new URLSearchParams('a=1&a=2') }),
    ).toEqual({
      path: '/agentteams/workbench/tasks',
      query: { a: ['1', '2'] },
    });
    expect(
      routeToHash({
        path: '/agentteams/workbench/tasks',
        query: { a: ['1', '2'] },
      }),
    ).toBe('workbench/tasks?a=1&a=2');
  });

  it('入口鉴权门的弹回参数不算深链', () => {
    expect(
      routeToHash({
        path: '/agentteams/workbench/space',
        query: { from: 'data401', q: 'x', reason: 'unauthorized', setup: '1' },
      }),
    ).toBe('workbench/space?q=x');
  });
});

describe('插件页面', () => {
  const SECTION = 'plugin-route:acme/board';

  it('section ↔ 路由 ↔ hash', () => {
    const location = {
      name: 'AgentTeamsPlugin',
      params: { routeId: 'board' },
      query: { plugin: 'acme' },
    };
    expect(sectionToLocation(SECTION)).toEqual(location);
    expect(hashToLocation(SECTION)).toEqual(location);
    expect(isKnownSection(SECTION)).toBe(true);

    const route = { ...location, path: '/agentteams/plugin/board' };
    expect(sectionOfRoute(route)).toBe(SECTION);
    expect(routeToHash(route)).toBe(SECTION);
  });

  it('缺插件 id 或格式不对时解析不了', () => {
    expect(
      sectionOfRoute({
        name: 'AgentTeamsPlugin',
        params: { routeId: 'board' },
        path: '/agentteams/plugin/board',
      }),
    ).toBeNull();
    expect(sectionToLocation('plugin-route:acme')).toBeNull();
    expect(hashToLocation('plugin-route:acme')).toBeNull();
  });
});

describe('effectiveSection（等级不足回到成员与团队）', () => {
  it.each([
    ['managers', 3, 'managers'],
    ['managers', 2, 'resources'],
    ['humans', 2, 'resources'],
    ['files', 2, 'files'],
    ['files', 1, 'resources'],
    ['tracing', 1, 'tracing'],
    ['tracing', 0, 'resources'],
    ['chat', 0, 'chat'],
    ['managers', null, 'managers'],
    ['managers', undefined, 'managers'],
    ['nope', 1, 'nope'],
  ])('%s @ level %s → %s', (section, level, expected) => {
    expect(effectiveSection(section, level)).toBe(expected);
  });
});

describe('回放页', () => {
  it('replayLocation', () => {
    expect(replayLocation('r1')).toEqual({
      name: 'AgentTeamsReplay',
      params: { id: 'r1' },
      query: {},
    });
    expect(replayLocation('r1', '$ev')).toEqual({
      name: 'AgentTeamsReplay',
      params: { id: 'r1' },
      query: { eventId: '$ev' },
    });
  });

  it('replayHref：未安装路由桥时按规范路径拼', () => {
    expect(replayHref('r 1')).toBe('/agentteams/replay/r%201');
    expect(replayHref('r1', '$ev')).toBe('/agentteams/replay/r1?eventId=%24ev');
  });

  it('replayHref：安装后由 router 解析', async () => {
    const router = makeRouter();
    installRouterBridge(router);
    await router.push('/agentteams/workbench/space');
    expect(replayHref('r1', 'e1')).toBe('/agentteams/replay/r1?eventId=e1');
  });
});

describe('未安装路由桥', () => {
  it('虚拟 hash 为空，setHash / navigateToSection 不动', () => {
    expect(getHash()).toBe('');
    expect(useHash().value).toBe('');
    expect(currentHashParams()).toBeNull();
    expect(() => setHash('#workbench/tasks')).not.toThrow();
    expect(() => navigateToSection('tasks')).not.toThrow();
  });

  it('hashHref 给规范路径', () => {
    expect(hashHref('#workbench/tasks?project=P1')).toBe(
      '/agentteams/workbench/tasks?project=P1',
    );
    expect(hashHref('#console/resources/workers')).toBe(
      `${TEAM_AGENTS}?tab=agents`,
    );
    expect(hashHref('#nope')).toBeNull();
    expect(hashHref('plugin-route:acme/board')).toBeNull();
  });
});

describe('路由 → store', () => {
  it('导航后 store、虚拟 hash、localStorage 同步', async () => {
    const router = makeRouter();
    installRouterBridge(router);
    const hash = useHash();

    await router.push('/agentteams/workbench/tasks?project=P1');

    expect(useSectionStore.getState().activeSection).toBe('tasks');
    expect(getHash()).toBe('#workbench/tasks?project=P1');
    expect(hash.value).toBe('#workbench/tasks?project=P1');
    expect(currentHashParams()?.get('project')).toBe('P1');
    expect(localStorage.getItem(ACTIVE_SECTION_STORAGE_KEY)).toBe('tasks');
    // 留在同一页：查询参数保留，没有二次导航。
    await settle();
    expect(current(router).fullPath).toBe(
      '/agentteams/workbench/tasks?project=P1',
    );
  });

  it.each(PAGE_TABLE)('直达 %s', async (section, path, hash) => {
    const router = makeRouter();
    installRouterBridge(router);
    await router.push(path);
    await settle();
    expect(useSectionStore.getState().activeSection).toBe(section);
    expect(current(router).path).toBe(path);
    expect(getHash()).toBe(`#${hash}`);
  });

  it('房间深链：写进 pendingChatRoomId，随后从地址栏去掉，其它参数保留', async () => {
    const router = makeRouter();
    installRouterBridge(router);

    await router.push('/agentteams/workbench/space?room=!abc:hs.example&q=hi');

    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe(
      '!abc:hs.example',
    );
    expect(useSectionStore.getState().activeSection).toBe('chat');
    await vi.waitFor(() => {
      expect(current(router).query).toEqual({ q: 'hi' });
    });
    expect(current(router).path).toBe('/agentteams/workbench/space');
  });

  it('我的团队的房间深链同样消费', async () => {
    const router = makeRouter();
    installRouterBridge(router);
    await router.push('/agentteams/workbench/teams?room=!t:hs.example');
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe(
      '!t:hs.example',
    );
    expect(useSectionStore.getState().activeSection).toBe('my-teams');
    await vi.waitFor(() => {
      expect(current(router).query).toEqual({});
    });
  });

  it('非会话页的 ?room= 不写入', async () => {
    const router = makeRouter();
    installRouterBridge(router);
    await router.push('/agentteams/workbench/tasks?room=!x:hs');
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
  });

  it('别名地址落到团队与Agent', async () => {
    const router = makeRouter();
    installRouterBridge(router);
    await router.push('/agentteams/console/resources/workers');
    await settle();
    expect(useSectionStore.getState().activeSection).toBe('team-agents');
    expect(current(router).path).toBe(TEAM_AGENTS);
    expect(current(router).query).toEqual({ tab: 'agents' });
    expect(getHash()).toBe('#console/resources/team-agents?tab=agents');
  });

  it('插件路由', async () => {
    const router = makeRouter();
    installRouterBridge(router);
    await router.push('/agentteams/plugin/board?plugin=acme');
    await settle();
    expect(useSectionStore.getState().activeSection).toBe(
      'plugin-route:acme/board',
    );
    expect(getHash()).toBe('#plugin-route:acme/board');
    expect(current(router).name).toBe('AgentTeamsPlugin');
  });

  it('宿主页面与回放页不改 store，虚拟 hash 为空', async () => {
    const router = makeRouter();
    installRouterBridge(router);
    await router.push('/agentteams/workbench/tasks');
    await router.push('/system/user');
    expect(useSectionStore.getState().activeSection).toBe('tasks');
    expect(getHash()).toBe('');
    expect(useHash().value).toBe('');

    await router.push('/agentteams/replay/r1?eventId=e1');
    expect(useSectionStore.getState().activeSection).toBe('tasks');
    expect(getHash()).toBe('');
  });

  it('安装前首次导航已结束时补一次同步', async () => {
    const router = makeRouter();
    await router.push('/agentteams/console/resources/models');
    installRouterBridge(router);
    await vi.waitFor(() => {
      expect(useSectionStore.getState().activeSection).toBe('models');
    });
    expect(useHash().value).toBe('#console/resources/models');
  });
});

describe('等级回退', () => {
  it('资源页签形态的地址（managers / humans）留在原地址，store 记成员与团队', async () => {
    useAgentTeamsStore.setState({ userLevel: 2 });
    const router = makeRouter();
    installRouterBridge(router);
    await router.push('/agentteams/console/resources/managers');
    await settle();
    expect(useSectionStore.getState().activeSection).toBe('resources');
    // 原版同：`#console/resources/managers` 是合法的资源页签深链，hash 不改写。
    expect(current(router).path).toBe('/agentteams/console/resources/managers');
  });

  it('其它页面改写到成员与团队', async () => {
    useAgentTeamsStore.setState({ userLevel: 1 });
    const router = makeRouter();
    installRouterBridge(router);
    await router.push('/agentteams/console/resources/files');
    await vi.waitFor(() => {
      expect(current(router).path).toBe('/agentteams/console/resources');
    });
    expect(useSectionStore.getState().activeSection).toBe('resources');
  });

  it('等级够时不回退', async () => {
    useAgentTeamsStore.setState({ userLevel: 2 });
    const router = makeRouter();
    installRouterBridge(router);
    await router.push('/agentteams/console/resources/files');
    await settle();
    expect(useSectionStore.getState().activeSection).toBe('files');
    expect(current(router).path).toBe('/agentteams/console/resources/files');
  });
});

describe('store → 路由', () => {
  async function start(path = '/agentteams/workbench/space'): Promise<Router> {
    const router = makeRouter();
    installRouterBridge(router);
    await router.push(path);
    await settle();
    return router;
  }

  it.each(PAGE_TABLE)(
    'setActiveSection(%s) 导航到 %s',
    async (section, path) => {
      const router = await start(
        section === 'chat'
          ? '/agentteams/workbench/tasks'
          : '/agentteams/workbench/space',
      );
      useSectionStore.getState().setActiveSection(section);
      await vi.waitFor(() => {
        expect(current(router).path).toBe(path);
      });
      expect(current(router).query).toEqual({});
      expect(useSectionStore.getState().activeSection).toBe(section);
      expect(localStorage.getItem(ACTIVE_SECTION_STORAGE_KEY)).toBe(section);
    },
  );

  it.each([
    ['workers', 'agents'],
    ['teams', 'teams'],
  ])(
    '旧 section id %s → 团队与Agent ?tab=%s，store 归一',
    async (section, tab) => {
      const router = await start();
      useSectionStore.getState().setActiveSection(section);
      await vi.waitFor(() => {
        expect(current(router).path).toBe(TEAM_AGENTS);
      });
      expect(current(router).query).toEqual({ tab });
      await vi.waitFor(() => {
        expect(useSectionStore.getState().activeSection).toBe('team-agents');
      });
    },
  );

  it('换页时丢掉上一页的查询参数', async () => {
    const router = await start('/agentteams/workbench/tasks?project=P1');
    useSectionStore.getState().setActiveSection('artifacts');
    await vi.waitFor(() => {
      expect(current(router).path).toBe(
        '/agentteams/workbench/tasks/artifacts',
      );
    });
    expect(current(router).query).toEqual({});
  });

  it('换页是新增历史记录', async () => {
    const router = await start();
    const push = vi.spyOn(router, 'push');
    useSectionStore.getState().setActiveSection('models');
    await vi.waitFor(() => {
      expect(current(router).path).toBe('/agentteams/console/resources/models');
    });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]?.[0]).toMatchObject({ replace: false });
  });

  it('入口鉴权门的弹回参数跟着走', async () => {
    const router = await start(
      '/agentteams/workbench/space?from=data401&reason=unauthorized',
    );
    useSectionStore.getState().setActiveSection('tasks');
    await vi.waitFor(() => {
      expect(current(router).path).toBe('/agentteams/workbench/tasks');
    });
    expect(current(router).query).toEqual({
      from: 'data401',
      reason: 'unauthorized',
    });
  });

  it('插件 section', async () => {
    const router = await start();
    useSectionStore.getState().setActiveSection('plugin-route:acme/board');
    await vi.waitFor(() => {
      expect(current(router).name).toBe('AgentTeamsPlugin');
    });
    expect(current(router).params).toEqual({ routeId: 'board' });
    expect(current(router).query).toEqual({ plugin: 'acme' });
    expect(useSectionStore.getState().activeSection).toBe(
      'plugin-route:acme/board',
    );
  });

  it('未知 section 回到总览（原版外壳的兜底）', async () => {
    const router = await start();
    useSectionStore.getState().setActiveSection('nope');
    await vi.waitFor(() => {
      expect(current(router).path).toBe('/agentteams/console/system/overview');
    });
    expect(useSectionStore.getState().activeSection).toBe('overview');
  });

  it('不在 section 路由上时 store 变化不导航，navigateToSection 可以', async () => {
    const router = await start('/system/user');
    useSectionStore.getState().setActiveSection('tasks');
    await settle();
    expect(current(router).path).toBe('/system/user');
    expect(localStorage.getItem(ACTIVE_SECTION_STORAGE_KEY)).toBe('tasks');

    navigateToSection('tasks', { query: { project: 'P1' } });
    await vi.waitFor(() => {
      expect(current(router).fullPath).toBe(
        '/agentteams/workbench/tasks?project=P1',
      );
    });
  });

  it('navigateToSection 带房间', async () => {
    const router = await start('/agentteams/workbench/tasks');
    navigateToSection('chat', { roomId: '!r:hs' });
    await vi.waitFor(() => {
      expect(useHitlInboxStore.getState().pendingChatRoomId).toBe('!r:hs');
    });
    await vi.waitFor(() => {
      expect(current(router).fullPath).toBe('/agentteams/workbench/space');
    });
  });

  it('导航被守卫拦下时 store 退回地址栏所在的页', async () => {
    const router = await start();
    router.beforeEach((to) => !to.path.endsWith('/models'));
    useSectionStore.getState().setActiveSection('models');
    await vi.waitFor(() => {
      expect(useSectionStore.getState().activeSection).toBe('chat');
    });
    expect(current(router).path).toBe('/agentteams/workbench/space');
  });

  it('卸载后不再同步', async () => {
    const router = makeRouter();
    const uninstall = installRouterBridge(router);
    await router.push('/agentteams/workbench/space');
    await settle();
    uninstall();

    useSectionStore.getState().setActiveSection('tasks');
    await settle();
    expect(current(router).path).toBe('/agentteams/workbench/space');
    expect(getHash()).toBe('');

    await router.push('/agentteams/console/resources/models');
    expect(useSectionStore.getState().activeSection).toBe('tasks');
  });

  it('重复安装只留最后一个 router', async () => {
    const first = makeRouter();
    const second = makeRouter();
    installRouterBridge(first);
    await first.push('/agentteams/workbench/space');
    installRouterBridge(second);
    await second.push('/agentteams/workbench/tasks');
    await settle();

    useSectionStore.getState().setActiveSection('models');
    await vi.waitFor(() => {
      expect(current(second).path).toBe('/agentteams/console/resources/models');
    });
    expect(current(first).path).toBe('/agentteams/workbench/space');
  });
});

describe('setHash / onHashChange / hashHref', () => {
  async function start(path = '/agentteams/workbench/space'): Promise<Router> {
    const router = makeRouter();
    installRouterBridge(router);
    await router.push(path);
    await settle();
    return router;
  }

  it('setHash 导航到原版 hash 指向的页面', async () => {
    const router = await start();
    setHash('#workbench/tasks?project=P2');
    await vi.waitFor(() => {
      expect(current(router).fullPath).toBe(
        '/agentteams/workbench/tasks?project=P2',
      );
    });
    expect(useSectionStore.getState().activeSection).toBe('tasks');

    setHash('console/resources/workers');
    await vi.waitFor(() => {
      expect(current(router).fullPath).toBe(`${TEAM_AGENTS}?tab=agents`);
    });
  });

  it('与当前相同则不导航', async () => {
    const router = await start('/agentteams/workbench/tasks?project=P1');
    const push = vi.spyOn(router, 'push');
    setHash('#workbench/tasks?project=P1');
    setHash('workbench/tasks?project=P1');
    await settle();
    expect(push).not.toHaveBeenCalled();
  });

  it('解析不了的回到助手', async () => {
    const router = await start('/agentteams/workbench/tasks');
    setHash('#nope');
    await vi.waitFor(() => {
      expect(current(router).path).toBe('/agentteams/workbench/space');
    });
  });

  it('replace 选项不新增历史记录', async () => {
    const router = await start();
    const push = vi.spyOn(router, 'push');
    setHash('#workbench/loop?loop=L1', { replace: true });
    await vi.waitFor(() => {
      expect(current(router).fullPath).toBe(
        '/agentteams/workbench/loop?loop=L1',
      );
    });
    expect(push.mock.calls[0]?.[0]).toMatchObject({ replace: true });
  });

  it('房间 hash：房间交给 store 后地址归一', async () => {
    const router = await start('/agentteams/workbench/tasks');
    setHash('#workbench/space/!abc:hs.example');
    await vi.waitFor(() => {
      expect(useHitlInboxStore.getState().pendingChatRoomId).toBe(
        '!abc:hs.example',
      );
    });
    await vi.waitFor(() => {
      expect(current(router).fullPath).toBe('/agentteams/workbench/space');
    });
  });

  it('onHashChange：hash 变了才通知，可退订', async () => {
    const router = await start();
    const listener = vi.fn<() => void>();
    const off = onHashChange(listener);

    await router.push('/agentteams/workbench/tasks');
    expect(listener).toHaveBeenCalledTimes(1);

    // 同一页只改查询参数也算 hash 变化（原版 hash 里带查询）。
    await router.push('/agentteams/workbench/tasks?project=P1');
    expect(listener).toHaveBeenCalledTimes(2);

    // 只有弹回参数不同：虚拟 hash 不变，不通知。
    await router.push('/agentteams/workbench/tasks?project=P1&from=data401');
    expect(listener).toHaveBeenCalledTimes(2);

    off();
    await router.push('/agentteams/workbench/loop');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('useHash 响应式跟随路由', async () => {
    const router = await start();
    const hash = useHash();
    expect(hash.value).toBe('#workbench/space');
    await router.push('/agentteams/console/governance/audit?entity=worker');
    expect(hash.value).toBe('#console/governance/audit?entity=worker');
    expect(currentHashParams()?.get('entity')).toBe('worker');
    await router.push('/agentteams/console/governance/audit');
    expect(currentHashParams()).toBeNull();
  });

  it('hashHref 由 router 解析', async () => {
    await start();
    expect(hashHref('#workbench/tasks?project=P1')).toBe(
      '/agentteams/workbench/tasks?project=P1',
    );
    expect(hashHref('#workbench/space/!abc:hs.example')).toBe(
      '/agentteams/workbench/space?room=!abc:hs.example',
    );
    expect(hashHref('plugin-route:acme/board')).toBe(
      '/agentteams/plugin/board?plugin=acme',
    );
    expect(hashHref('#nope')).toBeNull();
  });
});

describe('宿主后端菜单路由', () => {
  const menuRoutes: RouteRecordRaw[] = [
    {
      component: Stub,
      name: 'AtMenuChat',
      path: '/agentteams/menu/chat',
    },
    {
      component: Stub,
      name: 'AtMenuTasks',
      path: '/agentteams/menu/workbench/tasks',
    },
    {
      component: Stub,
      name: 'AtMenuOverview',
      path: '/agentteams/menu/admin/overview',
    },
    {
      component: Stub,
      name: 'AtMenuPlugin',
      path: '/agentteams/menu/admin/plugin/:routeId',
    },
  ];

  it('规范路径的访问换到菜单路由，查询参数保留', async () => {
    const router = makeRouter(menuRoutes);
    installRouterBridge(router);
    await router.push('/agentteams/workbench/tasks?project=P1');
    await settle();
    expect(current(router).name).toBe('AtMenuTasks');
    expect(current(router).query).toEqual({ project: 'P1' });
    expect(useSectionStore.getState().activeSection).toBe('tasks');
    expect(getHash()).toBe('#workbench/tasks?project=P1');
  });

  it('section 导航优先用菜单路由；没有菜单路由的页仍走规范路径', async () => {
    const router = makeRouter(menuRoutes);
    installRouterBridge(router);
    await router.push('/agentteams/menu/chat');
    await settle();
    expect(useSectionStore.getState().activeSection).toBe('chat');

    expect(sectionToLocation('tasks')).toEqual({
      name: 'AtMenuTasks',
      params: {},
      query: {},
    });
    expect(hashHref('#workbench/tasks')).toBe(
      '/agentteams/menu/workbench/tasks',
    );
    expect(sectionToLocation('models')).toEqual({
      path: '/agentteams/console/resources/models',
      query: {},
    });

    useSectionStore.getState().setActiveSection('tasks');
    await vi.waitFor(() => {
      expect(current(router).name).toBe('AtMenuTasks');
    });
    useSectionStore.getState().setActiveSection('models');
    await vi.waitFor(() => {
      expect(current(router).name).toBe('AgentTeamsModels');
    });
  });

  it('「管理」组的页面：规范路径换到菜单路由', async () => {
    const router = makeRouter(menuRoutes);
    installRouterBridge(router);
    await router.push('/agentteams/console/system/overview');
    await settle();
    expect(current(router).name).toBe('AtMenuOverview');
    expect(current(router).path).toBe('/agentteams/menu/admin/overview');
    expect(useSectionStore.getState().activeSection).toBe('overview');
    expect(getHash()).toBe('#console/system/overview');
  });

  it('插件页：静态路由换到菜单里的隐藏项，section 与虚拟 hash 不变', async () => {
    const router = makeRouter(menuRoutes);
    installRouterBridge(router);
    await router.push('/agentteams/plugin/board?plugin=acme');
    await settle();
    expect(current(router).name).toBe('AtMenuPlugin');
    expect(current(router).fullPath).toBe(
      '/agentteams/menu/admin/plugin/board?plugin=acme',
    );
    expect(useSectionStore.getState().activeSection).toBe(
      'plugin-route:acme/board',
    );
    expect(getHash()).toBe('#plugin-route:acme/board');

    expect(sectionToLocation('plugin-route:acme/other')).toEqual({
      name: 'AtMenuPlugin',
      params: { routeId: 'other' },
      query: { plugin: 'acme' },
    });
    useSectionStore.getState().setActiveSection('plugin-route:acme/other');
    await vi.waitFor(() => {
      expect(current(router).fullPath).toBe(
        '/agentteams/menu/admin/plugin/other?plugin=acme',
      );
    });
  });

  it('安装前首次导航已停在规范路径：补换到菜单路由', async () => {
    const router = makeRouter(menuRoutes);
    await router.push('/agentteams/workbench/tasks?project=P1');
    expect(current(router).name).toBe('AgentTeamsTasks');
    installRouterBridge(router);
    await vi.waitFor(() => {
      expect(current(router).name).toBe('AtMenuTasks');
    });
    expect(current(router).query).toEqual({ project: 'P1' });
    expect(useSectionStore.getState().activeSection).toBe('tasks');
  });

  it('导航进行到一半才安装（守卫没赶上）：导航结束后补换到菜单路由', async () => {
    const router = makeRouter(menuRoutes);
    let release!: () => void;
    const hostGuard = new Promise<void>((resolve) => {
      release = resolve;
    });
    router.beforeEach(() => hostGuard.then(() => true));
    const pending = router.push('/agentteams/console/system/overview');
    await settle();
    installRouterBridge(router);
    release();
    await pending;
    await vi.waitFor(() => {
      expect(current(router).name).toBe('AtMenuOverview');
    });
    expect(useSectionStore.getState().activeSection).toBe('overview');
  });

  it('菜单路由上的房间深链同样消费', async () => {
    const router = makeRouter(menuRoutes);
    installRouterBridge(router);
    await router.push('/agentteams/menu/chat?room=!r:hs');
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe('!r:hs');
    await vi.waitFor(() => {
      expect(current(router).query).toEqual({});
    });
    expect(current(router).name).toBe('AtMenuChat');
  });
});

describe('menusIncludeAgentTeams', () => {
  it('宿主自己的菜单：没有', () => {
    expect(menusIncludeAgentTeams([])).toBe(false);
    expect(
      menusIncludeAgentTeams([
        { children: [{ path: '/system/user' }], path: '/system' },
        { path: '/agentteams-other' },
      ]),
    ).toBe(false);
  });

  it('后端菜单路径、规范路径、嵌在宿主目录下的都认', () => {
    expect(menusIncludeAgentTeams([{ path: '/agentteams/menu/chat' }])).toBe(
      true,
    );
    expect(
      menusIncludeAgentTeams([{ path: pageBySection('tasks')?.path ?? '' }]),
    ).toBe(true);
    expect(
      menusIncludeAgentTeams([
        { path: '/system' },
        { children: [{ path: '/agentteams/menu/workbench' }], path: '/ai' },
      ]),
    ).toBe(true);
  });
});
