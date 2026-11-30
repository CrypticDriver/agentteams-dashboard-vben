<script setup lang="ts">
/**
 * 原版 `AgentTeamsDashboard`（外壳）。转写后每个路由页面各挂一份（由
 * `shell/at-page.vue` 在入口鉴权门放行后渲染），所以：
 *
 * - 与当前显示哪个 section 无关的常驻副作用（轮询、Matrix 长轮询、插件系统、
 *   搜索词、「刷新所有数据」）在应用级运行时 `@/core/runtime` 里，这里只读；
 * - 侧栏交给宿主布局（独立模式是 Vben 的菜单，见 `shell/standalone-layout.vue`
 *   与 `shell/nav-badges.ts`），`Sidebar` / `MobileSidebar` 不在这里渲染；
 * - 当前 section 由路由决定（`section` prop），`setActiveSection` 经 section
 *   store → 路由桥带动导航；
 * - `host:section-changed` 由 `installAgentTeams()` 挂的 `router.afterEach` 发。
 *
 * 其余（工具栏、两条横幅、面包屑、内容区、页脚、全局设置弹窗、全局快捷键、
 * section 守卫、延迟颜色、「上次刷新」文案）逐条照原版。
 */
import {
  computed,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  watch,
} from 'vue';

import PluginRouteView from '@/components/plugins/plugin-route-view.vue';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useAccess } from '@/core/access';
import { effectiveSection } from '@/core/router-bridge';
import { useRuntime } from '@/core/runtime';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useInviteStore } from '@/lib/matrix-invite-store';
import { useMatrixStore } from '@/lib/matrix-store';
import { useNotificationStore } from '@/lib/notification-store';
import { usePluginRoutes } from '@/lib/plugins/extension-store';
import { usePluginRegistry } from '@/lib/plugins/registry';
import { isPluginSectionId, parsePluginSectionId } from '@/lib/plugins/types';
import { provideSearch } from '@/lib/search-context';
import { isStandaloneMode } from '@/shell/mode';
import { resolveSection } from '@/shell/section-registry';
import { ChevronRight as ChevronSep, Home } from '@lucide/vue';

import ConnectionBanner from './connection-banner.vue';
import DashboardFooter from './footer.vue';
import DashboardHeader from './header.vue';
import MobileQuickBar from './mobile-quick-bar.vue';
import {
  createActions,
  isCreateActionVisible,
  isNavItemVisible,
  navItems,
} from './nav-items';
import PendingBanner from './pending-banner.vue';
import SectionErrorBoundary from './section-error-boundary.vue';
import SectionSkeleton from './section-skeleton.vue';
import SettingsDialog from './settings-dialog.vue';
import { useActiveSection } from './use-active-section';
import { workspaceMenuFor, workspaceMenus } from './workspace-navigation';

import '@/styles/index.css';

import styles from './workspace.module.css';

const props = defineProps<{
  /** 本页的 section id（`@/routes` 清单里的 id 或插件 section id）。 */
  section: string;
}>();

const runtime = useRuntime();
const standalone = isStandaloneMode();
const { setActiveSection } = useActiveSection();
const { level: userLevel } = useAccess();

/** 等级不足的页面换成「成员与团队」（原版 `levelHidden` → `ResourcesSection`）。 */
const activeSection = computed(() =>
  effectiveSection(props.section, userLevel.value),
);
const isConversationSection = computed(
  () => activeSection.value === 'chat' || activeSection.value === 'my-teams',
);
const mode = computed(() => runtime.value?.deployment.mode.value);
const modeLoading = computed(
  () => runtime.value?.deployment.isLoading.value ?? true,
);
const headerRef = ref<InstanceType<typeof DashboardHeader> | null>(null);
// FUNC-06: subscribe per-field. Matrix sync bumps isSyncing/lastSyncedAt
// and the connection probe bumps connectionLatency on every poll — a
// selector-less subscription re-rendered the entire shell (and every
// section below it) each time.
const isConnected = useAgentTeamsStore((s) => s.isConnected);
const controllerUrl = useAgentTeamsStore((s) => s.controllerUrl);
const connectionLatency = useAgentTeamsStore((s) => s.connectionLatency);
const reconnectInterval = useAgentTeamsStore((s) => s.reconnectInterval);
const taskBoardVisible = useAgentTeamsStore((s) => s.taskBoardVisible);
const sessionUser = useAgentTeamsStore((s) => s.sessionUser);
const matrixLoggedIn = useMatrixStore((s) => s.isLoggedIn);
const matrixSyncing = useMatrixStore((s) => s.isSyncing);
const notifications = useNotificationStore((s) => s.notifications);
const roomMeta = useRoomMetaStore((s) => s.meta);
const invitePending = useInviteStore((s) => s.invites);

