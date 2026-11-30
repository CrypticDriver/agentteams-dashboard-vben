import type { AgentTeamsRuntime } from '@/core/runtime';

import type { VueWrapper } from '@vue/test-utils';
import type { Router } from 'vue-router';

import type { MenuRecordRaw } from '@vben/types';

import { mount } from '@vue/test-utils';
import { computed, defineComponent, h, nextTick, ref, shallowRef } from 'vue';

import {
  __resetSessionForTests,
  createDefaultSessionAdapter,
  setSessionAdapter,
} from '@/core/session';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useNotificationStore } from '@/lib/notification-store';
import { atMenus, pageBySection, pagesOfMenu } from '@/routes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import StandaloneLayout from './standalone-layout.vue';
import { flushRouter, setupTestRouter } from './test-router';

interface DropdownProps {
  avatar?: string;
  menus?: { handler: () => void; text: string }[];
  tagText?: string;
  text?: string;
}

const mocks = vi.hoisted(() => ({
  accessMenus: [] as unknown[],
  dropdown: { props: null as unknown },
  ensureThemeInstalled: vi.fn<() => void>(),
  ready: { value: false } as { value: boolean },
  runtime: { current: null as null | { value: unknown } },
  setAccessMenus: vi.fn<(menus: unknown[]) => void>(),
}));

vi.mock('@/core/runtime', () => ({
  useRuntime: () => mocks.runtime.current,
}));

vi.mock('@/components/theme/theme-provider', () => ({
  ensureThemeInstalled: mocks.ensureThemeInstalled,
}));

vi.mock('./entry-gate', () => ({
  useEntryGate: () => ({ ready: mocks.ready }),
}));

vi.mock('./entry-gate-view.vue', () => ({
  // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
  default: defineComponent({
    render: () => h('div', { 'data-testid': 'gate-view' }),
  }),
}));

vi.mock('@vben/preferences', () => ({
  preferences: { app: { defaultAvatar: 'avatar.png' } },
}));

vi.mock('@vben/stores', () => ({
  useAccessStore: () => ({
    get accessMenus() {
      return mocks.accessMenus;
    },
    setAccessMenus: mocks.setAccessMenus,
  }),
}));

vi.mock('@vben/layouts', () => ({
  // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
  BasicLayout: defineComponent({
    emits: ['clearPreferencesAndLogout'],
    setup(_, { emit, slots }) {
      return () =>
        h('div', { 'data-testid': 'basic-layout' }, [
          h('div', { 'data-testid': 'logo-text' }, slots['logo-text']?.()),
          h('div', { 'data-testid': 'user-slot' }, slots['user-dropdown']?.()),
          h('button', {
            'data-testid': 'layout-clear',
            onClick: () => emit('clearPreferencesAndLogout'),
          }),
        ]);
    },
  }),
  // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
  UserDropdown: defineComponent({
    inheritAttrs: false,
    emits: ['clearPreferencesAndLogout', 'logout'],
    setup(_, { attrs, emit }) {
      return () => {
        mocks.dropdown.props = { ...attrs };
        return h('div', { 'data-testid': 'user-dropdown' }, [
          h('button', {
            'data-testid': 'dropdown-logout',
            onClick: () => emit('logout'),
          }),
          h('button', {
            'data-testid': 'dropdown-clear',
            onClick: () => emit('clearPreferencesAndLogout'),
          }),
        ]);
      };
    },
  }),
}));

const runtime = shallowRef<AgentTeamsRuntime | null>(null);
mocks.runtime.current = runtime;

/** 与路由守卫在独立模式生成的菜单同形（见 `standalone-menu.test.ts`）。 */
const FULL_MENUS: MenuRecordRaw[] = atMenus
  .filter((menu) => menu.inSidebar)
  .map((menu) => ({
    children:
      menu.kind === 'link'
        ? []
        : pagesOfMenu(menu.id).map((page) => ({
            name: page.menuTitle,
            path: page.path,
          })),
    name: menu.title,
    path: menu.path,
  }));
// 布局只在第一次挂载时记住完整菜单，之后 store 里是过滤过的。
mocks.accessMenus = FULL_MENUS;

function fakeRuntime(pendingTotal: number): AgentTeamsRuntime {
  return {
    conversationAccess: {
      joinedRooms: computed(() => ['!leader-a:hs']),
      refetch: async () => {},
      state: computed(() => 'joined'),
    },
    managers: ref([]),
    pendingTally: computed(() => ({
      approvals: 0,
      interventions: 0,
      invites: 0,
      mentionRooms: 0,
      total: pendingTotal,
    })),
    teams: ref([
      {
        leaderDMRoomID: '!leader-a:hs',
        leaderName: 'a-leader',
        name: 'a',
        teamRoomID: '!team-a:hs',
      },
    ]),
    workers: ref([]),
  } as unknown as AgentTeamsRuntime;
}

const CHAT_PATH = pageBySection('chat')?.path ?? '';
const TASKS_PATH = pageBySection('tasks')?.path ?? '';
const REPLAY_PATH = '/agentteams/replay/run-1';

let router: Router;
let wrapper: null | VueWrapper = null;
const logout = vi.fn(async () => {});

