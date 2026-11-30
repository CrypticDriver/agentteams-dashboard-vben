import type { ClassProp } from '@/components/ui/_shared/types';

import type { GroupedMessage } from '../grouper/MainGrouper';

/**
 * `TimelinePanel.vue` 的类型与纯函数（原版都在 TimelinePanel.tsx 里；
 * SFC 不能具名导出，按转写约定放同名 `.ts`）。
 */
export type TimelineItem =
  | { gm: GroupedMessage; kind: 'message' }
  | { key: string; kind: 'read-marker'; unreadCount: number };

/**
 * 原版 `itemContent` / `emptyContent` 是节点 prop，这里是同名插槽；
 * `onLoadMore` / `onAtBottomChange` 是 `loadMore` / `atBottomChange` 事件。
 */
export interface TimelinePanelProps {
  items: GroupedMessage[];
  /** Message id the read marker should be anchored after. */
  readEventId?: null | string;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  loading?: boolean;
  /** 原版 `className`：原样转给 ScrollPanel。 */
  class?: ClassProp;
}

function matchesReadEvent(gm: GroupedMessage, readEventId: string): boolean {
  return (
    gm.message.id === readEventId ||
    gm.message.eventId === readEventId ||
    (gm.message.sourceEventIds?.includes(readEventId) ?? false)
  );
}

/**
 * 纯函数：消息序列 + 未读锚点 → 渲染项序列（未读分割线 splice 是消息索引与
 * 时间线索引之间唯一的 +1 偏差来源）。导出供 MessageList 在自身
 * imperative handle 里以同输入复算同一索引空间（f5-1）。
 */
export function buildTimelineItems(
  items: GroupedMessage[],
  readEventId: null | string | undefined,
): TimelineItem[] {
  const entries: TimelineItem[] = items.map((gm) => ({
    kind: 'message' as const,
    gm,
  }));

  if (!readEventId) return entries;

  let readIndex = -1;
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry?.kind === 'message' && matchesReadEvent(entry.gm, readEventId)) {
      readIndex = i;
      break;
    }
  }

  // Anchor at the latest message means there is nothing unread, so no divider
  // is rendered and the room lands on the latest message.
  if (readIndex >= 0 && readIndex < entries.length - 1) {
    const unreadCount = entries.length - readIndex - 1;
    entries.splice(readIndex + 1, 0, {
      kind: 'read-marker',
      key: `read-marker-${readEventId}`,
      unreadCount,
    });
  }

  return entries;
}
