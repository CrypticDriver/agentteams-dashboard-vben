import type { PendingTally } from '@/lib/hitl-inbox';

/**
 * 应用级运行时：原版外壳 `AgentTeamsDashboard` 顶层那些「与当前显示哪个 section
 * 无关、始终运行」的副作用（盘点 02 §1.4 / §10.1）。
 *
 * 原版外壳整个应用只挂一次；转写后每个路由页面各有一份外壳（`shell/at-page.vue`），
 * 所以这些副作用收在这里，脱离任何组件，在保存下来的应用上下文 + 独立
 * `effectScope` 里运行：
 *
 * 1. 请求配置（接口基址、缺省会话适配器）；
 * 2. `initAgentTeamsStoreEffects()`（自动重连定时器）；
 * 3. `installBundledPlugins()`（内置插件登记）；
 * 4. 常驻组合式函数：健康检查、版本、workers / teams / managers / humans 轮询、
 *    部署模式、已加入房间、Matrix `/sync` 长轮询、phase 监视、待处理计数、插件
 *    系统初始化、搜索词；
 * 5. 挂载时一次的 `checkConnection()`。
 *
 * 引用计数：鉴权门就绪的页面挂载时 `acquireRuntime()`、卸载时调用返回的释放函数。
 * 计数归零后给 `RUNTIME_GRACE_MS` 的宽限（路由切换时旧页面先卸载、新页面后挂载），
 * 期间没有新页面进来才停掉 scope —— 轮询与 Matrix 长轮询随之停止。独立运行模式
 * 下每个路由都是本模块页面，运行时自然常驻；宿主模式下离开本模块 5 秒后停。
 * 宿主要让它在别的页面也常驻（菜单徽标），在自己的布局里 `acquireRuntime()`。
 */
import type { ComputedRef, EffectScope, Ref, ShallowRef } from 'vue';

import { effectScope, ref, shallowReadonly, shallowRef, watch } from 'vue';

import {
  __resetRuntimeContextForTests,
  ensureRequestConfigured,
  getRuntimeApp,
} from '@/core/runtime-context';
import { useHumans } from '@/hooks/use-agentteams-humans';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useAgentTeamsStatus } from '@/hooks/use-agentteams-status';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useVersion } from '@/hooks/use-agentteams-version';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useChatRoomAccess } from '@/hooks/use-chat-room-access';
import { useDeploymentMode } from '@/hooks/use-deployment-mode';
import { useGlobalMatrixSync } from '@/hooks/use-global-matrix-sync';
import { usePendingTally } from '@/hooks/use-pending-tally';
import { usePhaseWatcher } from '@/hooks/use-phase-watcher';
import { usePluginSystem } from '@/hooks/use-plugin-system';
import {
  initAgentTeamsStoreEffects,
  useAgentTeamsStore,
} from '@/lib/agentteams-store';
import { installBundledPlugins } from '@/plugins';
import { useQueryClient } from '@tanstack/vue-query';

export { ensureRequestConfigured, setRuntimeApp } from '@/core/runtime-context';

/** 计数归零到真正停掉之间的宽限。 */
export const RUNTIME_GRACE_MS = 5000;

/** 搜索词（原版 `SearchProvider` 的 context 值）。 */
export interface RuntimeSearch {
  searchQuery: Ref<string>;
  setSearchQuery: (query: string) => void;
}

/** 运行时对外暴露的常驻数据；外壳、菜单徽标都从这里读，不各自再起一份轮询。 */
export interface AgentTeamsRuntime {
  /** 已加入房间集合（`useChatRoomAccess()`）。 */
  conversationAccess: ReturnType<typeof useChatRoomAccess>;
  /** 部署模式（`useDeploymentMode()`）。 */
  deployment: ReturnType<typeof useDeploymentMode>;
  humans: ReturnType<typeof useHumans>['data'];
  /** 「刷新所有数据」进行中。 */
  isRefreshingAll: Ref<boolean>;
  /** 最近一次数据刷新时间（页脚「上次刷新」）。 */
  lastRefreshTime: Ref<Date>;
  managers: ReturnType<typeof useManagers>['data'];
  /** 「等我」计数（`usePendingTally()`）。 */
  pendingTally: ComputedRef<PendingTally>;
  /** 失效全部 `agentteams-*` / `matrix-*` 查询（原版 `handleRefreshAll`）。 */
  refreshAll: () => Promise<void>;
  search: RuntimeSearch;
  teams: ReturnType<typeof useTeams>['data'];
  version: ReturnType<typeof useVersion>['data'];
  workers: ReturnType<typeof useWorkers>['data'];
}

