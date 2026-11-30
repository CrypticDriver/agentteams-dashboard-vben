// 「子会话」卡各子组件共用的非组件导出（原版在 project-spawns-panel.tsx 文件顶部）。
import type {
  SpawnMessagesResponse,
  SpawnStatus,
} from '@/lib/agentteams-projects-api';

export const STATUS_META: Record<
  SpawnStatus,
  { badge: string; dot: string; label: string }
> = {
  running: {
    label: '进行中',
    dot: 'bg-emerald-500',
    badge:
      'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  },
  idle: {
    label: '待命',
    dot: 'bg-amber-500',
    badge:
      'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400',
  },
  done: {
    label: '已完成',
    dot: 'bg-muted-foreground/40',
    badge: 'border-border bg-muted/40 text-muted-foreground',
  },
};

/** RFC3339 → "MM-DD HH:mm" (local); unparseable input is shown verbatim. */
export function fmtSpawnTime(value?: string): string {
  if (!value) return '';
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return value;
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Enter / Space activation for the native toggles; preventDefault stops the
 * browser from firing a second synthetic click for the same keystroke.
 */
export function activationKeyDown(toggle: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    toggle();
  };
}

export type MessagesState =
  | { data: SpawnMessagesResponse; kind: 'ok' }
  | { kind: 'empty' }
  | { kind: 'error'; message: string }
  | { kind: 'forbidden' }
  | { kind: 'loading' };
