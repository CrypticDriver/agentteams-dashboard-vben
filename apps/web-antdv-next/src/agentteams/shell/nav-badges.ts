import type { RoomInfo } from '@/components/dashboard/sections/chat/room-info';
import type { AtMenuId } from '@/routes';

/**
 * 侧栏徽标数据：原版外壳算好传给 `Sidebar` / `WorkspaceNavigation` 的
 * `countMap`、`sectionsWithNotifications`、`agentRooms`
 * （`agent-teams-dashboard.tsx` L137、L283-317）。
 *
 * 转写后侧栏是宿主的（独立模式下是 Vben 的菜单），这些数据做成可复用的组合式
 * 函数：数据来自应用级运行时（`@/core/runtime`）的常驻轮询与各 store，不另起
 * 请求；运行时没在跑时全部为零。`applyNavBadges()` 把它们按原版侧栏的显示规则
 * 写到 Vben 的 `MenuRecordRaw` 上（`badge` / `badgeType` / `badgeVariants`）。
 */
import type { ComputedRef } from 'vue';

import type { MenuRecordRaw } from '@vben/types';

import { computed } from 'vue';

import {
  canOpenConversation,
  withLeaderAccess,
} from '@/components/dashboard/sections/chat/agent-conversations';
import { buildRooms } from '@/components/dashboard/sections/chat/room-builders';
import { workspaceMenuFor } from '@/components/dashboard/workspace-navigation';
import { useRuntime } from '@/core/runtime';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useInviteStore } from '@/lib/matrix-invite-store';
import { useNotificationStore } from '@/lib/notification-store';
import { openChatRoom } from '@/lib/open-chat-room';
import { AT_HOST_MENU_PREFIX, atMenus, atPages } from '@/routes';

export interface NavBadges {
  /** 当前用户可进的助手会话（Leader 私聊、运维助手）；点「助手」恢复上次房间用。 */
  agentRooms: ComputedRef<RoomInfo[]>;
  /** section / 菜单 id → 计数：`team-agents`、`managers`、`chat`、`my-teams`、`my-workbench`。 */
  countMap: ComputedRef<Record<string, number>>;
  managerCount: ComputedRef<number>;
  /** 最近 5 分钟内有未读通知的 section（红点）。 */
  sectionsWithNotifications: ComputedRef<Set<string>>;
  teamCount: ComputedRef<number>;
  workerCount: ComputedRef<number>;
}

/**
 * 徽标数据。在组件 setup 或 effectScope 里调用；只读运行时与 store，不占用运行时
 * ——要让徽标在本模块页面之外也更新，调用方自己 `acquireRuntime()`。
 */
export function useNavBadges(): NavBadges {
  const runtime = useRuntime();
  const userLevel = useAgentTeamsStore((s) => s.userLevel);
  const sessionUser = useAgentTeamsStore((s) => s.sessionUser);
  const roomMeta = useRoomMetaStore((s) => s.meta);
  const invitePending = useInviteStore((s) => s.invites);
  const notifications = useNotificationStore((s) => s.notifications);

  const workers = computed(() => runtime.value?.workers.value);
  const teams = computed(() => runtime.value?.teams.value);
  const managers = computed(() => runtime.value?.managers.value);
  const joinedRooms = computed(
    () => runtime.value?.conversationAccess.joinedRooms.value,
  );
  const accessState = computed(
    () => runtime.value?.conversationAccess.state.value ?? 'disconnected',
  );

  const agentRooms = computed(() =>
    withLeaderAccess(
      buildRooms([], teams.value, managers.value),
      joinedRooms.value,
      accessState.value,
    ).filter(
      (room) =>
        room.access === 'joined' &&
        (room.agentRole === 'leader'
          ? room.team?.admin
            ? room.team.admin.name === sessionUser.value
            : userLevel.value >= 3
          : room.agentRole === 'operations' && userLevel.value >= 3),
    ),
  );

  const workerCount = computed(() => workers.value?.length ?? 0);
  const teamCount = computed(() => teams.value?.length ?? 0);
  const managerCount = computed(() => managers.value?.length ?? 0);
  const unreadRoomCount = computed(
    () =>
      agentRooms.value.filter(
        (room) => (roomMeta.value[room.id]?.unreadCount ?? 0) > 0,
      ).length,
  );
  // 邀请与通知留在各自的 store 里，运行时停了也还在；停了就不再计，免得宿主自己的
  // 页面上留着不再更新的数字和红点。
  const inviteCount = computed(() =>
    runtime.value ? Object.keys(invitePending.value).length : 0,
  );
  const chatCount = unreadRoomCount;
  const teamChatCount = computed(
    () =>
      (teams.value ?? []).filter(
        (team) =>
          joinedRooms.value?.includes(team.teamRoomID) &&
          (roomMeta.value[team.teamRoomID]?.unreadCount ?? 0) > 0,
      ).length + inviteCount.value,
  );
  // 「等我」徽标走统一口径（C-1），与待办横幅、我的工作台同一个数。
  const workbenchCount = computed(
    () => runtime.value?.pendingTally.value.total ?? 0,
  );

  const countMap = computed<Record<string, number>>(() => ({
    chat: chatCount.value,
    managers: managerCount.value,
    'my-teams': teamChatCount.value,
    'my-workbench': workbenchCount.value,
    'team-agents': teamCount.value + workerCount.value,
  }));

  const sectionsWithNotifications = computed(() => {
    const sectionSet = new Set<string>();
    if (!runtime.value) return sectionSet;
    const fiveMinutesAgo = Date.now() - 5 * 60 * 1000;
    notifications.value.forEach((n) => {
      if (!n.read && n.timestamp > fiveMinutesAgo) {
        const msg = `${n.title} ${n.message}`.toLowerCase();
        if (msg.includes('worker')) sectionSet.add('team-agents');
        if (msg.includes('团队') || msg.includes('team')) {
          sectionSet.add('team-agents');
        }
        if (msg.includes('manager')) sectionSet.add('managers');
        if (
          msg.includes('matrix') ||
          msg.includes('聊天') ||
          msg.includes('chat')
        ) {
          sectionSet.add('chat');
        }
      }
    });
    return sectionSet;
  });

  return {
    agentRooms,
    countMap,
    managerCount,
    sectionsWithNotifications,
    teamCount,
    workerCount,
  };
}