/** 启动顺序固定，见文件头。必须在应用上下文 + effectScope 里调用。 */
function bootRuntime(): AgentTeamsRuntime {
  ensureRequestConfigured();
  initAgentTeamsStoreEffects();
  installBundledPlugins();

  // 原版外壳顶层的调用顺序（`agent-teams-dashboard.tsx` L108-148）。
  const searchQuery = ref('');
  const search: RuntimeSearch = {
    searchQuery,
    setSearchQuery: (query) => {
      searchQuery.value = query;
    },
  };
  const { data: version } = useVersion();
  usePhaseWatcher();
  // 返回值原版就没人读（盘点 02 §1.4），只保留每 15 s 一次的健康检查。
  useAgentTeamsStatus();
  useGlobalMatrixSync();
  const { data: workers } = useWorkers();
  const { data: teams } = useTeams();
  const { data: managers } = useManagers();
  const { data: humans } = useHumans();
  const deployment = useDeploymentMode();
  const conversationAccess = useChatRoomAccess();
  usePluginSystem();
  const pendingTally = usePendingTally();

  // Update last refresh time when queries refetch
  const lastRefreshTime = ref(new Date());
  watch([workers, teams, managers], ([w, t, m]) => {
    if (w !== undefined || t !== undefined || m !== undefined) {
      lastRefreshTime.value = new Date();
    }
  });

  const queryClient = useQueryClient();
  const isRefreshingAll = ref(false);
  async function refreshAll(): Promise<void> {
    isRefreshingAll.value = true;
    try {
      await queryClient.invalidateQueries({
        predicate: (query) => {
          const key = query.queryKey[0];
          return (
            typeof key === 'string' &&
            (key.startsWith('agentteams-') || key.startsWith('matrix-'))
          );
        },
      });
      lastRefreshTime.value = new Date();
    } finally {
      isRefreshingAll.value = false;
    }
  }

  // Check connection on mount
  void useAgentTeamsStore.getState().checkConnection();

  return {
    conversationAccess,
    deployment,
    humans,
    isRefreshingAll,
    lastRefreshTime,
    managers,
    pendingTally,
    refreshAll,
    search,
    teams,
    version,
    workers,
  };
}

const current = shallowRef<AgentTeamsRuntime | null>(null);
let scope: EffectScope | null = null;
let holders = 0;
let graceTimer: null | ReturnType<typeof setTimeout> = null;

function clearGrace(): void {
  if (graceTimer === null) return;
  clearTimeout(graceTimer);
  graceTimer = null;
}

function start(): void {
  const run = () => {
    const next = effectScope(true);
    scope = next;
    try {
      current.value = next.run(bootRuntime) ?? null;
    } catch (error) {
      next.stop();
      scope = null;
      current.value = null;
      throw error;
    }
  };
  const app = getRuntimeApp();
  if (app) app.runWithContext(run);
  else run();
}

function stop(): void {
  clearGrace();
  scope?.stop();
  scope = null;
  current.value = null;
}

/**
 * 占用运行时（没在跑就启动），返回释放函数（可重复调用，只算一次）。
 * 最后一个占用者释放后宽限 `RUNTIME_GRACE_MS`，期间没有新的占用才停。
 */
export function acquireRuntime(): () => void {
  holders += 1;
  clearGrace();
  if (!scope) {
    try {
      start();
    } catch (error) {
      holders -= 1;
      throw error;
    }
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders -= 1;
    if (holders > 0) return;
    clearGrace();
    graceTimer = setTimeout(() => {
      graceTimer = null;
      if (holders === 0) stop();
    }, RUNTIME_GRACE_MS);
  };
}

/** 当前运行时（响应式）；没在跑时为 null。 */
export function useRuntime(): Readonly<ShallowRef<AgentTeamsRuntime | null>> {
  return shallowReadonly(current);
}

/** 当前运行时快照。 */
export function getRuntime(): AgentTeamsRuntime | null {
  return current.value;
}

export function isRuntimeRunning(): boolean {
  return scope !== null;
}

/** Test hook: 立刻停掉并清空占用计数、应用上下文与请求配置标记。 */
export function __resetRuntimeForTests(): void {
  holders = 0;
  stop();
  __resetRuntimeContextForTests();
}