function openSettings() {
  useAgentTeamsStore.getState().openSettings();
}

// 搜索词是应用级的（原版 `SearchProvider` 包在整个外壳外面，切页不丢）：这里给
// 本页的后代提供 context，值与运行时那一份双向同步。
const search = provideSearch();
watch(
  () => runtime.value?.search.searchQuery.value,
  (query) => {
    if (query !== undefined && query !== search.searchQuery.value) {
      search.searchQuery.value = query;
    }
  },
  { immediate: true },
);
watch(search.searchQuery, (query) => {
  const shared = runtime.value?.search;
  if (shared && shared.searchQuery.value !== query) {
    shared.setSearchQuery(query);
  }
});

const versionData = computed(() => runtime.value?.version.value);
const workers = computed(() => runtime.value?.workers.value);
const teams = computed(() => runtime.value?.teams.value);
const managers = computed(() => runtime.value?.managers.value);
const humans = computed(() => runtime.value?.humans.value);
const isRefreshingAll = computed(
  () => runtime.value?.isRefreshingAll.value ?? false,
);

// Plugin system: discover + activate plugins once per session（运行时里）。
const pluginRoutes = usePluginRoutes();
const pluginsReady = usePluginRegistry((s) => s.ready);
const isPluginSection = computed(() => isPluginSectionId(activeSection.value));

const visibleNavItems = computed(() =>
  navItems.filter((item) =>
    isNavItemVisible(item, mode.value, taskBoardVisible.value, userLevel.value),
  ),
);

const visibleCreateActions = computed(() =>
  createActions.filter((action) =>
    isCreateActionVisible(
      action,
      mode.value,
      taskBoardVisible.value,
      userLevel.value,
    ),
  ),
);

// 同一时刻可能有多份外壳在（keep-alive 标签页）；全局快捷键、section 守卫和
// 全局设置弹窗只由当前显示的那一份负责。
const shellActive = ref(true);
onActivated(() => {
  shellActive.value = true;
});
onDeactivated(() => {
  shellActive.value = false;
});

// Guard active section: fall back to overview if the current section is
// hidden in this mode or points at a plugin route that no longer exists.
watch(
  [
    () => props.section,
    visibleNavItems,
    mode,
    modeLoading,
    pluginsReady,
    pluginRoutes,
    userLevel,
    shellActive,
  ],
  () => {
    if (!shellActive.value) return;
    if (modeLoading.value) return;
    const section = props.section;
    if (isPluginSectionId(section)) {
      // Wait for plugin discovery to finish before judging the route missing.
      if (!pluginsReady.value) return;
      const parsed = parsePluginSectionId(section);
      const exists =
        parsed !== null &&
        pluginRoutes.value.some(
          (r) =>
            r.pluginId === parsed.pluginId &&
            r.contribution.id === parsed.routeId,
        );
      if (!exists) setActiveSection('overview');
      return;
    }
    if (!visibleNavItems.value.some((n) => n.id === section)) {
      // Flag-hidden sections (taskBoard beta toggle) keep their route
      // reachable per the agentteams-store contract: "hidden = the nav item
      // is removed, the section route still works if navigated to directly".
      // The projects section was merged into tasks (use-active-section
      // aliases #projects -> #tasks), so it never reaches this check.
      // Mode-hidden, unknown or privileged sections fall back; flag-hidden routes remain reachable.
      const known = navItems.find((n) => n.id === section);
      const modeHidden =
        !known ||
        (!!known.modes && !!mode.value && !known.modes.includes(mode.value));
      const levelHidden = !!known?.minLevel && userLevel.value < known.minLevel;
      if (modeHidden || levelHidden) {
        setActiveSection(levelHidden ? 'resources' : 'overview');
      }
    }
  },
  { immediate: true },
);