async function mountLayout(path = TASKS_PATH): Promise<VueWrapper> {
  router = await setupTestRouter(path);
  wrapper = mount(StandaloneLayout, {
    attachTo: document.body,
    global: { plugins: [router] },
  });
  await nextTick();
  return wrapper;
}

function testid(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
}

function dropdown(): DropdownProps {
  return mocks.dropdown.props as DropdownProps;
}

function lastMenus(): MenuRecordRaw[] {
  const call = mocks.setAccessMenus.mock.calls.at(-1);
  if (!call) throw new Error('没有写过菜单');
  return call[0] as MenuRecordRaw[];
}

function names(menus: MenuRecordRaw[]): string[] {
  return menus.flatMap((menu) => [
    menu.name,
    ...(menu.children ? names(menu.children) : []),
  ]);
}

function find(menus: MenuRecordRaw[], name: string): MenuRecordRaw {
  for (const menu of menus) {
    if (menu.name === name) return menu;
    const child = menu.children?.find((item) => item.name === name);
    if (child) return child;
  }
  throw new Error(`找不到菜单：${name}`);
}

/** 造一个 Vben 菜单项并点它（菜单项自己的点击处理会 stopPropagation）。 */
function clickMenuItem(path: string): void {
  const item = document.createElement('a');
  item.setAttribute('role', 'menuitem');
  item.setAttribute('href', router.resolve(path).href);
  item.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  document.body.append(item);
  item.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true }),
  );
}