/** 写到 Vben 菜单项上的徽标字段（`MenuRecordRaw` 的同名字段）。 */
export interface NavBadge {
  badge?: string;
  badgeType: 'dot' | 'normal';
  badgeVariants: 'primary';
}

export interface NavBadgeContext {
  /** 当前所在 section（红点只打在不是当前所在的菜单上）；不在本模块页面时为 null。 */
  activeSection: null | string;
  countMap: Readonly<Record<string, number>>;
  sectionsWithNotifications: ReadonlySet<string>;
}

/** 原版的计数显示：超过 99 写作 `99+`。 */
export function formatBadgeCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}

function countBadge(count: number): NavBadge | null {
  return count > 0
    ? {
        badge: formatBadgeCount(count),
        badgeType: 'normal',
        badgeVariants: 'primary',
      }
    : null;
}

/**
 * 一级菜单的徽标（原版 `WorkspaceNavigation` 的 `count` / `notification`）：
 * - 只有助手、我的团队、工作台显示数字（工作台 = 「等我」总数）；
 * - 组内任一 section 有新通知、当前不在该菜单下、且没有数字时显示红点。
 * 原版侧栏没有的「管理」组不带徽标。
 */
export function menuBadge(
  menuId: AtMenuId,
  context: NavBadgeContext,
): NavBadge | null {
  const first = atMenus.find((menu) => menu.id === menuId)?.sections[0];
  const menu = first ? workspaceMenuFor(first) : undefined;
  if (!menu) return null;
  const count = ['chat', 'my-teams', 'my-workbench'].includes(menu.id)
    ? (context.countMap[menu.id] ?? 0)
    : 0;
  if (count > 0) return countBadge(count);
  const active =
    context.activeSection !== null &&
    menu.sections.includes(context.activeSection);
  const notification = menu.sections.some((section) =>
    context.sectionsWithNotifications.has(section),
  );
  return notification && !active
    ? { badgeType: 'dot', badgeVariants: 'primary' }
    : null;
}

/** 分组下子项的徽标（原版子项只有数字，没有红点）。 */
export function pageBadge(
  section: string,
  context: Pick<NavBadgeContext, 'countMap'>,
): NavBadge | null {
  return countBadge(context.countMap[section] ?? 0);
}

type BadgeTarget =
  | { kind: 'menu'; menu: AtMenuId }
  | { kind: 'page'; section: string };

/** 菜单路径 → 徽标对象；规范路径（独立模式 / 静态菜单）与宿主后端菜单路径都认。 */
const targetsByPath: ReadonlyMap<string, BadgeTarget> = (() => {
  const targets = new Map<string, BadgeTarget>();
  for (const page of atPages) {
    const target: BadgeTarget = { kind: 'page', section: page.section };
    targets.set(page.path, target);
    targets.set(`${AT_HOST_MENU_PREFIX}/${page.menu}/${page.section}`, target);
  }
  // 直达菜单（助手、我的团队）的路径就是页面路径，按一级菜单的规则算，后写覆盖。
  for (const menu of atMenus) {
    const target: BadgeTarget = { kind: 'menu', menu: menu.id };
    targets.set(menu.path, target);
    targets.set(`${AT_HOST_MENU_PREFIX}/${menu.id}`, target);
  }
  return targets;
})();

function targetOf(path: string): BadgeTarget | undefined {
  return targetsByPath.get(path.length > 1 ? path.replace(/\/+$/, '') : path);
}

/**
 * 给菜单树打上徽标，返回新树（不改入参）。不认识的菜单项（宿主自己的页面）
 * 原样保留；本模块的菜单项每次都重写三个徽标字段，计数归零时徽标随之消失。
 */
export function applyNavBadges(
  menus: readonly MenuRecordRaw[],
  context: NavBadgeContext,
): MenuRecordRaw[] {
  return menus.map((menu) => {
    const children = menu.children
      ? applyNavBadges(menu.children, context)
      : undefined;
    const target = targetOf(menu.path);
    if (!target) return children ? { ...menu, children } : menu;
    const badge =
      target.kind === 'menu'
        ? menuBadge(target.menu, context)
        : pageBadge(target.section, context);
    const next: MenuRecordRaw = {
      ...menu,
      badge: badge?.badge,
      badgeType: badge?.badgeType,
      badgeVariants: badge?.badgeVariants,
    };
    if (children) next.children = children;
    return next;
  });
}

/**
 * 点「助手」菜单后恢复上次所在的会话（原版 `WorkspaceNavigation` 的
 * `handleMenuClick`）：上次激活的房间仍是可进的助手会话时，把它交给聊天页打开。
 * 菜单自身的跳转由调用方负责，这里只做恢复。
 */
export function restoreChatRoom(agentRooms: readonly RoomInfo[]): void {
  const current = useRoomMetaStore.getState().activeRoomId;
  // ChatSection restores the account's last selection and verifies DM access.
  const room = agentRooms.find(
    (agent) => agent.id === current && canOpenConversation(agent),
  );
  if (room) openChatRoom(room.id);
}
