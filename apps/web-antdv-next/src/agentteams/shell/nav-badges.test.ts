import type { AgentTeamsRuntime } from '@/core/runtime';
import type { NavBadgeContext } from '@/shell/nav-badges';

import type { MenuRecordRaw } from '@vben/types';

import { computed, ref, shallowRef } from 'vue';

import { cleanup, renderComposable } from '@/hooks/test-utils';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useInviteStore } from '@/lib/matrix-invite-store';
import { useNotificationStore } from '@/lib/notification-store';
import { useSectionStore } from '@/lib/section-store';
import {
  AT_HOST_MENU_PREFIX,
  atMenus,
  pageBySection,
  pagesOfMenu,
} from '@/routes';
import {
  applyNavBadges,
  formatBadgeCount,
  menuBadge,
  pageBadge,
  restoreChatRoom,
  useNavBadges,
} from '@/shell/nav-badges';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const runtimeRef = vi.hoisted(() => ({
  current: null as null | { value: unknown },
}));

vi.mock('@/core/runtime', () => ({
  useRuntime: () => runtimeRef.current,
}));

const runtime = shallowRef<AgentTeamsRuntime | null>(null);
runtimeRef.current = runtime;

interface RuntimeData {
  joinedRooms?: string[];
  managers?: unknown[];
  pendingTotal?: number;
  state?: string;
  teams?: unknown[];
  workers?: unknown[];
}

/** 只造徽标用到的那几个字段。 */
function fakeRuntime(data: RuntimeData): AgentTeamsRuntime {
  return {
    conversationAccess: {
      joinedRooms: computed(() => data.joinedRooms),
      refetch: async () => {},
      state: computed(() => data.state ?? 'joined'),
    },
    managers: ref(data.managers),
    pendingTally: computed(() => ({
      approvals: 0,
      interventions: 0,
      invites: 0,
      mentionRooms: 0,
      total: data.pendingTotal ?? 0,
    })),
    teams: ref(data.teams),
    workers: ref(data.workers),
  } as unknown as AgentTeamsRuntime;
}

function team(name: string, extra: Record<string, unknown> = {}) {
  return {
    leaderDMRoomID: `!leader-${name}:hs`,
    leaderName: `${name}-leader`,
    name,
    teamRoomID: `!team-${name}:hs`,
    ...extra,
  };
}

function manager(name: string, roomID: string) {
  return { matrixUserID: `@${name}:hs`, name, roomID };
}

function setUnread(counts: Record<string, number>): void {
  useRoomMetaStore.setState({
    meta: Object.fromEntries(
      Object.entries(counts).map(([roomId, unreadCount]) => [
        roomId,
        { unreadCount, updatedAt: Date.now() },
      ]),
    ),
  });
}

function notify(
  title: string,
  message: string,
  extra: Record<string, unknown> = {},
) {
  return {
    id: `${title}-${message}`,
    message,
    read: false,
    timestamp: Date.now(),
    title,
    type: 'info' as const,
    ...extra,
  };
}

const initialStore = useAgentTeamsStore.getState();
const initialMeta = useRoomMetaStore.getState();
const initialInvites = useInviteStore.getState();
const initialNotifications = useNotificationStore.getState();

beforeEach(() => {
  runtime.value = null;
  useAgentTeamsStore.setState({ sessionUser: 'alice', userLevel: 3 });
  useRoomMetaStore.setState({ meta: {} });
  useInviteStore.setState({ invites: {} });
  useNotificationStore.setState({ notifications: [] });
});

afterEach(() => {
  cleanup();
  useAgentTeamsStore.setState(initialStore, true);
  useRoomMetaStore.setState(initialMeta, true);
  useInviteStore.setState(initialInvites, true);
  useNotificationStore.setState(initialNotifications, true);
});

