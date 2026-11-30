import type { ClassProp } from '@/components/ui/_shared/types';

import type { GroupedMessage } from '../grouper/MainGrouper';

/**
 * `ScrollPanel.vue` 与 `ScrollPanel-virtual-list.vue` 共用的类型、常量与纯函数
 * （原版都在 ScrollPanel.tsx 里；SFC 不能具名导出，按转写约定放同名 `.ts`）。
 */
export interface ScrollPanelHandle {
  scrollToBottom: (_options?: { smooth?: boolean }) => void;
  scrollToIndex: (_index: number) => void;
  /** Scrolls the first timeline item whose key matches (read-marker divider, message id/event id). */
  scrollToItem: (_key: string) => void;
}

/**
 * 原版 `itemContent` / `emptyContent` 是节点 prop，这里是同名插槽；
 * `onLoadMore` / `onAtBottomChange` 是 `loadMore` / `atBottomChange` 事件。
 */
export interface ScrollPanelProps {
  items: GroupedMessage[];
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  loading?: boolean;
  /** 原版 `className`：落在滚动容器（虚拟列表根）上，不是外层包裹 div。 */
  class?: ClassProp;
}

/**
 * How close to the bottom counts as "at bottom". While the user is within this
 * window new messages keep the list pinned to the latest message; scrolling
 * further up pauses the auto-follow (matching the v1.2.0 behavior).
 */
export const BOTTOM_THRESHOLD = 100;

/**
 * Virtualized lists identify items by number, not by React key. When a page
 * of older messages is prepended the numbers shift, so Virtuoso must be told
 * through `firstItemIndex`; otherwise the viewport jumps to the top and the
 * scroll position appears to "stick" or get lost.
 */
export const FIRST_ITEM_INDEX = 1_000_000;

/**
 * A programmatic jump (rail dash, reply anchor, unread divider) animates for a
 * few hundred milliseconds. Until it lands, the list still reports "at bottom",
 * so an appended message would re-pin the view to the latest message and drag
 * the user back down. Bottom-follow stays suppressed for this window after a jump.
 */
export const JUMP_FOLLOW_WINDOW_MS = 900;

/** 原版 `increaseViewportBy={{ top: 600, bottom: 600 }}`。 */
export const VIEWPORT_OVERSCAN_PX = 600;

/** 跳转后的高亮持续时间（原版内联的 1800）。 */
export const HIGHLIGHT_MS = 1800;

export function keyOf(item: GroupedMessage, index: number): string {
  const timelineItem = item as unknown as { gm?: GroupedMessage; key?: string };
  return String(
    timelineItem.key ??
      timelineItem.gm?.message.id ??
      (item as Partial<GroupedMessage>).message?.id ??
      index,
  );
}

export interface IndexState {
  firstIndex: number;
  keys: string[];
}

export function createIndexState(): IndexState {
  return { firstIndex: FIRST_ITEM_INDEX, keys: [] };
}

/**
 * 原版 `firstItemIndex` 的 `useMemo` 体（含对 `indexStateRef` 的更新），抽成纯函数：
 * 返回本次的 `firstIndex` 与下一份状态（未变化时返回原状态对象）。
 */
export function resolveFirstItemIndex(
  state: IndexState,
  keys: string[],
): { firstIndex: number; state: IndexState } {
  let nextFirst = state.firstIndex;

  // Anchor on the first item that also existed in the previous list so its
  // absolute index (firstItemIndex + position) stays constant. Prepending a
  // page moves the anchor right, lowering firstItemIndex; appending leaves
  // it untouched.
  if (state.keys.length > 0 && keys.length > 0) {
    const previousPositions = new Map<string, number>();
    for (const [index, key] of state.keys.entries()) {
      previousPositions.set(key, index);
    }
    for (const [index, key] of keys.entries()) {
      const previousIndex = previousPositions.get(key);
      if (previousIndex !== undefined) {
        nextFirst = state.firstIndex + previousIndex - index;
        break;
      }
    }
  }

  const changed =
    nextFirst !== state.firstIndex ||
    state.keys.length !== keys.length ||
    state.keys[0] !== keys[0] ||
    state.keys[state.keys.length - 1] !== keys[keys.length - 1];

  return {
    firstIndex: nextFirst,
    state: changed ? { firstIndex: nextFirst, keys } : state,
  };
}

