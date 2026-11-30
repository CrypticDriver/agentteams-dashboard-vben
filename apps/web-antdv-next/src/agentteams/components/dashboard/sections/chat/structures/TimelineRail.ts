import type { DisplayMessage } from '@/hooks/use-matrix';

import type { GroupedMessage } from '../grouper/MainGrouper';

import { formatTime } from '../format';

/**
 * `TimelineRail.vue` 的类型与纯函数（原版都在 TimelineRail.tsx 里；
 * SFC 不能具名导出，按转写约定放同名 `.ts`）。
 */
export interface TimelineRailHandle {
  /** Reports the data indices currently rendered in the viewport. */
  setRange: (_startIndex: number, _endIndex: number) => void;
}

export interface TimelineRailProps {
  items: GroupedMessage[];
}

/** A short conversation does not need a jump rail. */
export const MIN_ITEMS = 6;
/** Dash height and the fixed gap between dashes: the rail keeps this pitch. */
export const TICK_HEIGHT = 2;
export const TICK_GAP = 10;
const TICK_PITCH = TICK_HEIGHT + TICK_GAP;
/** Past this many dashes the buckets stop getting finer. */
const MAX_TICKS = 120;
/** Used before the rail has been measured (SSR, jsdom, first paint). */
const UNMEASURED_TICKS = 40;

export interface RailTick {
  index: number;
  count: number;
  label: string;
  unread: boolean;
  message: DisplayMessage | null;
}

/**
 * Dash count follows the rail height so the pitch stays constant: a tall
 * scroller gets a denser map instead of a handful of dashes stretched apart,
 * and the column never overflows its container.
 */
export function tickLimitFor(railHeight: number): number {
  if (railHeight <= 0) return UNMEASURED_TICKS;
  return Math.max(
    1,
    Math.min(MAX_TICKS, Math.floor((railHeight + TICK_GAP) / TICK_PITCH)),
  );
}

function messageOf(item: GroupedMessage): DisplayMessage | null {
  const entry = item as unknown as {
    gm?: GroupedMessage;
    message?: DisplayMessage;
  };
  return entry.gm?.message ?? entry.message ?? null;
}

function isReadMarker(item: GroupedMessage): boolean {
  return (item as unknown as { kind?: string }).kind === 'read-marker';
}

/**
 * The rail is a position map, not a 1:1 message list: rooms longer than the
 * dash budget are bucketed so one dash stands for a stretch of messages.
 */
export function buildTicks(
  items: GroupedMessage[],
  tickLimit: number,
): RailTick[] {
  if (items.length < MIN_ITEMS) return [];
  const bucketSize = Math.max(
    1,
    Math.ceil(items.length / Math.min(items.length, tickLimit)),
  );
  const ticks: RailTick[] = [];

  for (let start = 0; start < items.length; start += bucketSize) {
    const end = Math.min(start + bucketSize, items.length);
    const slice = items.slice(start, end);
    const unread = slice.some((item) => isReadMarker(item));
    const first = slice
      .map((item) => messageOf(item))
      .find((message) => message !== null);
    const span = end - start;
    const label = unread
      ? '未读消息'
      : first
        ? `${first.senderShort} · ${formatTime(first.timestamp)}${span > 1 ? `（${span} 条）` : ''}`
        : `第 ${start + 1} 条`;
    ticks.push({
      index: start,
      count: span,
      label,
      unread,
      message: first ?? null,
    });
  }

  return ticks;
}

/** 预览浮层里的完整时间戳（原版内联在 JSX 里）。 */
export function formatPreviewTimestamp(timestamp: number): string {
  return new Date(timestamp).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}
