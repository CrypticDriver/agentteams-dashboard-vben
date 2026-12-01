<script setup lang="ts">
import type { GroupedMessage } from '../grouper/MainGrouper';
import type {
  FollowOutputBehavior,
  ScrollPanelProps,
  VirtualListHandle,
  VirtualListRange,
} from './ScrollPanel';
import type { TimelineRailHandle } from './TimelineRail';

import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';

import { CHAT_COLUMN_CLASS } from '../layout';
import {
  BOTTOM_THRESHOLD,
  createIndexState,
  FIRST_ITEM_INDEX,
  HIGHLIGHT_MS,
  JUMP_FOLLOW_WINDOW_MS,
  keyOf,
  resolveFirstItemIndex,
  VIEWPORT_OVERSCAN_PX,
} from './ScrollPanel';
import VirtualList from './ScrollPanel-virtual-list.vue';
import TimelineRail from './TimelineRail.vue';

/**
 * Virtualized timeline that preserves the chat behavior: a freshly opened room
 * lands on the latest message, appended messages follow only while pinned to
 * the bottom, and older messages load from the top edge.
 *
 * 对外接口：
 * - props `items` / `hasNextPage` / `isFetchingNextPage` / `loading` / `class`；
 * - 事件 `loadMore`（原版 `onLoadMore`）、`atBottomChange(atBottom)`（原版 `onAtBottomChange`）；
 * - 插槽 `itemContent`（作用域 `{ index, item }`）、`emptyContent`；
 * - `defineExpose({ scrollToBottom, scrollToIndex, scrollToItem })`。
 */
const props = defineProps<ScrollPanelProps>();

const emit = defineEmits<{
  /** Called whenever the scroller enters or leaves the bottom (sticky) position. */
  atBottomChange: [atBottom: boolean];
  loadMore: [];
}>();

defineSlots<{
  emptyContent?: () => unknown;
  itemContent: (_props: { index: number; item: GroupedMessage }) => unknown;
}>();

const virtuosoRef = shallowRef<null | VirtualListHandle>(null);
const railRef = shallowRef<null | TimelineRailHandle>(null);
// 原版的 useRef 可变值：不参与渲染，用普通变量。
let atBottom = true;
let initialMount = true;
let highlightTimer: null | ReturnType<typeof setTimeout> = null;
let jumpWindowUntil = 0;
let indexState = createIndexState();
const highlightedIndex = ref<null | number>(null);

// 原版 `useMemo(…, [items])`：每次 items 变化都算一次（含空列表），并把结果记进
// indexState。用同步 watcher 而不是 computed：computed 是惰性的，列表分支没渲染时
// （items 为空）不会求值，indexState 就会漏掉那一次更新。同步 watcher 在 props 写入时
// 立刻执行，早于本组件的渲染，与 useMemo "渲染期间求值"等价。
const firstItemIndex = shallowRef(FIRST_ITEM_INDEX);
watch(
  () => props.items,
  (items) => {
    const resolved = resolveFirstItemIndex(
      indexState,
      items.map((item, index) => keyOf(item, index)),
    );
    indexState = resolved.state;
    firstItemIndex.value = resolved.firstIndex;
  },
  { flush: 'sync', immediate: true },
);

function handleAtBottomChange(next: boolean): void {
  if (atBottom !== next) {
    atBottom = next;
    emit('atBottomChange', next);
  }
}

// A freshly opened room should land on the unread divider when one exists
// (read position behind the latest message) and otherwise on the latest
// message. Landing on the divider must NOT push the read position forward,
// so the initial mount never reports "at bottom" while a divider is shown.
//
// 原版 `useEffect(…, [items])`：挂载后跑一次、之后 items 变化后（DOM 已更新）再跑。
// 对应 `onMounted` + `watch(items, { flush: 'post' })`：两处都保证此时列表组件
// 已挂载、`virtuosoRef` 已就位（不能用 immediate，那会在 setup 里、挂载前执行）。
function landOnInitialItem(): void {
  const items = props.items;
  if (items.length === 0 || !initialMount) return;
  initialMount = false;
  const markerIndex = items.findIndex(
    (item) => (item as unknown as { kind?: string }).kind === 'read-marker',
  );
  if (markerIndex === -1) {
    virtuosoRef.value?.scrollToIndex({ index: items.length - 1, align: 'end' });
    atBottom = true;
  } else {
    virtuosoRef.value?.scrollToIndex({ index: markerIndex, align: 'start' });
    atBottom = false;
  }
}
onMounted(landOnInitialItem);
watch(() => props.items, landOnInitialItem, { flush: 'post' });

onBeforeUnmount(() => {
  if (highlightTimer) clearTimeout(highlightTimer);
});

function highlightIndex(index: number): void {
  if (highlightTimer) clearTimeout(highlightTimer);
  highlightedIndex.value = index;
  highlightTimer = setTimeout(() => {
    highlightedIndex.value = null;
  }, HIGHLIGHT_MS);
}

