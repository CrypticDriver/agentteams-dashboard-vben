<script setup lang="ts">
import type {
  HumanResponse,
  ManagerResponse,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';

import type { SearchResult } from './command-palette';
import type { CreateAction, DeploymentMode } from './nav-items';

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import PluginToolbarButtons from '@/components/plugins/plugin-toolbar-buttons.vue';
import { useTheme } from '@/components/theme/theme-provider';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { setHash } from '@/core/router-bridge';
import { getSessionAdapter } from '@/core/session';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { openChatRoom } from '@/lib/open-chat-room';
import {
  Contrast,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Sun,
  UserCircle,
  Zap,
} from '@lucide/vue';

import { useGlobalSearch } from './command-palette';
import CommandPalette from './command-palette.vue';
import GlobalWorkStatus from './global-work-status.vue';
import {
  createActions as defaultCreateActions,
  isCreateActionVisible,
} from './nav-items';
import NotificationPopover from './notification-popover.vue';

/**
 * 原版 `DashboardHeader`。回调 props 改为 emits；`searchInputRef` 改为
 * `defineExpose({ focusSearch, searchInput })`。
 *
 * 外壳落进 Vben 布局后多出的两个开关（默认都保持原版行为）：
 * - `showMobileMenu`：侧栏由 Vben 接管时不再需要「打开导航菜单」按钮；
 * - `showUserMenu`：独立模式下账号菜单挪到 Vben 顶栏的用户下拉里。
 */
const props = withDefaults(
  defineProps<{
    createActions?: readonly CreateAction[];
    humans?: HumanResponse[];
    isConnected: boolean;
    isRefreshingAll: boolean;
    managerCount: number;
    managers?: ManagerResponse[];
    mode?: DeploymentMode | null;
    searchQuery: string;
    showMobileMenu?: boolean;
    showUserMenu?: boolean;
    teamCount: number;
    teams?: TeamResponse[];
    versionString: string | undefined;
    workerCount: number;
    workers?: WorkerResponse[];
  }>(),
  {
    createActions: () => defaultCreateActions,
    humans: undefined,
    managers: undefined,
    mode: undefined,
    showMobileMenu: true,
    showUserMenu: true,
    teams: undefined,
    workers: undefined,
  },
);

const emit = defineEmits<{
  navClick: [sectionId: string];
  openMobileMenu: [];
  openSettings: [];
  refreshAll: [];
  searchChange: [query: string];
}>();

const { resolvedTheme, setTheme, locked: themeLocked } = useTheme();
const inputRef = ref<InstanceType<typeof Input> | null>(null);
const debouncedQuery = ref(props.searchQuery);
const paletteOpen = ref(false);

function searchInputEl(): HTMLInputElement | null {
  return inputRef.value?.el ?? null;
}

// 只在命令面板真的打开时才拉四类新实体（方案 v3 C-2）：
// 顶栏不输字的时候不该多带两份后台请求。
const searchResults = useGlobalSearch(
  debouncedQuery,
  () => props.workers,
  () => props.teams,
  () => props.managers,
  () => props.humans,
  { enabled: paletteOpen },
);
const userLevel = useAgentTeamsStore((s) => s.userLevel);
const sessionUser = useAgentTeamsStore((s) => s.sessionUser);

// 退出登录：清服务端 session（at_dash_sess + 残留 _hi_sess）→ 回登录页。
function handleLogout() {
  void getSessionAdapter().logout();
}

const levelLabel = computed(() => {
  if (userLevel.value === 3) return '管理员';
  if (userLevel.value === 2) return '团队成员';
  return '观察者';
});

const visibleActions = computed(() =>
  props.createActions.filter((action) =>
    isCreateActionVisible(action, props.mode, undefined, userLevel.value),
  ),
);

// Cycle through the built-in themes: light → dark → high-contrast → light.
function cycleTheme() {
  const order = ['light', 'dark', 'high-contrast'];
  const index = order.indexOf(resolvedTheme.value.id);
  setTheme(order[(index + 1) % order.length] as string);
}
const themeLabel = computed(
  () => resolvedTheme.value.nameZh || resolvedTheme.value.name,
);

watch(
  debouncedQuery,
  (query, _previous, onCleanup) => {
    const timer = setTimeout(() => {
      emit('searchChange', query);
    }, 300);
    onCleanup(() => clearTimeout(timer));
  },
  { immediate: true },
);

function handleKeyDown(e: KeyboardEvent) {
  const input = searchInputEl();
  const isCmdOrCtrl = e.metaKey || e.ctrlKey;
  if (isCmdOrCtrl && e.key === 'k') {
    e.preventDefault();
    input?.focus();
  }
  if (e.key === 'Escape' && document.activeElement === input) {
    input?.blur();
  }
}

onMounted(() => window.addEventListener('keydown', handleKeyDown));
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeyDown));

function handleBlur() {
  // Delay closing so click events on results can fire
  setTimeout(() => {
    paletteOpen.value = false;
  }, 200);
}

function handleSelect(result: SearchResult) {
  if (result.roomId) {
    openChatRoom(result.roomId);
  }
  // 单一导航路径（C-1 定的规矩）：生产者只写 hash，由路由桥解析。带深链参数的
  // 命中（?project= / ?loop= / ?entity=）必须走这条路，否则 navClick 写的规范
  // hash 会把它覆盖掉，参数就丢了。
  if (result.hash) {
    setHash(result.hash);
  } else {
    emit('navClick', result.section);
  }
  debouncedQuery.value = '';
  paletteOpen.value = false;
  searchInputEl()?.blur();
}

function handleAction(action: CreateAction) {
  // 精确深链（如团队与Agent 的 tab）优先；其余仍走 section 导航。
  if (action.hash) setHash(action.hash);
  else emit('navClick', action.section);
}

