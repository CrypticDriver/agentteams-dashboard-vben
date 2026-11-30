import type { AgentTeamsRuntime } from '@/core/runtime';
import type { AtHostMenu } from '@/routes';

import type { VueWrapper } from '@vue/test-utils';
import type { Router } from 'vue-router';

import type { MenuRecordRaw } from '@vben/types';

import { mount } from '@vue/test-utils';
import { computed, nextTick, reactive, ref, shallowRef } from 'vue';

import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useNotificationStore } from '@/lib/notification-store';
import {
  AT_HOST_MENU_PREFIX,
  atMenus,
  buildHostMenus,
  pageBySection,
  pagesOfMenu,
} from '@/routes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import HostNavBadges from './host-nav-badges';
import { flushRouter, setupTestRouter } from './test-router';

interface FakeAccessStore {
  accessMenus: MenuRecordRaw[];
  setAccessMenus: (menus: MenuRecordRaw[]) => void;
}

const mocks = vi.hoisted(() => ({
  acquireRuntime: vi.fn<() => () => void>(),
  releaseRuntime: vi.fn<() => void>(),
  runtime: { current: null as null | { value: unknown } },
  store: { current: null as unknown },
  writes: vi.fn<(menus: unknown[]) => void>(),
}));

vi.mock('@/core/runtime', () => ({
  acquireRuntime: mocks.acquireRuntime,
  useRuntime: () => mocks.runtime.current,
}));

vi.mock('@vben/stores', () => ({
  useAccessStore: () => mocks.store.current,
}));

const runtime = shallowRef<AgentTeamsRuntime | null>(null);
mocks.runtime.current = runtime;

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

/** 后端菜单经宿主路由守卫转成的侧栏菜单：子项路径已拼成完整路径。 */
function toSidebar(menus: AtHostMenu[], parent = ''): MenuRecordRaw[] {
  return menus
    .filter((menu) => menu.visible)
    .map((menu) => {
      const path = menu.path.startsWith('/')
        ? menu.path
        : `${parent}/${menu.path}`;
      const item: MenuRecordRaw = { name: menu.name, path };
      if (menu.children) item.children = toSidebar(menu.children, path);
      return item;
    });
}

/** 宿主自己的菜单，其中一项带宿主自己的徽标。 */
function hostOwnMenus(): MenuRecordRaw[] {
  return [
    {
      badge: '3',
      badgeType: 'normal',
      children: [{ name: '用户管理', path: '/system/user' }],
      name: '系统管理',
      path: '/system',
    },
  ];
}

function backendMenus(): MenuRecordRaw[] {
  return [...hostOwnMenus(), ...toSidebar(buildHostMenus())];
}

/** 静态菜单模式（`VITE_AT_STATIC_MENU`）：本模块的菜单项用规范路径。 */
function staticMenus(): MenuRecordRaw[] {
  return [
    ...hostOwnMenus(),
    ...atMenus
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
      })),
  ];
}

const CHAT_PATH = pageBySection('chat')?.path ?? '';
const TASKS_PATH = pageBySection('tasks')?.path ?? '';
const HOST_CHAT_PATH = `${AT_HOST_MENU_PREFIX}/chat`;

let router: Router;
let wrapper: null | VueWrapper = null;

function store(): FakeAccessStore {
  return mocks.store.current as FakeAccessStore;
}

async function mountBadges(
  menus: MenuRecordRaw[],
  options: { path?: string; props?: Record<string, boolean> } = {},
): Promise<VueWrapper> {
  store().accessMenus = menus;
  router = await setupTestRouter(options.path ?? '/');
  wrapper = mount(HostNavBadges, {
    attachTo: document.body,
    global: { plugins: [router] },
    props: options.props,
  });
  await nextTick();
  return wrapper;
}

function find(name: string): MenuRecordRaw {
  const walk = (menus: MenuRecordRaw[]): MenuRecordRaw | undefined => {
    for (const menu of menus) {
      if (menu.name === name) return menu;
      const child = menu.children ? walk(menu.children) : undefined;
      if (child) return child;
    }
    return undefined;
  };
  const found = walk(store().accessMenus);
  if (!found) throw new Error(`找不到菜单：${name}`);
  return found;
}

/** 造一个 Vben 菜单项并点它（菜单项自己的点击处理会 stopPropagation）。 */
function clickMenuItem(path: string): void {
  const item = document.createElement('a');
  item.setAttribute('role', 'menuitem');
  item.setAttribute('href', path);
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
  mocks.writes.mockReset();
  mocks.releaseRuntime.mockReset();
  mocks.acquireRuntime.mockReset();
  mocks.acquireRuntime.mockReturnValue(mocks.releaseRuntime);
  mocks.store.current = reactive<FakeAccessStore>({
    accessMenus: [],
    setAccessMenus(menus) {
      mocks.writes(menus);
      this.accessMenus = menus;
    },
  });
  runtime.value = null;
  useAgentTeamsStore.setState(
    { ...initialStore, sessionUser: 'alice', userLevel: 3 },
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
});

