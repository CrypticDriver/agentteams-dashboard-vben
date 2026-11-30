import type { DisplayMessage, RoomMember } from '@/hooks/use-matrix';
import type { TeamResponse } from '@/lib/agentteams-api';
import type { WorkerSessionState } from '@/lib/worker-session-state';

import type { WorkerFileOption } from './WorkersFilesSidebar';

/**
 * `RoomContextPanel.vue` 的类型（原版在 RoomContextPanel.tsx 里；
 * SFC 不能具名导出，按转写约定放同名 `.ts`）。
 */
export type RoomContextTab = 'files' | 'members' | 'tasks' | 'thread';

/**
 * 原版 `onTabChange` / `onClose` / `onSelectWorker` / `onOpenThread` 是事件
 * `tabChange(tab)` / `close()` / `selectWorker(worker | null)` / `openThread(message)`。
 */
export interface RoomContextPanelProps {
  showMembers?: boolean;
  roomId: string;
  team?: TeamResponse;
  activeTab: RoomContextTab;
  roomMembers: RoomMember[];
  senderStatusMap: Record<string, WorkerSessionState>;
  workerOptions: WorkerFileOption[];
  effectiveSelectedWorker: null | string;
  selectedIsTeamShared: boolean;
  activeThread: DisplayMessage | null;
  threadRoots: DisplayMessage[];
  memberMap?: Record<string, string>;
  workerMatrixUserIds?: string[];
}
