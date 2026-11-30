import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

/**
 * 原版的 `onOpenChange` / `onChanged` / `onDeleted` 在这里是
 * `update:open` / `changed` / `deleted` 事件，不在 props 里。
 */
export interface TeamDrawerProps {
  team: null | TeamResponse;
  /** 全部团队（判定未归属 Worker 的引用集）。 */
  allTeams?: TeamResponse[];
  workers: WorkerResponse[];
  modelOptions: ModelSelectionOption[];
  sessionIssue?: null | string;
  userLevel: number;
}
