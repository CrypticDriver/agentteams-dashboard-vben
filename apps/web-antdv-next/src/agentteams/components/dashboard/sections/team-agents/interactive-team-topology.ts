import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

/**
 * 对原版 `InteractiveTeamTopologyProps` 的差异：`onOpenWorker` /
 * `onOpenTeamSettings` 改为事件 `@open-worker` / `@open-team-settings`；
 * `onOpenMillforge` / `onBack` 是「传没传」决定渲染的回调，保留为函数 prop。
 */
export interface InteractiveTeamTopologyProps {
  /** Agent 列表点进来的 Worker：行高亮，便于对照拓扑。 */
  highlightWorkerName?: null | string;
  /** narrow 单栏：返回团队列表。 */
  onBack?: () => void;
  /** 拓扑头部的千锻入口（对齐插件 TeamSection：卡在 header 下、成员列表上）。 */
  onOpenMillforge?: (_team: TeamResponse) => void;
  /** 全局搜索词：团队名命中保留全部成员，成员名命中只保留命中行。 */
  searchQuery?: string;
  team: TeamResponse;
  /** Dashboard 会话等级：3 = 管理员（插件侧 L1），行内「拉起就绪」仅 L1 可见。 */
  userLevel?: number;
  workers: undefined | WorkerResponse[];
}

export function roleBadgeClass(role: 'critic' | 'leader' | 'worker'): string {
  if (role === 'leader') return 'border-primary/40 bg-primary/10 text-primary';
  if (role === 'critic')
    return 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400';
  return 'border-border bg-muted/40 text-muted-foreground';
}
