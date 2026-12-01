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
 * H. 程序化滚动"进行中"标记；
 * I. 平滑定位：不用 virtua 自带的平滑滚动，自己管起跳方式与落点复核（原因见 I 段）。
 */
const props = defineProps<VirtualListProps>();

const emit = defineEmits<{
  atBottomStateChange: [atBottom: boolean];
  /** 平滑定位（目标不是最后一项）落定；参数是目标此刻的数据下标。 */
  landed: [index: number];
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

type Align = 'center' | 'end' | 'start';

let scrollingInProgress = false;
let smoothScrollInFlight = false;
/** 进行中的程序化滚动是不是以最后一项为目标（只有这种才算"正在跟随输出"）。 */
let scrollingToLast = false;
let scrollingDeadline = 0;
let settleTimer: ReturnType<typeof setTimeout> | undefined;

function endScrolling(): void {
  if (settleTimer !== undefined) clearTimeout(settleTimer);
  settleTimer = undefined;
  scrollingInProgress = false;
  smoothScrollInFlight = false;
  scrollingToLast = false;
  if (landing) scheduleLandingCheck();
}

function armSettle(ms: number): void {
  if (settleTimer !== undefined) clearTimeout(settleTimer);
  const remaining = Math.max(0, scrollingDeadline - Date.now());
  settleTimer = setTimeout(endScrolling, Math.min(ms, remaining));
}

/** 滚动容器就是 VList 的根节点。 */
function scrollerOf(list: VListHandle): HTMLElement | undefined {
  return (list as unknown as { $el?: HTMLElement }).$el;
}

/** 把第 `index` 项按 `align` 摆好时的滚动位置（与 virtua 的算法一致，夹到可滚范围内）。 */
function offsetFor(list: VListHandle, index: number, align: Align): number {
  const viewport = list.viewportSize;
  const size = list.getItemSize(index);
  let offset = list.getItemOffset(index);
  if (align === 'end') offset += size - viewport;
  else if (align === 'center') offset += (size - viewport) / 2;
  return Math.min(Math.max(offset, 0), Math.max(0, list.scrollSize - viewport));
}

function issueScroll(
  list: VListHandle,
  index: number,
  align: Align,
  smooth: boolean,
  toLast: boolean,
): void {
  scrollingInProgress = true;
  smoothScrollInFlight = smooth;
  scrollingToLast = toLast;
  scrollingDeadline = Date.now() + VIRTUAL_LIST_TIMING.scrollingHardLimitMs;
  armSettle(
    smooth
      ? VIRTUAL_LIST_TIMING.smoothScrollTimeoutMs
      : VIRTUAL_LIST_TIMING.autoScrollSettleMs,
  );
  if (smooth) {
    scrollerOf(list)?.scrollTo({
      behavior: 'smooth',
      top: offsetFor(list, index, align),
    });
  } else {
    // virtua 会在目标项测量完成前持续修正落点（约 150ms 内），不需要自己重试。
    void list.scrollToIndex(index, { align, smooth: false });
  }
}

/* ------------------------ I. 平滑定位的落点 ------------------------ */

// virtua 自带的平滑滚动不用：它在滚动期间把所有位置补偿（途中的项被测量、头部前插）
// 记成"待处理"，这笔账要等下一次用户滚动结束才结清；列表还没量到视口时它甚至不会起跳。
// 实测的后果是时间线整屏空白、停在顶部时最早的消息滚不到。这里改成：
//  - 目标已在"视口 ± 余量"内（途中的项都量过）→ 对滚动容器做原生平滑滚动；
//  - 否则瞬时定位（原版是平滑滚过去，见对照文档「偏差」）；
//  - 两种都记下目标，滚动停稳后复核落点：途中有项长高或前插把目标挤偏了，就补一次
//    瞬时定位；
//  - 落定之前不报触顶、不因离底而回底；用户自己一滚就放弃目标，不把人拽回去。
interface Landing {
  align: Align;
  corrections: number;
  /** 移位下标（数据下标 + firstItemIndex），头部前插后仍指向同一项。 */
  target: 'LAST' | number;
}

const LANDING_TOLERANCE_PX = 1;
const LANDING_MAX_CORRECTIONS = 2;
const SCROLL_KEYS = new Set([
  ' ',
  'ArrowDown',
  'ArrowUp',
  'End',
  'Home',
  'PageDown',
  'PageUp',
]);

let landing: Landing | null = null;
let landingFrame: number | undefined;

function clearLanding(): void {
  landing = null;
  if (landingFrame !== undefined) cancelAnimationFrame(landingFrame);
  landingFrame = undefined;
}

function landingIndex(target: Landing): null | number {
  const count = props.data.length;
  const index =
    target.target === 'LAST' ? count - 1 : target.target - props.firstItemIndex;
  return index >= 0 && index < count ? index : null;
}

function isOffTarget(list: VListHandle, index: number, align: Align): boolean {
  return (
    Math.abs(offsetFor(list, index, align) - list.scrollOffset) >
    LANDING_TOLERANCE_PX
  );
}

// 复核推迟到下一帧：virtua 在滚动结束的同一轮里可能还有位置补偿没落到 DOM 上。
function scheduleLandingCheck(): void {
  if (landingFrame !== undefined) return;
  landingFrame = requestAnimationFrame(() => {
    landingFrame = undefined;
    checkLanding();
  });
}

function checkLanding(): void {
  const list = listRef.value;
  const current = landing;
  // 又有程序化滚动在进行：等它结束时再来（endScrolling 会重新排一次复核）。
  if (!list || !current || scrollingInProgress) return;
  // 列表此刻量不到视口（被隐藏）：落点无从判断，留着目标，等下一次 resize 再复核。
  if (list.viewportSize <= 0) return;
  const index = landingIndex(current);
  if (
    index !== null &&
    current.corrections < LANDING_MAX_CORRECTIONS &&
    isOffTarget(list, index, current.align)
  ) {
    current.corrections += 1;
    issueScroll(list, index, current.align, false, current.target === 'LAST');
    return;
  }
  landing = null;
  if (index !== null && current.target !== 'LAST') emit('landed', index);
  scheduleStartReachedCheck();
}

function abandonLanding(): void {
  if (!landing) return;
  clearLanding();
  // 浏览器不保证用户滚动能打断进行中的平滑动画（实测滚轮位移会被动画盖回去），显式停在当前位置。
  if (smoothScrollInFlight) {
    const el = listRef.value ? scrollerOf(listRef.value) : undefined;
    el?.scrollTo({ behavior: 'instant', top: el.scrollTop });
    endScrolling();
  }
  scheduleStartReachedCheck();
}

function handleKeydown(event: KeyboardEvent): void {
  if (SCROLL_KEYS.has(event.key)) abandonLanding();
}

// 按在滚动条上时事件目标是滚动容器自己；点消息里的东西不算"用户在滚"。
// 但 virtua 在滚动期间给内层容器加了 pointer-events: none，这时点消息，目标也是滚动
// 容器自己，所以再看横坐标：落在内容区右侧的滚动条槽里才算。滚动条不占宽度
// （悬浮式）时分不出来，按"用户在滚"处理。
function handlePointerdown(event: PointerEvent): void {
  const el = event.currentTarget as HTMLElement;
  if (event.target !== el) return;
  if (el.offsetWidth === el.clientWidth || event.offsetX >= el.clientWidth) {
    abandonLanding();
  }
}

function scrollToIndex(location: VirtualListLocation): void {
  const list = listRef.value;
  const count = props.data.length;
  if (!list || count === 0) return;
  const toLast = location.index === 'LAST';
  const index = location.index === 'LAST' ? count - 1 : location.index;
  const align = location.align ?? 'start';
  // 上一次瞬时定位还没稳定：virtua 仍在按旧目标重试，原生滚动打不断它，会被拽回去。
  const instantInFlight = scrollingInProgress && !smoothScrollInFlight;
  clearLanding();
  if (location.behavior !== 'smooth') {
    issueScroll(list, index, align, false, toLast);
    return;
  }
  landing = {
    align,
    corrections: 0,
    target: toLast ? 'LAST' : index + props.firstItemIndex,
  };
  const mounted = measureRange();
  const near =
    mounted !== null && index >= mounted.start && index <= mounted.end;
  if (
    !near ||
    instantInFlight ||
    typeof scrollerOf(list)?.scrollTo !== 'function'
  ) {
    // 再发一次瞬时定位会顶替 virtua 手上的旧目标。
    issueScroll(list, index, align, false, toLast);
  } else if (isOffTarget(list, index, align)) {
    issueScroll(list, index, align, true, toLast);
  } else {
    // 已经在位：不会有滚动事件，直接走复核收尾。
    scheduleLandingCheck();
  }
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
  // 定位落定之前不报触顶：途中前插一页会和定位抢位置。落定（或放弃）后会补查一次。
  if (landing) return;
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
    // 正在往别处定位（比如搜索条弹出把视口挤矮的同时跳到命中）：不回底。
    const jumpingAway = landing !== null && landing.target !== 'LAST';
    if (
      !jumpingAway &&
      ((reason === 'SIZE_INCREASED' && armed) ||
        reason === 'VIEWPORT_HEIGHT_DECREASING')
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
  // 复核时列表量不到视口而留下的目标，视口回来后在这里补上。
  if (landing && !scrollingInProgress) scheduleLandingCheck();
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
      // Virtuoso 的入参是"贴底或程序化滚动进行中"。这里只把"正滚向最后一项"算进去：
      // 往别处定位的途中来了新消息，不该被当成贴底拉回去。
      const behavior = props.followOutput(
        isAtBottom === true || (scrollingInProgress && scrollingToLast),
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
  if (landingFrame !== undefined) cancelAnimationFrame(landingFrame);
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
    @wheel.passive="abandonLanding"
    @touchstart.passive="abandonLanding"
    @keydown="handleKeydown"
    @pointerdown="handlePointerdown"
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