defineExpose({
  focusSearch: () => searchInputEl()?.focus(),
  /** 原版 `searchInputRef.current`。 */
  searchInput: searchInputEl,
});
</script>

<template>
  <header
    class="h-14 shrink-0 border-b border-border bg-background flex items-center gap-1 px-3 sm:gap-3 sm:px-6 sticky top-0 z-30"
  >
    <Button
      v-if="props.showMobileMenu"
      variant="ghost"
      size="icon"
      class="md:hidden"
      aria-label="打开导航菜单"
      @click="emit('openMobileMenu')"
    >
      <Menu class="w-5 h-5" aria-hidden="true" />
    </Button>

    <div
      class="min-w-0 flex-1 max-w-sm"
      :class="
        paletteOpen
          ? 'absolute inset-x-3 top-3 z-40 sm:relative sm:inset-auto'
          : 'relative'
      "
    >
      <Search
        class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground z-10"
        :class="paletteOpen ? 'block' : 'hidden sm:block'"
      />
      <Input
        ref="inputRef"
        v-model:value="debouncedQuery"
        placeholder="搜索 Agent、任务和工具…"
        aria-label="搜索工作区"
        class="pl-9 h-9 rounded-lg border-border bg-muted/30 shadow-none focus-visible:bg-background"
        :class="paletteOpen ? '' : 'max-sm:sr-only'"
        @focus="paletteOpen = true"
        @blur="handleBlur"
      />
      <CommandPalette
        v-if="paletteOpen && searchResults.length > 0"
        :results="searchResults"
        @select="handleSelect"
        @close="paletteOpen = false"
      />
    </div>

    <GlobalWorkStatus
      v-if="props.isConnected"
      @nav-click="(section: string) => emit('navClick', section)"
    />

    <DropdownMenu>
      <DropdownMenuTrigger>
        <Button
          variant="outline"
          size="sm"
          class="h-9 gap-1.5 text-sm"
          aria-label="创建"
        >
          <Zap class="w-3.5 h-3.5" />
          <span class="hidden sm:inline">创建</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" class="w-48">
        <DropdownMenuLabel>快速操作</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          v-for="action in visibleActions"
          :key="action.id"
          class="cursor-pointer"
          @click="handleAction(action)"
        >
          <component :is="action.icon" class="w-4 h-4" />
          {{ action.label }}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>

    <div class="ml-auto flex items-center gap-1 sm:gap-2">
      <Tooltip>
        <TooltipTrigger>
          <Button
            variant="ghost"
            size="icon"
            class="h-9 w-9"
            :disabled="props.isRefreshingAll"
            aria-label="刷新所有数据"
            @click="emit('refreshAll')"
          >
            <RefreshCw
              class="h-4 w-4"
              :class="props.isRefreshingAll ? 'animate-spin' : ''"
            />
          </Button>
        </TooltipTrigger>
        <TooltipContent>刷新所有数据</TooltipContent>
      </Tooltip>

      <!-- Plugin-contributed toolbar buttons (extension point: toolbar) -->
      <PluginToolbarButtons />

      <!-- 连接状态独立展示，版本信息保留在说明中。 -->
      <Tooltip>
        <TooltipTrigger>
          <span
            class="hidden items-center gap-1.5 text-sm sm:inline-flex"
            :class="
              props.isConnected ? 'text-status-done' : 'text-status-waiting'
            "
          >
            <span
              class="size-1.5 rounded-full"
              :class="
                props.isConnected ? 'bg-status-done' : 'bg-status-waiting'
              "
              aria-hidden="true"
            ></span>
            {{ props.isConnected ? '在线' : '离线' }}
          </span>
        </TooltipTrigger>
        <TooltipContent>
          {{ props.isConnected ? '平台服务已连接' : '平台服务未连接' }}
          <div v-if="props.versionString" class="text-xs opacity-80">
            版本 v{{ props.versionString }}
          </div>
        </TooltipContent>
      </Tooltip>

      <NotificationPopover />

      <DropdownMenu v-if="sessionUser && props.showUserMenu">
        <DropdownMenuTrigger>
          <Button
            variant="ghost"
            size="sm"
            class="h-9 gap-2 px-2 text-sm"
            :aria-label="sessionUser"
          >
            <UserCircle class="h-4 w-4" />
            <span class="hidden sm:inline max-w-[120px] truncate">{{
              sessionUser
            }}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-52">
          <DropdownMenuLabel>当前账号</DropdownMenuLabel>
          <div class="px-2 py-1.5 text-xs text-muted-foreground">
            {{ sessionUser }} · {{ levelLabel }}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            class="text-red-600 dark:text-red-400 focus:text-red-600 dark:focus:text-red-400"
            @click="handleLogout"
          >
            <LogOut class="mr-2 h-4 w-4" />
            退出登录
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Tooltip>
        <TooltipTrigger>
          <Button
            variant="ghost"
            size="icon"
            :disabled="themeLocked"
            class="h-9 w-9"
            aria-label="切换主题"
            @click="cycleTheme"
          >
            <Contrast
              v-if="resolvedTheme.id === 'high-contrast'"
              class="h-4 w-4"
            />
            <Moon v-else-if="resolvedTheme.base === 'dark'" class="h-4 w-4" />
            <Sun v-else class="h-4 w-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>切换主题（当前：{{ themeLabel }}）</TooltipContent>
      </Tooltip>

      <Button
        variant="ghost"
        size="icon"
        class="h-9 w-9"
        aria-label="打开设置"
        @click="emit('openSettings')"
      >
        <Settings class="w-4 h-4" aria-hidden="true" />
      </Button>
    </div>
  </header>
</template>