describe('useNavBadges', () => {
  it('运行时没在跑：计数全零、没有红点、没有助手会话', () => {
    const { result } = renderComposable(() => useNavBadges());
    expect(result.countMap.value).toEqual({
      chat: 0,
      managers: 0,
      'my-teams': 0,
      'my-workbench': 0,
      'team-agents': 0,
    });
    expect(result.sectionsWithNotifications.value.size).toBe(0);
    expect(result.agentRooms.value).toEqual([]);
    expect(result.workerCount.value).toBe(0);
    expect(result.teamCount.value).toBe(0);
    expect(result.managerCount.value).toBe(0);
  });

  it('团队与Agent = 团队数 + Worker 数，Managers = Manager 数，工作台 = 等我总数', () => {
    runtime.value = fakeRuntime({
      joinedRooms: [],
      managers: [manager('ops', '!ops:hs')],
      pendingTotal: 7,
      teams: [team('a'), team('b')],
      workers: [{ name: 'w1' }, { name: 'w2' }, { name: 'w3' }],
    });
    const { result } = renderComposable(() => useNavBadges());
    expect(result.countMap.value['team-agents']).toBe(5);
    expect(result.countMap.value.managers).toBe(1);
    expect(result.countMap.value['my-workbench']).toBe(7);
    expect(result.workerCount.value).toBe(3);
    expect(result.teamCount.value).toBe(2);
    expect(result.managerCount.value).toBe(1);
  });

  it('助手 = 可进的助手会话里有未读的房间数（按房间计，不按消息计）', () => {
    runtime.value = fakeRuntime({
      joinedRooms: ['!leader-a:hs', '!leader-b:hs', '!ops:hs'],
      managers: [manager('ops', '!ops:hs')],
      teams: [team('a'), team('b')],
    });
    setUnread({ '!leader-a:hs': 12, '!leader-b:hs': 0, '!ops:hs': 3 });
    const { result } = renderComposable(() => useNavBadges());
    expect(result.agentRooms.value.map((room) => room.id)).toEqual([
      '!leader-a:hs',
      '!leader-b:hs',
      '!ops:hs',
    ]);
    expect(result.countMap.value.chat).toBe(2);
  });

  it('没加入的私聊不算；权限还在核验时一个都不算', () => {
    const data: RuntimeData = {
      joinedRooms: ['!leader-a:hs'],
      teams: [team('a'), team('b')],
    };
    runtime.value = fakeRuntime(data);
    setUnread({ '!leader-a:hs': 1, '!leader-b:hs': 1 });
    const { result } = renderComposable(() => useNavBadges());
    expect(result.agentRooms.value.map((room) => room.id)).toEqual([
      '!leader-a:hs',
    ]);
    expect(result.countMap.value.chat).toBe(1);

    runtime.value = fakeRuntime({ ...data, state: 'checking' });
    expect(result.agentRooms.value).toEqual([]);
    expect(result.countMap.value.chat).toBe(0);
  });

  it('Leader 私聊：团队有管理员时只给管理员本人，没有时只给平台管理员', () => {
    runtime.value = fakeRuntime({
      joinedRooms: ['!leader-a:hs', '!leader-b:hs', '!leader-c:hs'],
      teams: [
        team('a', { admin: { name: 'alice' } }),
        team('b', { admin: { name: 'bob' } }),
        team('c'),
      ],
    });
    const { result } = renderComposable(() => useNavBadges());
    expect(result.agentRooms.value.map((room) => room.id)).toEqual([
      '!leader-a:hs',
      '!leader-c:hs',
    ]);

    useAgentTeamsStore.setState({ userLevel: 2 });
    expect(result.agentRooms.value.map((room) => room.id)).toEqual([
      '!leader-a:hs',
    ]);
  });

  it('运维助手只给平台管理员；带队的 Manager 不算运维助手', () => {
    runtime.value = fakeRuntime({
      joinedRooms: ['!ops:hs', '!lead:hs'],
      managers: [manager('ops', '!ops:hs'), manager('a-leader', '!lead:hs')],
      teams: [team('a', { leaderDMRoomID: '' })],
    });
    const { result } = renderComposable(() => useNavBadges());
    expect(result.agentRooms.value.map((room) => room.id)).toEqual(['!ops:hs']);

    useAgentTeamsStore.setState({ userLevel: 2 });
    expect(result.agentRooms.value).toEqual([]);
  });

  it('我的团队 = 已加入且有未读的团队房间数 + 待接受邀请数', () => {
    runtime.value = fakeRuntime({
      joinedRooms: ['!team-a:hs', '!team-b:hs'],
      teams: [team('a'), team('b'), team('c')],
    });
    setUnread({ '!team-a:hs': 4, '!team-b:hs': 0, '!team-c:hs': 9 });
    const { result } = renderComposable(() => useNavBadges());
    expect(result.countMap.value['my-teams']).toBe(1);

    useInviteStore.setState({
      invites: {
        '!x:hs': { roomId: '!x:hs', sender: '@a:hs' },
        '!y:hs': { roomId: '!y:hs', sender: '@b:hs' },
      },
    });
    expect(result.countMap.value['my-teams']).toBe(3);
  });

  it('运行时没在跑时邀请与未读通知都不计（数据已不再更新）', () => {
    useInviteStore.setState({
      invites: { '!x:hs': { roomId: '!x:hs', sender: '@a:hs' } },
    });
    useNotificationStore.setState({
      notifications: [notify('Worker 上线', 'w1 已就绪')],
    });
    const { result } = renderComposable(() => useNavBadges());
    expect(result.countMap.value['my-teams']).toBe(0);
    expect(result.sectionsWithNotifications.value.size).toBe(0);

    runtime.value = fakeRuntime({});
    expect(result.countMap.value['my-teams']).toBe(1);
    expect([...result.sectionsWithNotifications.value]).toEqual([
      'team-agents',
    ]);
  });

  it('红点：5 分钟内的未读通知按关键词归到 section', () => {
    runtime.value = fakeRuntime({});
    useNotificationStore.setState({
      notifications: [notify('Worker 上线', 'w1 已就绪')],
    });
    const { result } = renderComposable(() => useNavBadges());
    expect([...result.sectionsWithNotifications.value]).toEqual([
      'team-agents',
    ]);

    useNotificationStore.setState({
      notifications: [notify('提示', '团队 a 已创建')],
    });
    expect([...result.sectionsWithNotifications.value]).toEqual([
      'team-agents',
    ]);

    useNotificationStore.setState({
      notifications: [notify('MANAGER 重启', '')],
    });
    expect([...result.sectionsWithNotifications.value]).toEqual(['managers']);

    useNotificationStore.setState({
      notifications: [notify('新消息', '聊天室有人找你')],
    });
    expect([...result.sectionsWithNotifications.value]).toEqual(['chat']);

    useNotificationStore.setState({
      notifications: [notify('Matrix', 'team manager')],
    });
    expect(
      [...result.sectionsWithNotifications.value].toSorted((a, b) =>
        a.localeCompare(b),
      ),
    ).toEqual(['chat', 'managers', 'team-agents']);
  });

  it('红点：已读的、超过 5 分钟的、不含关键词的都不算', () => {
    runtime.value = fakeRuntime({});
    useNotificationStore.setState({
      notifications: [
        notify('worker', '', { read: true }),
        notify('chat', '', { timestamp: Date.now() - 5 * 60 * 1000 - 1 }),
        notify('基础设施', 'k8s 节点告警'),
      ],
    });
    const { result } = renderComposable(() => useNavBadges());
    expect(result.sectionsWithNotifications.value.size).toBe(0);
  });
});

