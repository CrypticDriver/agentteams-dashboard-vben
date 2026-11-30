<script setup lang="ts">
import type { RailTick, TimelineRailProps } from './TimelineRail';

import { computed, ref, shallowRef, useId, watch } from 'vue';

import {
  buildTicks,
  formatPreviewTimestamp,
  TICK_GAP,
  TICK_HEIGHT,
  tickLimitFor,
} from './TimelineRail';

/**
 * Qoder-style scroll rail: one dash per stretch of the conversation, the
 * dashes covering the current viewport widen, and a dash is clickable.
 *
 * 对外接口：props `items`；事件 `jump(index)`（原版 `onJump`）；
 * `defineExpose({ setRange })`（原版 `useImperativeHandle`）。
 */
const props = defineProps<TimelineRailProps>();

const emit = defineEmits<{
  jump: [index: number];
}>();

const range = shallowRef<null | { end: number; start: number }>(null);
const railHeight = ref(0);
const railRef = ref<HTMLElement | null>(null);
const previewId = useId();
const preview = shallowRef<null | {
  index: number;
  right: number;
  top: number;
}>(null);

function setRange(start: number, end: number): void {
  const previous = range.value;
  if (previous && previous.start === start && previous.end === end) return;
  range.value = { start, end };
}

defineExpose({ setRange });

// The rail spans the scroller height, so it only needs re-measuring when it
// mounts or the panel resizes.
// 原版 `useEffect(…, [mounted])`（mounted = items.length >= MIN_ITEMS）：
// nav 只在 mounted 为真时渲染，所以这里直接监听 nav 元素的出现/消失，
// 触发时机与原版 deps 一致；`flush: 'post'` 保证读到已挂载的 DOM。
watch(
  railRef,
  (element, _previous, onCleanup) => {
    if (!element) return;
    railHeight.value = element.clientHeight;
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      railHeight.value = element.clientHeight;
    });
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  },
  { flush: 'post', immediate: true },
);

const ticks = computed(() =>
  buildTicks(props.items, tickLimitFor(railHeight.value)),
);

function showPreview(index: number, event: Event): void {
  const element = event.currentTarget as HTMLElement;
  const rect = element.getBoundingClientRect();
  preview.value = {
    index,
    top: Math.min(Math.max(rect.top, 8), window.innerHeight - 180),
    right: window.innerWidth - rect.left + 12,
  };
}

function hidePreview(): void {
  preview.value = null;
}

const previewTick = computed<RailTick | undefined>(() => {
  const current = preview.value;
  return current
    ? ticks.value.find((tick) => tick.index === current.index)
    : undefined;
});

function toneOf(tick: RailTick): string {
  const current = range.value;
  const last = tick.index + tick.count - 1;
  const active =
    current !== null && current.start <= last && current.end >= tick.index;
  if (tick.unread) {
    return active
      ? 'w-3.5 bg-primary'
      : 'w-2 bg-primary/45 hover:w-3.5 hover:bg-primary/75';
  }
  return active
    ? 'w-3.5 bg-muted-foreground/70'
    : 'w-2 bg-muted-foreground/25 hover:w-3.5 hover:bg-muted-foreground/55';
}
</script>

<template>
  <template v-if="ticks.length > 0">
    <nav
      ref="railRef"
      aria-label="会话导航"
      data-testid="timeline-rail"
      :style="{ gap: `${TICK_GAP}px` }"
      class="pointer-events-none absolute inset-y-3 right-1.5 z-10 flex w-3.5 flex-col items-center overflow-hidden"
    >
      <button
        v-for="(tick, tickIndex) in ticks"
        :key="tick.index"
        type="button"
        :aria-label="tick.label"
        :aria-describedby="
          preview?.index === tick.index ? previewId : undefined
        "
        :data-testid="`rail-tick-${tickIndex}`"
        :style="{ height: `${TICK_HEIGHT}px` }"
        class="relative pointer-events-auto shrink-0 cursor-pointer rounded-full transition-all duration-200 ease-out before:absolute before:-inset-y-[5px] before:-inset-x-1"
        :class="toneOf(tick)"
        @click="emit('jump', tick.index)"
        @mouseenter="showPreview(tick.index, $event)"
        @mouseleave="hidePreview"
        @focus="showPreview(tick.index, $event)"
        @blur="hidePreview"
      ></button>
    </nav>
    <Teleport v-if="preview && previewTick" to="body">
      <div
        :id="previewId"
        role="tooltip"
        :style="{ top: `${preview.top}px`, right: `${preview.right}px` }"
        class="pointer-events-none fixed z-50 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-md"
      >
        <div
          class="mb-2 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground"
        >
          <span>{{
            previewTick.message?.senderShort ?? previewTick.label
          }}</span>
          <time
            v-if="previewTick.message"
            :datetime="new Date(previewTick.message.timestamp).toISOString()"
          >
            {{ formatPreviewTimestamp(previewTick.message.timestamp) }}
          </time>
        </div>
        <p class="line-clamp-4 whitespace-pre-wrap break-words text-sm">
          {{ previewTick.message?.content || previewTick.label }}
        </p>
        <p class="mt-2 text-xs text-muted-foreground">
          点击定位{{
            previewTick.count > 1 ? ` · 此处包含 ${previewTick.count} 条` : ''
          }}
        </p>
      </div>
    </Teleport>
  </template>
</template>
