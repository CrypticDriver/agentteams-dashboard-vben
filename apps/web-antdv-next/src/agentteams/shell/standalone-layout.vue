<script setup lang="ts">
/**
 * 独立运行模式（`VITE_AT_STANDALONE=true`）的外层布局：只有 Vben 的布局骨架，
 * 不调用宿主（yudao）的任何接口。
 *
 * 原版侧栏（`Sidebar` / `MobileSidebar` / `WorkspaceNavigation`）的外观不再渲染，
 * 行为落在 Vben 的布局上：
 * - 入口鉴权门未放行时不渲染布局，只渲染门的界面（原版登录页独占视口）；
 * - 回放页（原版 `app/replay/[id]`）是没有侧栏、没登录也能看的独立页面：不套布局、
 *   不过这里的门，直接渲染路由页面（要不要登录由 `at-page.vue` 按接口结果决定）；
 * - 菜单按等级 / `taskBoardVisible` 裁剪，并带数字徽标（上限 `99+`）与红点；
 * - 品牌区副标题「管理工作区 / 团队工作区」；
 * - 点「助手」恢复上次所在的会话；
 * - 侧栏底部的「设置」与页头的账号菜单（`{用户名} · {角色}`、退出登录）进顶栏的
 *   用户下拉（Vben 的侧栏没有底部插槽）。
 */
import type { MenuRecordRaw } from '@vben/types';

import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
import { RouterView, useRoute, useRouter } from 'vue-router';

import { BasicLayout, UserDropdown } from '@vben/layouts';
import { preferences } from '@vben/preferences';
import { useAccessStore } from '@vben/stores';

import { ensureThemeInstalled } from '@/components/theme/theme-provider';
import { useAccess } from '@/core/access';
import { effectiveSection, sectionOfRoute } from '@/core/router-bridge';
import { getSessionAdapter } from '@/core/session';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { AT_REPLAY_ROUTE_NAME, pageBySection } from '@/routes';
import { Settings } from '@lucide/vue';

import { useEntryGate } from './entry-gate';
import EntryGateView from './entry-gate-view.vue';
import { applyNavBadges, restoreChatRoom, useNavBadges } from './nav-badges';
import {
  filterStandaloneMenus,
  isMenuItemClick,
  rememberFullMenus,
} from './standalone-menu';

ensureThemeInstalled();

const { ready } = useEntryGate();

const route = useRoute();
const router = useRouter();
const accessStore = useAccessStore();
const { level } = useAccess();
const sessionUser = useAgentTeamsStore((s) => s.sessionUser);
const userLevel = useAgentTeamsStore((s) => s.userLevel);
const taskBoardVisible = useAgentTeamsStore((s) => s.taskBoardVisible);
const { agentRooms, countMap, sectionsWithNotifications } = useNavBadges();

// 路由守卫生成的完整侧栏菜单；按等级 / 开关过滤、打上徽标后再交给布局。
const allMenus: MenuRecordRaw[] = rememberFullMenus(accessStore.accessMenus);

const bare = computed(() => route.name === AT_REPLAY_ROUTE_NAME);

/** 当前路由对应的 section（等级不足时是实际呈现的那个）；非 section 路由为 null。 */
const routeSection = computed(() => sectionOfRoute(route));
const activeSection = computed(() =>
  routeSection.value === null
    ? null
    : effectiveSection(routeSection.value, level.value),
);

watch(
  [level, taskBoardVisible, countMap, sectionsWithNotifications, activeSection],
  ([currentLevel, taskBoard, counts, notified, active]) => {
    accessStore.setAccessMenus(
      applyNavBadges(
        filterStandaloneMenus(allMenus, {
          level: currentLevel,
          taskBoardVisible: taskBoard,
        }),
        {
          activeSection: active,
          countMap: counts,
          sectionsWithNotifications: notified,
        },
      ),
    );
  },
  { immediate: true },
);

// 原版 `Sidebar` 品牌区的副标题。
const workspaceLabel = computed(() =>
  userLevel.value >= 3 ? '管理工作区' : '团队工作区',
);

// 原版页头账号菜单的角色名（`header.tsx` 的 `levelLabel`）。
const levelLabel = computed(() => {
  if (userLevel.value === 3) return '管理员';
  if (userLevel.value === 2) return '团队成员';
  return '观察者';
});

const avatar = computed(() => preferences.app.defaultAvatar);

// 「设置」对话框由页面外壳渲染，所以只在 section 页面上给入口。
const userMenus = computed(() =>
  routeSection.value === null
    ? []
    : [
        {
          handler: () => useAgentTeamsStore.getState().openSettings(),
          icon: Settings,
          text: '设置',
        },
      ],
);

// 点「助手」：菜单自己完成跳转，这里在跳转之后恢复上次所在的会话。
const chatHref = computed(() => {
  const path = pageBySection('chat')?.path;
  return path ? router.resolve(path).href : null;
});

function handleDocumentClick(event: MouseEvent): void {
  if (!chatHref.value || !isMenuItemClick(event, chatHref.value)) return;
  // 捕获阶段先于菜单项自己的点击处理；推迟到它跳转之后再恢复（原版先
  // `onNavClick('chat')` 再 `openChatRoom`）。
  setTimeout(() => restoreChatRoom(agentRooms.value), 0);
}

onMounted(() => {
  document.addEventListener('click', handleDocumentClick, true);
});
onBeforeUnmount(() => {
  document.removeEventListener('click', handleDocumentClick, true);
});

async function handleLogout() {
  await getSessionAdapter().logout();
}
</script>

<template>
  <div v-if="bare" class="at-standalone-bare">
    <RouterView />
  </div>
  <EntryGateView v-else-if="!ready" />
  <BasicLayout v-else @clear-preferences-and-logout="handleLogout">
    <template #logo-text>
      <span class="at-standalone-brand">
        <span class="at-standalone-brand__name">AgentTeams</span>
        <span class="at-standalone-brand__workspace">{{ workspaceLabel }}</span>
      </span>
    </template>
    <template #user-dropdown>
      <UserDropdown
        :avatar
        :menus="userMenus"
        :tag-text="sessionUser ? levelLabel : ''"
        :text="sessionUser ?? ''"
        @logout="handleLogout"
        @clear-preferences-and-logout="handleLogout"
      />
    </template>
  </BasicLayout>
</template>

<style>
/* 回放页不在 Vben 布局里：内容区高度按整个视口算（布局留下的变量可能是旧值）。 */
.at-standalone-bare {
  --vben-content-height: 100dvh;
}

/*
 * 品牌区在 Vben 的布局里（不在 `.at-root` 之内），所以不用本模块的原子类，
 * 颜色取宿主的主题变量。
 */
.at-standalone-brand {
  display: block;
  min-width: 0;
  line-height: 1.2;
}

.at-standalone-brand__name {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: -0.025em;
  white-space: nowrap;
}

.at-standalone-brand__workspace {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 0.75rem;
  font-weight: 400;
  color: hsl(var(--muted-foreground));
  white-space: nowrap;
}
</style>