function context(partial: Partial<NavBadgeContext> = {}): NavBadgeContext {
  return {
    activeSection: null,
    countMap: {},
    sectionsWithNotifications: new Set<string>(),
    ...partial,
  };
}

describe('formatBadgeCount', () => {
  it('99 以内原样，超过写作 99+', () => {
    expect(formatBadgeCount(1)).toBe('1');
    expect(formatBadgeCount(99)).toBe('99');
    expect(formatBadgeCount(100)).toBe('99+');
    expect(formatBadgeCount(1234)).toBe('99+');
  });
});

describe('menuBadge（一级菜单）', () => {
  it('助手、我的团队、工作台显示数字', () => {
    const ctx = context({
      countMap: { chat: 2, 'my-teams': 120, 'my-workbench': 5 },
    });
    expect(menuBadge('chat', ctx)).toEqual({
      badge: '2',
      badgeType: 'normal',
      badgeVariants: 'primary',
    });
    expect(menuBadge('my-teams', ctx)?.badge).toBe('99+');
    expect(menuBadge('workbench', ctx)?.badge).toBe('5');
  });

  it('资产中心、成员与团队、管理不显示数字（子项的计数不上卷）', () => {
    const ctx = context({
      countMap: { managers: 3, models: 9, 'team-agents': 8 },
    });
    expect(menuBadge('assets', ctx)).toBeNull();
    expect(menuBadge('members', ctx)).toBeNull();
    expect(menuBadge('admin', ctx)).toBeNull();
  });

  it('计数为零时不显示', () => {
    expect(menuBadge('chat', context({ countMap: { chat: 0 } }))).toBeNull();
    expect(menuBadge('workbench', context())).toBeNull();
  });

  it('组内有新通知、不在该菜单下、没有数字 → 红点', () => {
    const dot = { badgeType: 'dot', badgeVariants: 'primary' };
    expect(
      menuBadge(
        'members',
        context({ sectionsWithNotifications: new Set(['team-agents']) }),
      ),
    ).toEqual(dot);
    expect(
      menuBadge(
        'members',
        context({ sectionsWithNotifications: new Set(['managers']) }),
      ),
    ).toEqual(dot);
    expect(
      menuBadge(
        'chat',
        context({ sectionsWithNotifications: new Set(['chat']) }),
      ),
    ).toEqual(dot);
  });

  it('当前就在该菜单下（含组内其他页、成员与团队容器页）不显示红点', () => {
    const sectionsWithNotifications = new Set(['chat', 'team-agents']);
    expect(
      menuBadge(
        'chat',
        context({ activeSection: 'chat', sectionsWithNotifications }),
      ),
    ).toBeNull();
    for (const activeSection of ['team-agents', 'humans', 'resources']) {
      expect(
        menuBadge(
          'members',
          context({ activeSection, sectionsWithNotifications }),
        ),
      ).toBeNull();
    }
    expect(
      menuBadge(
        'members',
        context({ activeSection: 'tasks', sectionsWithNotifications }),
      ),
    ).not.toBeNull();
  });

  it('有数字时数字优先，不叠红点', () => {
    expect(
      menuBadge(
        'chat',
        context({
          countMap: { chat: 4 },
          sectionsWithNotifications: new Set(['chat']),
        }),
      ),
    ).toEqual({ badge: '4', badgeType: 'normal', badgeVariants: 'primary' });
  });

  it('别的菜单的通知不串', () => {
    const ctx = context({ sectionsWithNotifications: new Set(['chat']) });
    expect(menuBadge('my-teams', ctx)).toBeNull();
    expect(menuBadge('workbench', ctx)).toBeNull();
    expect(menuBadge('members', ctx)).toBeNull();
  });
});

