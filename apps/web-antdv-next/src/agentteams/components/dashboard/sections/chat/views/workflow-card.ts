import type { WorkflowItem } from '@/lib/a2ui/workflow';

export const COMPLETE_STATUSES = new Set(['completed', 'done', 'success']);
export const ERROR_STATUSES = new Set([
  'canceled',
  'cancelled',
  'error',
  'failed',
]);

export function itemLabel(item: WorkflowItem, fallback: string) {
  return item.title || item.name || item.id || fallback;
}

export function statusLabel(status?: string) {
  if (!status) return '等待中';
  if (COMPLETE_STATUSES.has(status)) return '已完成';
  if (ERROR_STATUSES.has(status || '')) return '失败';
  if (status === 'in_progress' || status === 'running') return '进行中';
  return status;
}

export function statusBadgeClassName(status?: string) {
  if (COMPLETE_STATUSES.has(status || ''))
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400';
  if (ERROR_STATUSES.has(status || ''))
    return 'bg-red-500/15 text-red-700 dark:text-red-400';
  return 'bg-violet-500/15 text-violet-700 dark:text-violet-400';
}