describe('HostNavBadges：写回宿主菜单', () => {
  it('不渲染任何界面', async () => {
    const mounted = await mountBadges(backendMenus());
    expect(mounted.html()).toBe('');
  });

  it('菜单里没有本模块的页面：一次都不写', async () => {
    runtime.value = fakeRuntime(7);
    await mountBadges(hostOwnMenus());
    runtime.value = fakeRuntime(9);
    await nextTick();

    expect(mocks.writes).not.toHaveBeenCalled();
  });

  it('运行时没在跑、没有通知：不写，菜单保持原样', async () => {
    const menus = backendMenus();
    await mountBadges(menus);

    expect(mocks.writes).not.toHaveBeenCalled();
    expect(store().accessMenus).toEqual(menus);
  });

  it.each([
    ['后端菜单路径', backendMenus],
    ['静态菜单的规范路径', staticMenus],
  ])('%s：工作台显示「等我」总数，归零后消失', async (_label, build) => {
    runtime.value = fakeRuntime(7);
    await mountBadges(build());
    expect(find('工作台')).toMatchObject({
      badge: '7',
      badgeType: 'normal',
      badgeVariants: 'primary',
    });

    runtime.value = fakeRuntime(120);
    await nextTick();
    expect(find('工作台').badge).toBe('99+');

    runtime.value = null;
    await nextTick();
    expect(find('工作台').badge).toBeUndefined();
    expect(find('工作台').badgeType).toBeUndefined();
  });

  it('助手显示有未读的助手会话数', async () => {
    runtime.value = fakeRuntime(0);
    useRoomMetaStore.setState({
      meta: { '!leader-a:hs': { unreadCount: 4, updatedAt: Date.now() } },
    });
    await mountBadges(backendMenus());

    expect(find('助手').badge).toBe('1');
  });

  it('宿主自己的菜单项和它的徽标原样保留', async () => {
    runtime.value = fakeRuntime(7);
    await mountBadges(backendMenus());

    expect(find('系统管理')).toMatchObject({ badge: '3', badgeType: 'normal' });
    expect(find('用户管理').badge).toBeUndefined();
  });

  it('徽标没变就不重复写', async () => {
    runtime.value = fakeRuntime(7);
    await mountBadges(backendMenus());
    expect(mocks.writes).toHaveBeenCalledTimes(1);

    // 轮询换了一份数据，但算出来的徽标一样
    runtime.value = fakeRuntime(7);
    await nextTick();
    expect(mocks.writes).toHaveBeenCalledTimes(1);

    runtime.value = fakeRuntime(8);
    await nextTick();
    expect(mocks.writes).toHaveBeenCalledTimes(2);
    expect(find('工作台').badge).toBe('8');
  });

  it('宿主重新生成菜单后，新菜单同样带上徽标', async () => {
    runtime.value = fakeRuntime(7);
    await mountBadges(backendMenus());

    // 切租户 / 刷新权限：路由守卫写入一份不带徽标的新菜单
    store().setAccessMenus(backendMenus());
    expect(find('工作台').badge).toBeUndefined();
    await nextTick();

    expect(find('工作台').badge).toBe('7');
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
    await mountBadges(staticMenus(), { path: TASKS_PATH });
    expect(find('成员与团队').badgeType).toBe('dot');

    await router.push(pageBySection('team-agents')?.path ?? '');
    await flushRouter();
    expect(find('成员与团队').badgeType).toBeUndefined();
  });

  it('在宿主自己的页面上：运行时在跑时红点照打，停了以后清掉', async () => {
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
    await mountBadges(backendMenus(), { path: '/' });
    expect(find('成员与团队').badgeType).toBe('dot');

    runtime.value = null;
    await nextTick();
    expect(find('成员与团队').badgeType).toBeUndefined();
  });
});

describe('HostNavBadges：运行时占用', () => {
  it('缺省不占用运行时', async () => {
    await mountBadges(backendMenus());
    expect(mocks.acquireRuntime).not.toHaveBeenCalled();
  });

  it('holdRuntime：挂载时占用，卸载时释放', async () => {
    const mounted = await mountBadges(backendMenus(), {
      props: { holdRuntime: true },
    });
    expect(mocks.acquireRuntime).toHaveBeenCalledTimes(1);
    expect(mocks.releaseRuntime).not.toHaveBeenCalled();

    mounted.unmount();
    wrapper = null;
    expect(mocks.releaseRuntime).toHaveBeenCalledTimes(1);
  });
});

describe('HostNavBadges：点「助手」恢复上次所在的会话', () => {
  beforeEach(() => {
    runtime.value = fakeRuntime(0);
    useRoomMetaStore.setState({ activeRoomId: '!leader-a:hs' });
  });

  it.each([
    ['后端菜单路径', HOST_CHAT_PATH],
    ['规范路径', CHAT_PATH],
  ])('%s：点击后交给聊天页打开', async (_label, path) => {
    await mountBadges(backendMenus());
    clickMenuItem(path);
    // 菜单项自己的点击处理先跑（跳转），恢复排在它之后。
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
    await afterClick();
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe('!leader-a:hs');
  });

  it('点别的菜单不恢复', async () => {
    await mountBadges(backendMenus());
    clickMenuItem(TASKS_PATH);
    clickMenuItem('/system/user');
    await afterClick();
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
  });

  it('restoreChat 关掉后不恢复', async () => {
    await mountBadges(backendMenus(), { props: { restoreChat: false } });
    clickMenuItem(HOST_CHAT_PATH);
    await afterClick();
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
  });

  it('卸载后不再监听', async () => {
    const mounted = await mountBadges(backendMenus());
    mounted.unmount();
    wrapper = null;
    clickMenuItem(HOST_CHAT_PATH);
    await afterClick();
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
  });
});