async function afterClick(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const initialStore = useAgentTeamsStore.getState();

beforeEach(() => {
  mocks.ready = ref(true);
  mocks.dropdown.props = null;
  mocks.setAccessMenus.mockReset();
  mocks.ensureThemeInstalled.mockReset();
  logout.mockClear();
  runtime.value = null;
  setSessionAdapter(createDefaultSessionAdapter({ logout }));
  useAgentTeamsStore.setState(
    {
      ...initialStore,
      sessionUser: 'alice',
      settingsOpen: false,
      taskBoardVisible: true,
      userLevel: 3,
    },
    true,
  );
  useNotificationStore.setState({ notifications: [] });
  useRoomMetaStore.setState({ activeRoomId: null, meta: {} });
  useHitlInboxStore.setState({ pendingChatRoomId: null });
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = '';
  __resetSessionForTests();
});

describe('StandaloneLayout：入口鉴权门', () => {
  it('门未放行：只渲染门的界面，不渲染 Vben 布局', async () => {
    mocks.ready.value = false;
    await mountLayout();

    expect(testid('gate-view')).not.toBeNull();
    expect(testid('basic-layout')).toBeNull();
    expect(mocks.ensureThemeInstalled).toHaveBeenCalledTimes(1);
  });

  it('门放行后渲染 Vben 布局', async () => {
    mocks.ready.value = false;
    await mountLayout();
    mocks.ready.value = true;
    await nextTick();

    expect(testid('gate-view')).toBeNull();
    expect(testid('basic-layout')).not.toBeNull();
  });
});

describe('StandaloneLayout：品牌区副标题', () => {
  it.each([
    [3, '管理工作区'],
    [2, '团队工作区'],
    [1, '团队工作区'],
  ])('等级 %i → %s', async (level, label) => {
    useAgentTeamsStore.setState({ userLevel: level });
    await mountLayout();

    const spans = [
      ...(testid('logo-text')?.querySelectorAll('span > span') ?? []),
    ].map((span) => span.textContent);
    expect(spans).toEqual(['AgentTeams', label]);
  });
});

describe('StandaloneLayout：菜单裁剪与徽标', () => {
  it('管理员看到全部侧栏菜单', async () => {
    await mountLayout();
    expect(names(lastMenus())).toEqual(names(FULL_MENUS));
  });

  it('等级变化时按等级裁剪', async () => {
    await mountLayout();
    expect(names(lastMenus())).toContain('文件');

    useAgentTeamsStore.setState({ userLevel: 1 });
    await nextTick();
    const visible = names(lastMenus());
    expect(visible).not.toContain('文件');
    expect(visible).toContain('助手');
  });

  it('任务看板开关关闭时去掉对应菜单', async () => {
    await mountLayout();
    expect(names(lastMenus())).toContain('任务看板');

    useAgentTeamsStore.setState({ taskBoardVisible: false });
    await nextTick();
    expect(names(lastMenus())).not.toContain('任务看板');
  });

  it('运行时没在跑：没有徽标', async () => {
    await mountLayout();
    for (const menu of lastMenus()) {
      expect(menu.badge).toBeUndefined();
      expect(menu.badgeType).toBeUndefined();
    }
  });

  it('工作台显示「等我」总数，超过 99 写 99+，归零后消失', async () => {
    runtime.value = fakeRuntime(7);
    await mountLayout();
    expect(find(lastMenus(), '工作台')).toMatchObject({
      badge: '7',
      badgeType: 'normal',
      badgeVariants: 'primary',
    });

    runtime.value = fakeRuntime(120);
    await nextTick();
    expect(find(lastMenus(), '工作台').badge).toBe('99+');

    runtime.value = fakeRuntime(0);
    await nextTick();
    expect(find(lastMenus(), '工作台').badge).toBeUndefined();
  });

  it('助手显示有未读的助手会话数', async () => {
    runtime.value = fakeRuntime(0);
    useRoomMetaStore.setState({
      meta: { '!leader-a:hs': { unreadCount: 4, updatedAt: Date.now() } },
    });
    await mountLayout();
    expect(find(lastMenus(), '助手').badge).toBe('1');
  });

  it('有新通知的菜单打红点；当前所在的菜单不打', async () => {
    useNotificationStore.setState({
      notifications: [
        {
          id: 'n1',
          message: 'worker w1 ready',
          read: false,
          timestamp: Date.now(),
          title: 'Worker',
          type: 'info',
        },
      ],
    });
    runtime.value = fakeRuntime(0);
    await mountLayout(TASKS_PATH);
    expect(find(lastMenus(), '成员与团队').badgeType).toBe('dot');

    const members = pageBySection('team-agents')?.path ?? '';
    await router.push(members);
    await flushRouter();
    expect(find(lastMenus(), '成员与团队').badgeType).toBeUndefined();
  });
});

describe('StandaloneLayout：顶栏用户下拉', () => {
  it.each([
    [3, '管理员'],
    [2, '团队成员'],
    [1, '观察者'],
  ])('显示用户名与角色：等级 %i → %s', async (level, label) => {
    useAgentTeamsStore.setState({ userLevel: level });
    await mountLayout();

    expect(dropdown().text).toBe('alice');
    expect(dropdown()['tag-text' as keyof DropdownProps]).toBe(label);
    expect(dropdown().avatar).toBe('avatar.png');
  });

  it('没有会话用户时不显示角色', async () => {
    useAgentTeamsStore.setState({ sessionUser: null });
    await mountLayout();

    expect(dropdown().text).toBe('');
    expect(dropdown()['tag-text' as keyof DropdownProps]).toBe('');
  });

  it('section 页面上有「设置」入口，点击打开设置弹窗', async () => {
    await mountLayout(TASKS_PATH);

    const menus = dropdown().menus ?? [];
    expect(menus.map((menu) => menu.text)).toEqual(['设置']);
    expect(useAgentTeamsStore.getState().settingsOpen).toBe(false);
    menus[0]?.handler();
    expect(useAgentTeamsStore.getState().settingsOpen).toBe(true);
  });

  it('非 section 路由没有外壳，不给「设置」入口', async () => {
    await mountLayout('/');
    expect(dropdown().menus).toEqual([]);
  });

  it.each([true, false])(
    '回放页：不套布局、不过门，直接渲染路由页面（门放行=%s）',
    async (ready) => {
      mocks.ready.value = ready;
      await mountLayout(REPLAY_PATH);

      expect(testid('basic-layout')).toBeNull();
      expect(testid('gate-view')).toBeNull();
      expect(document.querySelector('.at-standalone-bare')).not.toBeNull();
    },
  );

  it('从回放页切到 section 页面：回到布局（门没放行则是门）', async () => {
    mocks.ready.value = false;
    await mountLayout(REPLAY_PATH);
    await router.push(TASKS_PATH);
    await flushRouter();

    expect(document.querySelector('.at-standalone-bare')).toBeNull();
    expect(testid('gate-view')).not.toBeNull();

    mocks.ready.value = true;
    await router.push(CHAT_PATH);
    await flushRouter();
    expect(testid('gate-view')).toBeNull();
    expect(testid('basic-layout')).not.toBeNull();
  });

  it.each(['dropdown-logout', 'dropdown-clear', 'layout-clear'])(
    '%s → 会话适配器的 logout',
    async (id) => {
      await mountLayout();
      testid(id)?.click();
      await nextTick();
      expect(logout).toHaveBeenCalledTimes(1);
    },
  );
});

describe('StandaloneLayout：点「助手」恢复上次所在的会话', () => {
  beforeEach(() => {
    runtime.value = fakeRuntime(0);
    useRoomMetaStore.setState({ activeRoomId: '!leader-a:hs' });
  });

  it('上次所在的是可进的助手会话：点击后交给聊天页打开', async () => {
    await mountLayout(TASKS_PATH);
    clickMenuItem(CHAT_PATH);
    // 菜单项自己的点击处理先跑（跳转），恢复排在它之后。
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
    await afterClick();
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe('!leader-a:hs');
  });

  it('点别的菜单不恢复', async () => {
    await mountLayout(CHAT_PATH);
    clickMenuItem(TASKS_PATH);
    await afterClick();
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
  });

  it('上次所在的不是助手会话：不恢复', async () => {
    useRoomMetaStore.setState({ activeRoomId: '!team-a:hs' });
    await mountLayout(TASKS_PATH);
    clickMenuItem(CHAT_PATH);
    await afterClick();
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
  });

  it('卸载后不再监听', async () => {
    const mounted = await mountLayout(TASKS_PATH);
    mounted.unmount();
    wrapper = null;
    clickMenuItem(CHAT_PATH);
    await afterClick();
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
  });
});