/* ------------------------------------------------------------------ */
/* 虚拟列表适配层（ScrollPanel-virtual-list.vue）的接口                 */
/* ------------------------------------------------------------------ */

/** 同 react-virtuoso 的 `followOutput` 返回值。 */
export type FollowOutputBehavior = 'auto' | 'smooth' | false;

/** 同 react-virtuoso `scrollToIndex` 的定位参数（只保留原版用到的字段）。 */
export interface VirtualListLocation {
  /** 数据下标（不是移位后的下标）；`'LAST'` 表示最后一项。 */
  index: 'LAST' | number;
  align?: 'center' | 'end' | 'start';
  behavior?: 'auto' | 'smooth';
}

export interface VirtualListHandle {
  scrollToIndex: (_location: VirtualListLocation) => void;
}

export interface VirtualListRange {
  startIndex: number;
  endIndex: number;
}

/**
 * 适配层的 props：名字与语义照 react-virtuoso 里原版用到的那几个，
 * 这样 `ScrollPanel.vue` 可以逐行对照原版。
 *
 * - 无返回值的回调（`atBottomStateChange` / `rangeChanged` / `startReached`）是事件；
 * - `followOutput` 要用返回值，保留函数 prop；
 * - `itemContent` 是作用域插槽 `{ index, item }`，`index` 在移位空间
 *   （数据下标 + `firstItemIndex`），与 Virtuoso 一致。
 */
export interface VirtualListProps {
  data: GroupedMessage[];
  firstItemIndex: number;
  computeItemKey: (_index: number, _item: GroupedMessage) => string;
  /** 视口上下各多算多少像素（原版 `increaseViewportBy` 上下同值）。 */
  increaseViewportBy: number;
  atBottomThreshold: number;
  followOutput: (_isAtBottom: boolean) => FollowOutputBehavior;
}

/** react-virtuoso 内部用到的几个时间常数（适配层按同值复现）。 */
export const VIRTUAL_LIST_TIMING = {
  /** `atBottomStateChange` 的尾随节流。 */
  atBottomReportMs: 50,
  /** `startReached` 所依赖的列表状态的尾随节流。 */
  startReachedMs: 200,
  /** 数据刷新（条数不变）后，"因内容变高而离底"仍会被重新钉底的窗口。 */
  repinWindowMs: 100,
  /** 非平滑的程序化滚动：列表稳定多久后视为到位。 */
  autoScrollSettleMs: 150,
  /** 平滑滚动：收不到滚动结束信号时的兜底。 */
  smoothScrollTimeoutMs: 1000,
  /** 程序化滚动"进行中"标记的硬上限。 */
  scrollingHardLimitMs: 1200,
} as const;

export interface ScrollSample {
  scrollHeight: number;
  scrollTop: number;
  viewportHeight: number;
}

export type NotAtBottomReason =
  | 'OTHER'
  | 'SIZE_INCREASED'
  | 'VIEWPORT_HEIGHT_DECREASING';

/**
 * 贴底判定（同 react-virtuoso `atBottomState` 的 scan）：
 * `scrollTop + viewportHeight - scrollHeight > -threshold`（严格大于），
 * 不贴底时按与上一次采样的差异给出原因（先看内容是否变高，再看视口是否变矮）。
 */
export function classifyBottomState(
  previous: ScrollSample,
  next: ScrollSample,
  threshold: number,
): { atBottom: boolean; reason: NotAtBottomReason | null } {
  const atBottom =
    next.scrollTop + next.viewportHeight - next.scrollHeight > -threshold;
  if (atBottom) return { atBottom: true, reason: null };
  if (next.scrollHeight > previous.scrollHeight) {
    return { atBottom: false, reason: 'SIZE_INCREASED' };
  }
  if (next.viewportHeight < previous.viewportHeight) {
    return { atBottom: false, reason: 'VIEWPORT_HEIGHT_DECREASING' };
  }
  return { atBottom: false, reason: 'OTHER' };
}
