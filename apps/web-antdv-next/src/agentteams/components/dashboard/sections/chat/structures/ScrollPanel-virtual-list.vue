<script setup lang="ts">
import type { VListHandle } from 'virtua/vue';

import type { GroupedMessage } from '../grouper/MainGrouper';
import type {
  ScrollSample,
  VirtualListLocation,
  VirtualListProps,
  VirtualListRange,
} from './ScrollPanel';

import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';

import { VList } from 'virtua/vue';

import { classifyBottomState, VIRTUAL_LIST_TIMING } from './ScrollPanel';

/**
 * 虚拟列表适配层：对外是 react-virtuoso 里原版 ScrollPanel 用到的那部分接口
 * （`data` / `firstItemIndex` / `computeItemKey` / `increaseViewportBy` /
 * `atBottomThreshold` / `followOutput` / `atBottomStateChange` / `rangeChanged` /
 * `startReached` / `scrollToIndex`），对内用 virtua 的 `VList` 实现。
 *
 * virtua 只管"虚拟化 + 前插时保持位置（`shift`）"，下面这些 Virtuoso 自带的行为
 * 它都没有，由本文件按 react-virtuoso 4.18 的源码语义复现（jsdom 里量不到尺寸，
 * 全部需要浏览器实测，见对照文档「偏差与未验证」）：
 *
 * A. 贴底判定与 `atBottomStateChange`（阈值严格小于、50ms 尾随节流）；
 * B. `followOutput`：仅在条数变化时求值，入参是"贴底或程序化滚动进行中"；
 * C. 数据刷新（条数不变）后 100ms 内因内容变高而离底 → 重新钉底（流式消息长高）；
 * D. 因视口变矮而离底 → 重新钉底（输入框长高等）；
 * E. `startReached`：首项进入"视口 + 上方余量"时触发，200ms 尾随节流，
 *    按首项的移位下标去重；
 * F. `rangeChanged`：视口上下各加余量后的下标范围（移位空间），去重；
 * G. `firstItemIndex` 变化 → virtua `shift`；
 * H. 程序化滚动"进行中"标记。
 */
const props = defineProps<VirtualListProps>();

const emit = defineEmits<{
  atBottomStateChange: [atBottom: boolean];
  rangeChanged: [range: VirtualListRange];
  startReached: [];
}>();

// 模板注意：virtua 取默认插槽"唯一根节点"的 key 作为项的 key（对应 Virtuoso 的
// computeItemKey）。所以 VList 的默认插槽里只能有 <slot> 这一个节点，连注释都不能放
// （开发模式下注释也是节点，key 就取不到了；有单测盯着）。
// `<slot :key>` 的 key 既是插槽根节点的 key，也会作为插槽 prop 传出去（Vue 的
// renderSlot 就是这么实现的），所以类型里要有它；使用方不需要读它。
defineSlots<{
  itemContent: (_props: {
    index: number;
    item: GroupedMessage;
    key?: string;
  }) => unknown;
}>();

const listRef = shallowRef<null | VListHandle>(null);

/* ----------------------------- G. shift ----------------------------- */

// virtua 在 `data.length` 变化的 pre watcher 里读 `shift`，所以它必须和前插的数据
// 在同一次渲染里为 true：`firstItemIndex` 与"上一次已提交的值"不同即视为头部增删。
// 提交后（post）再记下新值，下一次渲染 `shift` 回到 false（尾部追加不受影响）。
const committedFirstItemIndex = ref(props.firstItemIndex);
const shift = computed(
  () => props.firstItemIndex !== committedFirstItemIndex.value,
);
watch(
  () => props.firstItemIndex,
  (value) => {
    committedFirstItemIndex.value = value;
  },
  { flush: 'post' },
);

/* ------------------------ H. 程序化滚动进行中 ------------------------ */

let scrollingInProgress = false;
let smoothScrollInFlight = false;
let scrollingDeadline = 0;
let settleTimer: ReturnType<typeof setTimeout> | undefined;

function endScrolling(): void {
  if (settleTimer !== undefined) clearTimeout(settleTimer);
  settleTimer = undefined;
  scrollingInProgress = false;
  smoothScrollInFlight = false;
}

function armSettle(ms: number): void {
  if (settleTimer !== undefined) clearTimeout(settleTimer);
  const remaining = Math.max(0, scrollingDeadline - Date.now());
  settleTimer = setTimeout(endScrolling, Math.min(ms, remaining));
}

function scrollToIndex(location: VirtualListLocation): void {
  const list = listRef.value;
  const count = props.data.length;
  if (!list || count === 0) return;
  const index = location.index === 'LAST' ? count - 1 : location.index;
  const smooth = location.behavior === 'smooth';
  scrollingInProgress = true;
  smoothScrollInFlight = smooth;
  scrollingDeadline = Date.now() + VIRTUAL_LIST_TIMING.scrollingHardLimitMs;
  armSettle(
    smooth
      ? VIRTUAL_LIST_TIMING.smoothScrollTimeoutMs
      : VIRTUAL_LIST_TIMING.autoScrollSettleMs,
  );
  // virtua 会在目标项测量完成前持续修正落点（非平滑约 150ms 内），不需要自己重试。
  void list.scrollToIndex(index, { align: location.align ?? 'start', smooth });
}

defineExpose({ scrollToIndex });

/* -------------------- A/C/D. 贴底状态与重新钉底 -------------------- */

