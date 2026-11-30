<script setup lang="ts">
import type { GroupedMessage } from '../grouper/MainGrouper';
import type { ScrollPanelHandle } from './ScrollPanel';
import type { TimelineItem, TimelinePanelProps } from './TimelinePanel';

import { computed, shallowRef } from 'vue';

import ReadMarker from '../components/ReadMarker.vue';
import ScrollPanel from './ScrollPanel.vue';
import { buildTimelineItems } from './TimelinePanel';

/**
 * 时间线面板：在消息序列里插入未读分割线后交给 ScrollPanel 渲染。
 *
 * 对外接口：
 * - props `items` / `readEventId` / `hasNextPage` / `isFetchingNextPage` / `loading` / `class`；
 * - 事件 `loadMore`（原版 `onLoadMore`）、`atBottomChange(atBottom)`（原版 `onAtBottomChange`）；
 * - 插槽 `itemContent`（作用域 `{ index, item }`，只对消息项调用）、`emptyContent`；
 * - `defineExpose`：ScrollPanel 的三个方法原样转出（原版 `forwardRef` 直接把 ref 交给 ScrollPanel）。
 */
const props = defineProps<TimelinePanelProps>();

const emit = defineEmits<{
  atBottomChange: [atBottom: boolean];
  loadMore: [];
}>();

defineSlots<{
  emptyContent?: () => unknown;
  itemContent: (_props: { index: number; item: GroupedMessage }) => unknown;
}>();

const scrollPanelRef = shallowRef<null | ScrollPanelHandle>(null);

const timelineItems = computed(() =>
  buildTimelineItems(props.items, props.readEventId),
);

// 原版同样把 TimelineItem[] 断言成 GroupedMessage[] 交给 ScrollPanel
// （ScrollPanel 用 keyOf / kind 字段自己分辨两种形态）。
const scrollItems = computed(
  () => timelineItems.value as unknown as GroupedMessage[],
);

// 原版 `scrollItemContent`：分割线项渲染 ReadMarker，其余项把 `item.gm` 交给调用方。
function readMarkerOf(
  item: GroupedMessage,
): Extract<TimelineItem, { kind: 'read-marker' }> | null {
  const entry = item as unknown as TimelineItem;
  return entry.kind === 'read-marker' ? entry : null;
}

function messageOf(item: GroupedMessage): GroupedMessage {
  return (item as unknown as { gm: GroupedMessage }).gm;
}

defineExpose<ScrollPanelHandle>({
  scrollToBottom: (options) => scrollPanelRef.value?.scrollToBottom(options),
  scrollToIndex: (index) => scrollPanelRef.value?.scrollToIndex(index),
  scrollToItem: (key) => scrollPanelRef.value?.scrollToItem(key),
});
</script>

<template>
  <ScrollPanel
    ref="scrollPanelRef"
    :items="scrollItems"
    :has-next-page="hasNextPage"
    :is-fetching-next-page="isFetchingNextPage"
    :loading="loading"
    :class="props.class"
    @load-more="emit('loadMore')"
    @at-bottom-change="(atBottom) => emit('atBottomChange', atBottom)"
  >
    <template #itemContent="{ index, item }">
      <ReadMarker
        v-if="readMarkerOf(item)"
        :key="readMarkerOf(item)?.key"
        :unread-count="readMarkerOf(item)?.unreadCount"
      />
      <slot
        v-else
        name="itemContent"
        :index="index"
        :item="messageOf(item)"
      ></slot>
    </template>
    <!-- 调用方没给 emptyContent 时不转发，让 ScrollPanel 用它自己的回退文案（同原版 `emptyContent ?? …`）。 -->
    <template v-if="$slots.emptyContent" #emptyContent>
      <slot name="emptyContent"></slot>
    </template>
  </ScrollPanel>
</template>
