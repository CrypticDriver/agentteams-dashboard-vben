import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

/**
 * `team-settings-panel.vue` 的 props。
 *
 * 对原版 `TeamSettingsPanelProps` 的差异：`onChanged` / `onDeleted` 改为事件
 * `@changed` / `@deleted`（删除成功后：抽屉 = 关抽屉；内联页 = 清选中回落）。
 */
export interface TeamSettingsPanelProps {
  /** 全部团队（判定未归属 Worker 的引用集）。 */
  allTeams?: TeamResponse[];
  modelOptions: ModelSelectionOption[];
  sessionIssue?: null | string;
  team: TeamResponse;
  userLevel: number;
  workers: WorkerResponse[];
}
