import type { DagNodeColor } from '@/components/dashboard/project-dag-svg';
import type {
  BoardTask,
  ProjectStatus,
  TaskStatus,
} from '@/hooks/use-task-board';

import type { Component } from 'vue';

import {
  AlertTriangle,
  ChevronUp,
  CircleCheck,
  CircleX,
  Clock,
  Eye,
  Loader2,
  RotateCcw,
} from '@lucide/vue';

// ----- Status config -----

export interface TaskStatusColumn {
  color: string; // tailwind text/bg
  description: string;
  icon: Component;
  key: TaskStatus;
  label: string;
}

export const TASK_STATUS_COLUMNS: TaskStatusColumn[] = [
  {
    key: 'pending',
    label: '待办',
    description: 'Manager 拆分但尚未派发',
    color: 'text-muted-foreground bg-muted border-border',
    icon: Clock,
  },
  {
    key: 'assigned',
    label: '已派发',
    description: '已发给 Worker,等待首次心跳',
    color: 'text-foreground bg-muted border-border',
    icon: ChevronUp,
  },
  {
    key: 'in_progress',
    label: '进行中',
    description: 'Worker 正在执行',
    color: 'text-status-running bg-status-running/5 border-status-running/15',
    icon: Loader2,
  },
  {
    key: 'submitted',
    label: '待验收',
    description: '已提交结果，等待验收',
    color: 'text-status-waiting bg-status-waiting/5 border-status-waiting/15',
    icon: CircleCheck,
  },
  {
    key: 'completed',
    label: '已完成',
    description: 'Worker 报完成,Manager 已确认',
    color: 'text-status-done bg-status-done/5 border-status-done/15',
    icon: CircleCheck,
  },
  {
    key: 'revision',
    label: '需修订',
    description: 'Manager 验收未通过,打回重做',
    color: 'text-status-waiting bg-status-waiting/5 border-status-waiting/15',
    icon: RotateCcw,
  },
  {
    key: 'failed',
    label: '失败',
    description: '执行失败,需要人工介入',
    color: 'text-status-failed bg-status-failed/5 border-status-failed/15',
    icon: CircleX,
  },
  {
    key: 'blocked',
    label: '阻塞',
    description: '等待依赖项完成或外部解锁',
    color: 'text-status-waiting bg-status-waiting/5 border-status-waiting/15',
    icon: AlertTriangle,
  },
  {
    key: 'unknown',
    label: '未知',
    description: '状态未知',
    color: 'text-muted-foreground bg-muted border-border',
    icon: Eye,
  },
];

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  planning: '规划中',
  active: '进行中',
  paused: '已暂停',
  completed: '已完成',
  unknown: '未知',
};

export const OUTCOME_LABEL: Record<
  NonNullable<BoardTask['outcome']>,
  string
> = {
  SUCCESS: '成功',
  SUCCESS_WITH_NOTES: '成功 (附注)',
  REVISION_NEEDED: '需修订',
  BLOCKED: '阻塞',
};

export const MARKER_LABEL: Record<string, string> = {
  ' ': '待办',
  '~': '进行中',
  x: '完成',
  '!': '阻塞',
  '→': '需修订',
};

// ----- Helpers -----

export function shortId(id: string, head = 14): string {
  if (id.length <= head) return id;
  return `${id.slice(0, head)}…`;
}

export function displayTime(epochMs: number): string {
  if (!epochMs) return '—';
  const d = new Date(epochMs);
  const now = Date.now();
  const diff = now - epochMs;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
}

export function findManagerByMatrixId(
  managers: { matrixUserID?: string; name: string }[],
  sender: string,
): string | undefined {
  if (!sender) return undefined;
  return managers.find((m) => m.matrixUserID === sender)?.name;
}

export function findWorkerByName(
  workers: { matrixUserID?: string; name: string; team?: string }[],
  name: string,
): undefined | { matrixUserID: string; name: string; team: string } {
  if (!name) return undefined;
  const exact = workers.find((w) => w.name === name);
  if (exact)
    return {
      name: exact.name,
      matrixUserID: exact.matrixUserID || '',
      team: exact.team || '',
    };
  const byMatrix = workers.find((w) => w.matrixUserID === name);
  if (byMatrix)
    return {
      name: byMatrix.name,
      matrixUserID: byMatrix.matrixUserID || '',
      team: byMatrix.team || '',
    };
  return undefined;
}

// ----- Project DAG view -----

export const DAG_NODE_FILL: Record<string, DagNodeColor> = {
  pending: {
    fill: 'rgba(148,163,184,0.12)',
    stroke: '#94a3b8',
    text: '#94a3b8',
  },
  assigned: {
    fill: 'rgba(148,163,184,0.18)',
    stroke: '#94a3b8',
    text: '#cbd5e1',
  },
  in_progress: {
    fill: 'rgba(139,92,246,0.16)',
    stroke: '#8b5cf6',
    text: '#a78bfa',
  },
  revision: {
    fill: 'rgba(245,158,11,0.14)',
    stroke: '#f59e0b',
    text: '#fbbf24',
  },
  completed: {
    fill: 'rgba(16,185,129,0.14)',
    stroke: '#10b981',
    text: '#34d399',
  },
  failed: { fill: 'rgba(239,68,68,0.14)', stroke: '#ef4444', text: '#f87171' },
  blocked: {
    fill: 'rgba(249,115,22,0.14)',
    stroke: '#f97316',
    text: '#fdba74',
  },
  unknown: {
    fill: 'rgba(148,163,184,0.08)',
    stroke: '#64748b',
    text: '#94a3b8',
  },
};

// ----- Main section -----

export type ViewMode = 'kanban' | 'projects';

export type ProjectSort = 'name' | 'time_asc' | 'time_desc';

export const TASKS_VIEW_KEY = 'agentteams:tasks-view';
export const TASKS_PROJECT_KEY = 'agentteams:tasks-selected-project';

export const isTasksViewMode = (raw: unknown): raw is ViewMode =>
  raw === 'kanban' || raw === 'projects';

// null = no explicit selection (the board auto-shows the first project);
// only non-empty strings are restored from storage.
export const isProjectIdOrNone = (raw: unknown): raw is null | string =>
  raw === null || (typeof raw === 'string' && raw.length > 0);

export interface TaskMetaDetail {
  deliverables?: Array<
    string | { description?: string; name?: string; path?: string }
  >;
  description?: string;
  result_path?: string;
  result_summary?: string;
  spec_path?: string;
  status?: string;
  summary?: string;
}
