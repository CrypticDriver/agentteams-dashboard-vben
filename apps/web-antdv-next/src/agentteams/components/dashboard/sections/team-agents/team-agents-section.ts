import type {
  CreateTeamRequest,
  CreateWorkerRequest,
} from '@/lib/agentteams-api';

import type { ComputedRef, MaybeRefOrGetter, Ref, ShallowRef } from 'vue';

import type {
  TeamAgentsInitialIntent,
  TeamAgentsLayout,
} from './team-agents-logic';

import {
  computed,
  onMounted,
  onScopeDispose,
  onUnmounted,
  ref,
  shallowRef,
  toValue,
  watch,
} from 'vue';

import { agentteamsApi } from '@/lib/agentteams-api';
import { hashForSection } from '@/lib/nav-hash';
import { useIsMutating, useQuery } from '@tanstack/vue-query';

import {
  layoutForWidth,
  teamAgentsInitialIntentFromHash,
} from './team-agents-logic';

export const TEAM_AGENTS_HASH = hashForSection('team-agents');

export const EMPTY_TEAM: CreateTeamRequest = {
  name: '',
  leader: { name: '' },
  workerNames: [],
};
export const EMPTY_WORKER: CreateWorkerRequest = {
  name: '',
  runtime: 'openclaw',
};

/**
 * 统一选择（F1：无页签、无「选择→抽屉」路径）——列表里点谁，详情区就
 * 内联渲染谁的唯一面板（TeamSettingsPanel / WorkerDetailPanel /
 * ManagerDetailPanel，F7 单一实现）。
 */
export type TeamAgentsSelection =
  | { kind: 'manager'; name: string }
  | { kind: 'team'; name: string }
  | { kind: 'worker'; name: string };

// ── 初始选择意图的交接 ──
// 原版把 `?tab=` 从 hash 上抹掉不会重建页面；宿主（Vben）内容区按完整地址
// 给页面定 key，同一动作会让本页被重新挂载一次，新实例读到的地址已无
// `?tab=`，agents 意图就丢了。抹地址前把意图放到这里，紧接着挂载的实例取走
// （只取一次；地址必须正是合并页基址；超过时限作废，免得宿主不重挂载时
// 留到下一次进入本页）。
const INTENT_HANDOFF_TTL_MS = 3000;
let intentHandoff: null | { at: number; intent: TeamAgentsInitialIntent } =
  null;

export function handOverInitialIntent(intent: TeamAgentsInitialIntent): void {
  intentHandoff = { intent, at: Date.now() };
}

/** 仅测试用：清掉尚未被取走的交接。 */
export function resetInitialIntentHandoff(): void {
  intentHandoff = null;
}

/** 本次挂载的初始选择意图：交接来的优先，否则按 hash 解析（同原版）。 */
export function takeInitialIntent(hash: string): TeamAgentsInitialIntent {
  const handed = intentHandoff;
  intentHandoff = null;
  if (
    handed &&
    hash === `#${TEAM_AGENTS_HASH}` &&
    Date.now() - handed.at <= INTENT_HANDOFF_TTL_MS
  ) {
    return handed.intent;
  }
  return teamAgentsInitialIntentFromHash(hash);
}

export function useTeamAgentsLayout(): Ref<TeamAgentsLayout> {
  // SSR 首帧固定 wide（服务端/客户端一致），挂载后按真实宽度切换。
  const layout = ref<TeamAgentsLayout>('wide');
  const sync = () => {
    layout.value = layoutForWidth(window.innerWidth);
  };
  onMounted(() => {
    sync();
    window.addEventListener('resize', sync);
  });
  onUnmounted(() => window.removeEventListener('resize', sync));
  return layout;
}

/**
 * 团队行「待决策」计数（A1）：插件用一次聚合请求（attentionPendingByRoom），
 * Dashboard 代理只有按团队的 GET /teams/{name}/attention —— 逐队懒查，
 * 30s 缓存不轮询；404（旧控制器未部署）= 无数据，整枚徽章不显（诚实降级）。
 */
export function useTeamAttentionCount(
  teamName: MaybeRefOrGetter<string>,
): ComputedRef<number> {
  const { data } = useQuery({
    queryKey: computed(
      () => ['agentteams-team-attention', toValue(teamName)] as const,
    ),
    queryFn: () => agentteamsApi.getTeamAttention(toValue(teamName)),
    enabled: computed(() => Boolean(toValue(teamName))),
    staleTime: 30_000,
    retry: 1,
    throwOnError: false,
  });
  return computed(() => data.value?.count ?? 0);
}

/**
 * 详情面板用的「选中对象」：选中项在写操作进行中从列表里消失时，先沿用
 * 上一份对象，等写操作结束（再过一个宏任务）仍不在才交还 null（→ A6 空态）。
 *
 * 原版没有这一层，转写必须加：详情面板里的删除成功回调（Worker 是
 * `mutate(name, { onSuccess })`，团队是 `await mutateAsync` 之后）要通知
 * 本页清空选择。React 下列表数据的重渲染排在 setTimeout(0)，回调先到；
 * vue-query 的列表 ref 是同步更新、Vue 在微任务里就卸载面板——卸载后
 * mutate 级回调不再触发、emit 也被丢弃，页面会停在「所选 … 已不在最新
 * 数据中」而不是原版的清空选择。
 */
export function useHeldWhileMutating<T extends { name: string }>(
  current: () => null | T,
  selectedName: () => null | string,
): Readonly<ShallowRef<null | T>> {
  const mutating = useIsMutating();
  const held: ShallowRef<null | T> = shallowRef(null);
  let release: ReturnType<typeof setTimeout> | undefined;
  watch(
    [current, selectedName, mutating],
    ([item, name, pending]) => {
      clearTimeout(release);
      release = undefined;
      if (item) {
        held.value = item;
        return;
      }
      if (!held.value || held.value.name !== name) {
        held.value = null;
        return;
      }
      if (pending > 0) return;
      // 写操作刚结束：它的 promise 续体（面板里的 emit）都在本轮微任务里，
      // 下一个宏任务再放手。
      release = setTimeout(() => {
        held.value = null;
      }, 0);
    },
    { immediate: true, flush: 'sync' },
  );
  onScopeDispose(() => clearTimeout(release));
  return held;
}