// Virtuoso reports indices in the shifted space; the rail speaks data indices.
function toDataIndex(index: number): number {
  const first = firstItemIndex.value;
  const shifted = index >= first ? index - first : index;
  return Math.min(Math.max(shifted, 0), Math.max(props.items.length - 1, 0));
}

function handleRangeChanged(range: VirtualListRange): void {
  railRef.value?.setRange(
    toDataIndex(range.startIndex),
    toDataIndex(range.endIndex),
  );
}

function jumpToIndex(index: number): void {
  if (index < 0 || index >= props.items.length) return;
  // Leaving the bottom is an explicit user intent: report it before the
  // animation starts, while the list still measures itself at the bottom.
  handleAtBottomChange(false);
  jumpWindowUntil = Date.now() + JUMP_FOLLOW_WINDOW_MS;
  virtuosoRef.value?.scrollToIndex({
    index,
    align: 'center',
    behavior: 'smooth',
  });
  highlightIndex(index);
}

function scrollToBottom(options?: { smooth?: boolean }): void {
  // 原版签名 `options = { smooth: true }`：不传是平滑，传了但没给 smooth 是瞬时。
  const { smooth } = options ?? { smooth: true };
  const items = props.items;
  if (items.length === 0) return;
  virtuosoRef.value?.scrollToIndex({
    index: items.length - 1,
    align: 'end',
    behavior: smooth ? 'smooth' : 'auto',
  });
  atBottom = true;
  jumpWindowUntil = 0;
  emit('atBottomChange', true);
}

function scrollToItem(key: string): void {
  const index = props.items.findIndex((item) => {
    const t = item as unknown as { gm?: GroupedMessage; key?: string };
    return (
      t.key === key ||
      t.gm?.message.id === key ||
      (item as { message?: { id: string } }).message?.id === key
    );
  });
  jumpToIndex(index);
}

defineExpose({ scrollToBottom, scrollToIndex: jumpToIndex, scrollToItem });

function followOutput(isAtBottom: boolean): FollowOutputBehavior {
  return isAtBottom && Date.now() >= jumpWindowUntil ? 'auto' : false;
}

function computeItemKey(index: number, item: GroupedMessage): string {
  return keyOf(item, index);
}

function handleStartReached(): void {
  if (props.hasNextPage && !props.isFetchingNextPage) emit('loadMore');
}

// Virtuoso reports offsets in the shifted space (data index +
// firstItemIndex), while scrollToIndex expects data indices.
function dataIndexOf(index: number): number {
  const first = firstItemIndex.value;
  return index >= first ? index - first : index;
}
</script>

<template>
  <div
    v-if="loading && items.length === 0"
    class="flex-1 overflow-y-auto p-4 space-y-4"
  >
    <div
      v-for="i in 8"
      :key="i"
      :class="`mx-auto flex w-full ${CHAT_COLUMN_CLASS} gap-3`"
    >
      <div
        class="w-[30px] h-[30px] rounded-[9px] bg-muted animate-pulse shrink-0"
      ></div>
      <div class="flex-1 space-y-2">
        <div class="h-3 w-20 bg-muted rounded animate-pulse"></div>
        <div class="h-16 w-3/4 bg-muted rounded-lg animate-pulse"></div>
      </div>
    </div>
  </div>

  <div
    v-else-if="items.length === 0 && !loading"
    class="flex-1 overflow-y-auto flex items-center justify-center"
  >
    <slot name="emptyContent">
      <div class="text-center text-muted-foreground">
        <p>暂无消息</p>
        <p class="text-xs mt-1">发送第一条消息开始对话</p>
      </div>
    </slot>
  </div>

  <div v-else class="relative flex min-h-0 flex-1 flex-col">
    <span class="sr-only" aria-live="polite">{{
      highlightedIndex === null
        ? ''
        : `已定位到第 ${highlightedIndex + 1} 条消息`
    }}</span>
    <VirtualList
      ref="virtuosoRef"
      class="flex-1 min-h-0 overscroll-contain custom-scrollbar"
      :class="[props.class]"
      :data="items"
      :first-item-index="firstItemIndex"
      :compute-item-key="computeItemKey"
      :increase-viewport-by="VIEWPORT_OVERSCAN_PX"
      :at-bottom-threshold="BOTTOM_THRESHOLD"
      :follow-output="followOutput"
      @at-bottom-state-change="handleAtBottomChange"
      @range-changed="handleRangeChanged"
      @start-reached="handleStartReached"
      @landed="highlightIndex"
    >
      <template #itemContent="{ index, item }">
        <div
          :data-timeline-index="dataIndexOf(index)"
          data-chat-timeline-item="true"
          :class="`mx-auto w-full ${CHAT_COLUMN_CLASS} px-4 py-0.5 transition-[background-color,box-shadow] duration-300 ${
            highlightedIndex === dataIndexOf(index)
              ? 'rounded-md bg-primary/10 ring-1 ring-primary/40'
              : ''
          }`"
        >
          <slot
            name="itemContent"
            :index="dataIndexOf(index)"
            :item="item"
          ></slot>
        </div>
      </template>
    </VirtualList>
    <TimelineRail ref="railRef" :items="items" @jump="jumpToIndex" />
  </div>
</template>