function handleKeyDown(e: KeyboardEvent) {
  const isCmdOrCtrl = e.metaKey || e.ctrlKey;

  if (isCmdOrCtrl) {
    // Ctrl+1..4 follows the four primary destinations.
    if (e.key >= '1' && e.key <= '4') {
      e.preventDefault();
      const index = Number.parseInt(e.key, 10) - 1;
      const menu = workspaceMenus[index];
      if (menu) {
        setActiveSection(menu.id);
      }
    }
    return;
  }

  const focusedElement = document.activeElement;
  if (!(focusedElement instanceof HTMLElement)) return;

  const focusedSection = focusedElement.dataset.navSection;
  if (!focusedSection) return;

  if (e.key === 'Enter' && focusedSection) {
    e.preventDefault();
    focusedElement.click();
    return;
  }

  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;

  const buttons = [
    ...(focusedElement
      .closest('aside')
      ?.querySelectorAll<HTMLElement>('[data-nav-section]') ?? []),
  ].filter((button) => !button.closest('[hidden]'));
  const currentIndex = buttons.indexOf(focusedElement);
  const nextIndex = currentIndex + (e.key === 'ArrowDown' ? 1 : -1);
  if (currentIndex === -1 || nextIndex < 0 || nextIndex >= buttons.length)
    return;
  const target = buttons[nextIndex];
  if (target) {
    e.preventDefault();
    target.focus();
  }
}

let keyListening = false;
function listenKeys(on: boolean) {
  if (on === keyListening) return;
  keyListening = on;
  if (on) window.addEventListener('keydown', handleKeyDown);
  else window.removeEventListener('keydown', handleKeyDown);
}
onMounted(() => listenKeys(true));
onActivated(() => listenKeys(true));
onDeactivated(() => listenKeys(false));
onBeforeUnmount(() => listenKeys(false));

const activeItem = computed(() =>
  navItems.find((n) => n.id === activeSection.value),
);
const resolved = computed(() => resolveSection(activeSection.value));
const activePluginRoute = computed(() => {
  const parsed = parsePluginSectionId(activeSection.value);
  if (!parsed) return null;
  return (
    pluginRoutes.value.find(
      (r) =>
        r.pluginId === parsed.pluginId && r.contribution.id === parsed.routeId,
    ) ?? null
  );
});
const activeLabel = computed(() =>
  isPluginSection.value
    ? (activePluginRoute.value?.contribution.title ?? '插件页面')
    : activeItem.value?.label || '总览',
);
const activeMenu = computed(() => workspaceMenuFor(activeSection.value));

const workerCount = computed(() => workers.value?.length ?? 0);
const teamCount = computed(() => teams.value?.length ?? 0);
const managerCount = computed(() => managers.value?.length ?? 0);

const latencyText = computed(() =>
  connectionLatency.value === null ? '--' : `${connectionLatency.value}ms`,
);
const latencyColor = computed(() => {
  const latency = connectionLatency.value;
  if (latency === null) return 'text-muted-foreground';
  if (latency < 100) return 'text-emerald-500';
  if (latency < 300) return 'text-amber-500';
  return 'text-red-500';
});