let previousSample: ScrollSample = {
  scrollHeight: 0,
  scrollTop: 0,
  viewportHeight: 0,
};
/** 未节流的贴底状态；`undefined` = 还没采到第一份几何。 */
let isAtBottom: boolean | undefined;
let repinArmedUntil = 0;
let reportTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleAtBottomReport(): void {
  if (reportTimer !== undefined) return;
  reportTimer = setTimeout(() => {
    reportTimer = undefined;
    if (isAtBottom !== undefined) emit('atBottomStateChange', isAtBottom);
  }, VIRTUAL_LIST_TIMING.atBottomReportMs);
}

/* ---------------------- E/F. 范围与触顶加载 ---------------------- */

let lastRange: null | VirtualListRange = null;
let lastStartReachedIndex: number | undefined;
let startTimer: ReturnType<typeof setTimeout> | undefined;

/** 视口上下各加余量后的数据下标范围；列表还没量到视口时返回 null。 */
function measureRange(): null | { end: number; start: number } {
  const list = listRef.value;
  const count = props.data.length;
  if (!list || count === 0 || list.viewportSize <= 0) return null;
  const last = count - 1;
  const top = Math.max(0, list.scrollOffset - props.increaseViewportBy);
  const bottom =
    list.scrollOffset + list.viewportSize + props.increaseViewportBy;
  const clamp = (index: number) => Math.min(Math.max(index, 0), last);
  return {
    start: clamp(list.findItemIndex(top)),
    end: clamp(list.findItemIndex(bottom)),
  };
}

function updateRange(): void {
  const measured = measureRange();
  if (!measured) return;
  const next: VirtualListRange = {
    startIndex: measured.start + props.firstItemIndex,
    endIndex: measured.end + props.firstItemIndex,
  };
  if (
    lastRange &&
    lastRange.startIndex === next.startIndex &&
    lastRange.endIndex === next.endIndex
  ) {
    return;
  }
  lastRange = next;
  emit('rangeChanged', next);
}

function checkStartReached(): void {
  const measured = measureRange();
  if (!measured || measured.start !== 0) return;
  // 去重键是首项的移位下标：同一个首项只触发一次，前插后（下标变小）才会再触发。
  // 去重发生在调用方的"还有上一页 / 没在加载"判断之前（原版如此，照留）。
  const firstIndex = props.firstItemIndex;
  if (firstIndex === lastStartReachedIndex) return;
  lastStartReachedIndex = firstIndex;
  emit('startReached');
}

function scheduleStartReachedCheck(): void {
  if (startTimer !== undefined) return;
  startTimer = setTimeout(() => {
    startTimer = undefined;
    checkStartReached();
  }, VIRTUAL_LIST_TIMING.startReachedMs);
}

/* ------------------------------ 采样 ------------------------------ */

function sample(): void {
  const list = listRef.value;
  if (!list) return;
  const next: ScrollSample = {
    scrollHeight: list.scrollSize,
    scrollTop: list.scrollOffset,
    viewportHeight: list.viewportSize,
  };
  const { atBottom, reason } = classifyBottomState(
    previousSample,
    next,
    props.atBottomThreshold,
  );
  previousSample = next;

  if (atBottom !== isAtBottom) {
    isAtBottom = atBottom;
    // C 的"武装"是一次性的：下一次贴底状态翻转就消费掉，不论方向。
    const armed = Date.now() < repinArmedUntil;
    repinArmedUntil = 0;
    if (
      (reason === 'SIZE_INCREASED' && armed) ||
      reason === 'VIEWPORT_HEIGHT_DECREASING'
    ) {
      scrollToIndex({ index: 'LAST', align: 'end', behavior: 'auto' });
    }
    scheduleAtBottomReport();
  }

  updateRange();
  scheduleStartReachedCheck();
}

function handleResize(): void {
  // 非平滑的程序化滚动：列表还在变（项被测量）就继续算"进行中"，稳定 150ms 后结束。
  if (scrollingInProgress && !smoothScrollInFlight) {
    armSettle(VIRTUAL_LIST_TIMING.autoScrollSettleMs);
  }
  sample();
}

function handleScrollEnd(): void {
  if (smoothScrollInFlight) endScrolling();
}

/* ------------------- B/C. 数据变化：跟随或武装 ------------------- */

// 首次挂载的条数不参与跟随判断（Virtuoso 跳过第一次 totalCount）。
let appliedCount = props.data.length;

// React 版是 Virtuoso 在 commit 后的 layout effect 里应用 props；这里用 post watcher：
// 此时 VList 已拿到新数据并完成本轮渲染，贴底状态仍是数据变化前采到的那份。
watch(
  [() => props.data, () => props.data.length],
  () => {
    const count = props.data.length;
    if (count === appliedCount) {
      repinArmedUntil = Date.now() + VIRTUAL_LIST_TIMING.repinWindowMs;
    } else {
      appliedCount = count;
      const behavior = props.followOutput(
        isAtBottom === true || scrollingInProgress,
      );
      if (behavior !== false) {
        scrollToIndex({ index: 'LAST', align: 'end', behavior });
      }
    }
    updateRange();
    scheduleStartReachedCheck();
  },
  { flush: 'post' },
);

onBeforeUnmount(() => {
  if (settleTimer !== undefined) clearTimeout(settleTimer);
  if (reportTimer !== undefined) clearTimeout(reportTimer);
  if (startTimer !== undefined) clearTimeout(startTimer);
});
</script>

<template>
  <VList
    ref="listRef"
    :data="data"
    :buffer-size="increaseViewportBy"
    :shift="shift"
    tabindex="0"
    class="outline-none"
    @scroll="sample"
    @scroll-end="handleScrollEnd"
    @resize="handleResize"
  >
    <template #default="{ item, index }">
      <slot
        name="itemContent"
        :key="computeItemKey(index + firstItemIndex, item)"
        :index="index + firstItemIndex"
        :item="item"
      ></slot>
    </template>
  </VList>
</template>
