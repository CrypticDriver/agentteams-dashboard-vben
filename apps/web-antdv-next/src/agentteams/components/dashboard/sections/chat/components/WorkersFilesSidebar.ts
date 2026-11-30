import type { TeamResponse } from '@/lib/agentteams-api';

/**
 * `WorkersFilesSidebar.vue` 的类型（原版在 WorkersFilesSidebar.tsx 里；
 * SFC 不能具名导出，按转写约定放同名 `.ts`）。
 */
export interface WorkerFileOption {
  userId: string;
  workerName: string;
  label: string;
}

/** 原版 `onSelectWorker` 是 `selectWorker(worker | null)` 事件。 */
export interface FilesPanelProps {
  team?: TeamResponse;
  workerOptions: WorkerFileOption[];
  effectiveSelectedWorker: null | string;
  selectedIsTeamShared: boolean;
}
