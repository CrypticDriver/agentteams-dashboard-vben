/**
 * Split out of `hooks/use-task-board.ts`: board types + the pure
 * `boardTaskToEntry` mapper. `hooks/use-task-board.ts` re-exports them.
 */
import type { TaskEntry } from '@/lib/task-store';

/** Mirrors the server's TaskBoardTask / TaskBoardProject / PlanItem. */
export interface PlanItem {
  marker: string;
  taskId?: string;
  owner?: string;
  text: string;
  inProgress: boolean;
  done: boolean;
  blocked: boolean;
}

export interface PhasePlan {
  heading: string;
  items: PlanItem[];
}

export type TaskStatus =
  | 'assigned'
  | 'blocked'
  | 'completed'
  | 'failed'
  | 'in_progress'
  | 'pending'
  | 'revision'
  | 'submitted'
  | 'unknown';

export type ProjectStatus =
  | 'active'
  | 'completed'
  | 'paused'
  | 'planning'
  | 'unknown';

export type TaskOutcome =
  | 'BLOCKED'
  | 'REVISION_NEEDED'
  | 'SUCCESS'
  | 'SUCCESS_WITH_NOTES'
  | null;

export interface BoardTask {
  runId: string;
  title: string;
  status: TaskStatus;
  assignedTo: string;
  projectId?: string;
  roomId: string;
  dependsOn: string[];
  createdAt: number;
  completedAt?: number;
  outcome: TaskOutcome;
  spec?: string;
  source: string;
}

export interface BoardProject {
  runId: string;
  name: string;
  status: ProjectStatus;
  roomId: string;
  /** Controller team scoping (D5 API source only); absent for MinIO boards. */
  teamId?: string;
  leader?: string;
  workers: string[];
  phases: PhasePlan[];
  createdAt: number;
  completedAt?: number;
  source: string;
}

export interface TeamTasksResponse {
  tasks: BoardTask[];
  projects: BoardProject[];
  scannedKeys: string[];
  matchedPrefixes: string[];
  bucket: null | string;
  scannedAt: number;
  error?: string;
}

/** Convert a BoardTask to the legacy TaskEntry shape used by the live store. */
export function boardTaskToEntry(task: BoardTask): TaskEntry {
  return {
    runId: task.runId,
    title: task.title,
    status: task.status,
    roomId: task.roomId,
    senderMatrixUserId: task.assignedTo,
    subagents: [],
    steps: [],
    createdAt: task.createdAt,
    updatedAt: task.completedAt ?? task.createdAt,
  };
}