describe('pageBadge（分组下的子项）', () => {
  it('有计数的显示数字（上限 99+），没有的不显示', () => {
    const ctx = context({
      countMap: { managers: 150, 'my-workbench': 3, 'team-agents': 12 },
    });
    expect(pageBadge('team-agents', ctx)).toEqual({
      badge: '12',
      badgeType: 'normal',
      badgeVariants: 'primary',
    });
    expect(pageBadge('managers', ctx)?.badge).toBe('99+');
    expect(pageBadge('my-workbench', ctx)?.badge).toBe('3');
    expect(pageBadge('humans', ctx)).toBeNull();
    expect(pageBadge('tasks', ctx)).toBeNull();
  });
});

/** 独立模式 / 静态菜单：规范路径。 */
function canonicalMenus(): MenuRecordRaw[] {
  return atMenus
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
}

/** 宿主后端菜单：`/agentteams/menu/<菜单>[/<section>]`。 */
function hostMenus(): MenuRecordRaw[] {
  return atMenus.map((menu) => ({
    children:
      menu.kind === 'link'
        ? undefined
        : pagesOfMenu(menu.id).map((page) => ({
            name: page.menuTitle,
            path: `${AT_HOST_MENU_PREFIX}/${menu.id}/${page.section}`,
          })),
    name: menu.title,
    path: `${AT_HOST_MENU_PREFIX}/${menu.id}`,
  }));
}

function find(menus: MenuRecordRaw[], ...names: string[]): MenuRecordRaw {
  let list = menus;
  let found: MenuRecordRaw | undefined;
  for (const name of names) {
    found = list.find((menu) => menu.name === name);
    if (!found) throw new Error(`找不到菜单：${names.join(' / ')}`);
    list = found.children ?? [];
  }
  if (!found) throw new Error('未指定菜单');
  return found;
}

function badgeOf(menu: MenuRecordRaw) {
  return {
    badge: menu.badge,
    badgeType: menu.badgeType,
    badgeVariants: menu.badgeVariants,
  };
}

const NONE = {
  badge: undefined,
  badgeType: undefined,
  badgeVariants: undefined,
};