// 原版的「上次刷新」文案在外壳每次渲染时现算（没有自己的定时器）：外壳订阅的
// 任一状态变了就重算一遍。这里把那些状态收成一个计数，文案依赖它。
const renderTick = ref(0);
watch(
  [
    activeSection,
    mode,
    modeLoading,
    isConnected,
    controllerUrl,
    connectionLatency,
    reconnectInterval,
    taskBoardVisible,
    userLevel,
    sessionUser,
    matrixLoggedIn,
    matrixSyncing,
    notifications,
    search.searchQuery,
    versionData,
    workers,
    teams,
    managers,
    humans,
    () => runtime.value?.conversationAccess.joinedRooms.value,
    () => runtime.value?.conversationAccess.state.value,
    pluginRoutes,
    pluginsReady,
    roomMeta,
    invitePending,
    () => runtime.value?.pendingTally.value,
    isRefreshingAll,
  ],
  () => {
    renderTick.value += 1;
  },
);
const lastRefreshText = computed(() => {
  void renderTick.value;
  const lastRefreshTime = runtime.value?.lastRefreshTime.value ?? new Date();
  const now = Date.now();
  const diff = now - lastRefreshTime.getTime();
  if (diff < 5000) return '刚刚';
  if (diff < 60_000) return `${Math.floor(diff / 1000)}秒前`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}分钟前`;
  return lastRefreshTime.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  });
});

function handleNavClick(sectionId: string) {
  setActiveSection(sectionId);
}

function handleRefreshAll() {
  void runtime.value?.refreshAll();
}

function focusSearch() {
  headerRef.value?.focusSearch();
}

// 模板的根节点必须是元素：`TooltipProvider` 只渲染插槽（Fragment），原版把它
// 放在最外层；这里挪到根 `<div>` 之内（DOM 相同，后代照样拿得到它的 context）。
// 外壳是路由页面的根，宿主布局用 `<Transition mode="out-in">` 包路由页面，
// Fragment 根离场时不会触发 `afterLeave`，切页之后内容区会一直是空白。
</script>

<template>
  <div
    class="at-root at-page flex flex-col overflow-hidden bg-background"
    :class="styles.workspace"
    :data-section="activeSection"
  >
    <TooltipProvider :delay-duration="300">
      <div class="flex flex-1 min-h-0">
        <!-- 窄屏底部常驻栏（C-6）：抽屉仍是完整导航，这里只放三个主路径入口。
             搜索项复用已有机制——聚焦顶栏搜索框即打开命令面板（与 ⌘/Ctrl+K 同路）。
             只在独立模式渲染：宿主模式下底部归宿主布局。 -->
        <MobileQuickBar v-if="standalone" @search="focusSearch" />

        <div
          class="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-background"
          :class="
            standalone
              ? 'pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0'
              : ''
          "
        >
          <DashboardHeader
            ref="headerRef"
            :is-connected="isConnected"
            :worker-count="workerCount"
            :team-count="teamCount"
            :manager-count="managerCount"
            :version-string="versionData?.controller"
            :is-refreshing-all="isRefreshingAll"
            :search-query="search.searchQuery.value"
            :mode="mode"
            :create-actions="visibleCreateActions"
            :workers="workers"
            :teams="teams"
            :managers="managers"
            :humans="humans"
            :show-mobile-menu="false"
            :show-user-menu="!standalone"
            @search-change="search.setSearchQuery"
            @nav-click="handleNavClick"
            @refresh-all="handleRefreshAll"
            @open-settings="openSettings"
          />

          <ConnectionBanner />
          <PendingBanner />

          <!--
            Single tree for every section. The chat layout only differs in
            that it bypasses the breadcrumb + scrollable <main> wrapper and
            fills the whole column. The footer is hidden in chat mode to give
            chat the full height.
          -->
          <div
            class="flex-1 flex flex-col min-h-0"
            :class="isConversationSection ? '' : 'bg-background'"
          >
            <div
              v-if="!isConversationSection"
              class="px-5 py-3 md:px-6 bg-background"
            >
              <nav
                class="flex items-center gap-1.5 text-sm text-muted-foreground"
              >
                <Home class="w-3.5 h-3.5" />
                <ChevronSep class="w-3 h-3" />
                <span class="font-medium text-foreground">AgentTeams</span>
                <ChevronSep class="w-3 h-3" />
                <template v-if="activeMenu && activeMenu.label !== activeLabel">
                  <span>{{ activeMenu.label }}</span>
                  <ChevronSep class="w-3 h-3" />
                </template>
                <span>{{ activeLabel }}</span>
              </nav>
            </div>

            <div
              v-if="isConversationSection"
              class="flex-1 flex flex-col min-h-0"
            >
              <SectionErrorBoundary :section-name="activeLabel">
                <Suspense>
                  <component
                    :is="resolved.component"
                    :key="activeSection"
                    v-bind="resolved.props"
                  />
                  <template #fallback>
                    <SectionSkeleton />
                  </template>
                </Suspense>
              </SectionErrorBoundary>
            </div>
            <main
              v-else
              class="flex-1 overflow-y-auto custom-scrollbar p-5 md:px-6 md:pb-6 md:pt-3"
            >
              <div
                :key="activeSection"
                class="mx-auto w-full max-w-[1440px] at-section-enter"
              >
                <SectionErrorBoundary :section-name="activeLabel">
                  <Suspense>
                    <PluginRouteView
                      v-if="isPluginSection"
                      :section-id="activeSection"
                    />
                    <component
                      :is="resolved.component"
                      v-else
                      v-bind="resolved.props"
                    />
                    <template #fallback>
                      <SectionSkeleton />
                    </template>
                  </Suspense>
                </SectionErrorBoundary>
              </div>
            </main>
          </div>

          <DashboardFooter
            v-if="!isConversationSection"
            :is-connected="isConnected"
            :connection-latency="connectionLatency"
            :controller-url="controllerUrl"
            :reconnect-interval="reconnectInterval"
            :last-refresh-text="lastRefreshText"
            :latency-color="latencyColor"
            :latency-text="latencyText"
            :matrix-logged-in="matrixLoggedIn"
            :matrix-syncing="matrixSyncing"
          />
        </div>
      </div>

      <SettingsDialog v-if="shellActive" />
    </TooltipProvider>
  </div>
</template>