describe('applyNavBadges', () => {
  const ctx = context({
    activeSection: 'tasks',
    countMap: {
      chat: 2,
      managers: 1,
      'my-teams': 0,
      'my-workbench': 130,
      'team-agents': 6,
    },
    sectionsWithNotifications: new Set(['team-agents']),
  });

  for (const [label, build] of [
    ['规范路径（独立模式 / 静态菜单）', canonicalMenus],
    ['宿主后端菜单路径', hostMenus],
  ] as const) {
    it(`${label}：一级数字、子项数字、红点各就各位`, () => {
      const menus = applyNavBadges(build(), ctx);
      expect(badgeOf(find(menus, '助手'))).toEqual({
        badge: '2',
        badgeType: 'normal',
        badgeVariants: 'primary',
      });
      expect(badgeOf(find(menus, '我的团队'))).toEqual(NONE);
      expect(badgeOf(find(menus, '工作台'))).toEqual({
        badge: '99+',
        badgeType: 'normal',
        badgeVariants: 'primary',
      });
      expect(badgeOf(find(menus, '工作台', '待你处理')).badge).toBe('99+');
      expect(badgeOf(find(menus, '工作台', '任务看板'))).toEqual(NONE);
      expect(badgeOf(find(menus, '资产中心'))).toEqual(NONE);
      expect(badgeOf(find(menus, '成员与团队'))).toEqual({
        badge: undefined,
        badgeType: 'dot',
        badgeVariants: 'primary',
      });
      expect(badgeOf(find(menus, '成员与团队', '团队与Agent')).badge).toBe('6');
      expect(badgeOf(find(menus, '成员与团队', 'Managers')).badge).toBe('1');
      expect(badgeOf(find(menus, '成员与团队', '用户'))).toEqual(NONE);
    });
  }

  it('宿主菜单的「管理」组及其页面不带徽标', () => {
    const menus = applyNavBadges(
      hostMenus(),
      context({
        countMap: { overview: 5, resources: 5 },
        sectionsWithNotifications: new Set(['chat', 'team-agents']),
      }),
    );
    const admin = find(menus, '管理');
    expect(badgeOf(admin)).toEqual(NONE);
    for (const child of admin.children ?? []) {
      expect(child.badgeType).not.toBe('dot');
    }
  });

  it('不改入参；计数归零后重新打一遍徽标消失', () => {
    const source = canonicalMenus();
    const snapshot = structuredClone(source);
    const first = applyNavBadges(source, ctx);
    expect(source).toEqual(snapshot);
    expect(find(first, '助手').badge).toBe('2');
    const second = applyNavBadges(first, context());
    expect(badgeOf(find(second, '助手'))).toEqual(NONE);
    expect(badgeOf(find(second, '成员与团队'))).toEqual(NONE);
    expect(badgeOf(find(second, '成员与团队', '团队与Agent'))).toEqual(NONE);
  });

  it('宿主自己的菜单项原样保留（连同它自己的徽标）', () => {
    const foreign: MenuRecordRaw = {
      badge: 'new',
      badgeType: 'normal',
      children: [{ name: '用户管理', path: '/system/user' }],
      name: '系统管理',
      path: '/system',
    };
    const [system] = applyNavBadges([foreign], ctx);
    expect(system).toEqual(foreign);
  });

  it('路径末尾的 / 忽略', () => {
    const chatPath = pageBySection('chat')?.path ?? '';
    const [chat] = applyNavBadges(
      [{ name: '助手', path: `${chatPath}/` }],
      ctx,
    );
    expect(chat?.badge).toBe('2');
  });

  it('直达菜单按一级菜单的规则算（红点），不按子项规则', () => {
    const [chat] = applyNavBadges(
      [{ name: '助手', path: pageBySection('chat')?.path ?? '' }],
      context({ sectionsWithNotifications: new Set(['chat']) }),
    );
    expect(chat?.badgeType).toBe('dot');
  });
});

describe('restoreChatRoom（点「助手」恢复上次所在的会话）', () => {
  const rooms = [
    { access: 'joined', agentRole: 'leader', id: '!a:hs', name: 'a' },
    { access: 'not-joined', agentRole: 'leader', id: '!b:hs', name: 'b' },
  ] as unknown as Parameters<typeof restoreChatRoom>[0];

  beforeEach(() => {
    useHitlInboxStore.setState({ pendingChatRoomId: null });
    useSectionStore.setState({ activeSection: 'tasks' });
  });

  it('上次激活的房间是可进的助手会话：交给聊天页打开并切到助手', () => {
    useRoomMetaStore.setState({ activeRoomId: '!a:hs' });
    restoreChatRoom(rooms);
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe('!a:hs');
    expect(useSectionStore.getState().activeSection).toBe('chat');
  });

  it('上次激活的房间还没加入：不恢复', () => {
    useRoomMetaStore.setState({ activeRoomId: '!b:hs' });
    restoreChatRoom(rooms);
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
    expect(useSectionStore.getState().activeSection).toBe('tasks');
  });

  it('上次激活的不是助手会话（团队群聊等）或没有记录：不恢复', () => {
    useRoomMetaStore.setState({ activeRoomId: '!team-room:hs' });
    restoreChatRoom(rooms);
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();

    useRoomMetaStore.setState({ activeRoomId: null });
    restoreChatRoom(rooms);
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
    expect(useSectionStore.getState().activeSection).toBe('tasks');
  });
});
