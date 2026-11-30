<script setup lang="ts">
import {
  computed,
  inject,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
} from 'vue';

import { cn } from '@/lib/utils';

import { readContent } from '../_shared/content-registry';
import { focusSoon, hasFocusWithin } from '../_shared/focus';
import { createTypeahead, enabledItems, itemForKey } from '../_shared/list-nav';
import { SlotOutlet } from '../_shared/slot';
import { useActualSide } from '../_shared/use-actual-side';
import { linkPopup } from '../_shared/use-dismiss-outside';
import { usePopupMetrics } from '../_shared/use-popup-metrics';
import {
  OPTION_SELECTOR,
  SELECT_KEY,
  SELECT_MODE_KEY,
  SELECT_SCROLL_KEY,
} from './context';
import SelectScrollDownButton from './SelectScrollDownButton.vue';
import SelectScrollUpButton from './SelectScrollUpButton.vue';

/** 内部组件：下拉里真正可见的那块面板（由 SelectTrigger 渲染进 antd 的弹层）。 */
defineOptions({ inheritAttrs: false });

const found = inject(SELECT_KEY, undefined);
if (!found) {
  throw new Error('SelectPopup 必须放在 <Select> 里面');
}
const context = found;
provide(SELECT_MODE_KEY, 'render');

const content = computed(() => readContent(context.registry));
const el = ref<HTMLElement | null>(null);
const viewport = ref<HTMLElement | null>(null);
const side = useActualSide(el, () => content.value?.props.side ?? 'bottom');
// 面板靠 translate 再让出 4px（见下面的 popper 类），算可用高度时一并扣掉。
const metrics = usePopupMetrics(
  context.open,
  () => context.triggerEl.value,
  () => (content.value?.props.sideOffset ?? 0) + 4,
);
const typeahead = createTypeahead();
let cancelFocus: (() => void) | undefined;

// —— 上下滚动按钮：内容超出时原生滚动条是隐藏的，靠这两个按钮提示还有内容 ——
const canScrollUp = ref(false);
const canScrollDown = ref(false);
let scrollTimer: ReturnType<typeof setInterval> | undefined;
let resizeObserver: ResizeObserver | undefined;

function updateScroll(): void {
  const node = viewport.value;
  if (!node) return;
  canScrollUp.value = node.scrollTop > 0;
  canScrollDown.value =
    Math.ceil(node.scrollTop) < node.scrollHeight - node.clientHeight;
}

function stopScroll(): void {
  if (scrollTimer !== undefined) clearInterval(scrollTimer);
  scrollTimer = undefined;
}

provide(SELECT_SCROLL_KEY, {
  canScrollDown,
  canScrollUp,
  startScroll(direction) {
    stopScroll();
    scrollTimer = setInterval(() => {
      const node = viewport.value;
      if (!node) return;
      const step =
        node.querySelector<HTMLElement>(OPTION_SELECTOR)?.offsetHeight || 32;
      node.scrollTop += direction * step;
    }, 50);
  },
  stopScroll,
});

/** 把候选项滚进视口；首/尾项连同视口内边距一起滚到头（与 Radix 一致）。 */
function reveal(target: HTMLElement, items: HTMLElement[]): void {
  const node = viewport.value;
  if (node && target === items[0]) {
    node.scrollTop = 0;
  } else if (node && target === items[items.length - 1]) {
    node.scrollTop = node.scrollHeight;
  } else {
    target.scrollIntoView?.({ block: 'nearest' });
  }
}

onMounted(() => {
  const node = el.value;
  context.contentEl.value = node;
  context.interactedOutside.value = false;
  linkPopup(node, context.triggerEl.value);
  if (!node) return;
  // 与 Radix 一致：聚焦选中项；没有选中项就聚焦第一个可用项。
  const items = enabledItems(node, OPTION_SELECTOR);
  const target =
    items.find((item) => item.dataset.state === 'checked') ?? items[0] ?? node;
  cancelFocus = focusSoon(() => target);
  if (target !== node) reveal(target, items);
  updateScroll();
  if (typeof ResizeObserver !== 'undefined' && viewport.value) {
    resizeObserver = new ResizeObserver(updateScroll);
    resizeObserver.observe(viewport.value);
  }
});

onBeforeUnmount(() => {
  cancelFocus?.();
  stopScroll();
  resizeObserver?.disconnect();
  const node = el.value;
  const trigger = context.triggerEl.value;
  const active = document.activeElement;
  // 焦点还在面板里（或已经丢到 body 上）才归还；已经去了别处就不要抢。
  const held =
    !active || active === document.body || (!!node && hasFocusWithin(node));
  if (held && !context.interactedOutside.value && trigger?.isConnected) {
    trigger.focus({ preventScroll: true });
  }
  context.contentEl.value = null;
  context.interactedOutside.value = false;
});

function onKeydown(event: KeyboardEvent): void {
  const node = el.value;
  if (!node || event.defaultPrevented) return;
  const target = event.target;
  if (
    !(target instanceof HTMLElement) ||
    (target !== node && !target.matches(OPTION_SELECTOR))
  ) {
    return;
  }
  if (event.key === 'Tab') {
    // 下拉不用 Tab 导航（与 Radix 一致）；同时不让 antd 的全局监听把它关掉。
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  const items = enabledItems(node, OPTION_SELECTOR);
  const current = target === node ? null : target;
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    current?.click();
    return;
  }
  let next = itemForKey(items, current, event.key);
  if (
    !next &&
    event.key.length === 1 &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.metaKey
  ) {
    next = typeahead(items, current, event.key);
  } else if (next) {
    event.preventDefault();
  }
  if (next) {
    next.focus({ preventScroll: true });
    reveal(next, items);
  }
}
</script>

<template>
  <div
    v-if="content"
    :id="context.contentId"
    ref="el"
    role="listbox"
    tabindex="-1"
    data-slot="select-content"
    :data-side="side"
    :data-align="content.props.align ?? 'start'"
    data-state="open"
    v-bind="content.attrs"
    :class="
      cn(
        'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 relative z-50 max-h-(--radix-select-content-available-height) min-w-[8rem] max-w-(--radix-select-content-available-width) origin-(--radix-select-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-md border shadow-md',
        'data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1',
        content.props.class,
      )
    "
    :style="{
      display: 'flex',
      flexDirection: 'column',
      outline: 'none',
      boxSizing: 'border-box',
      '--radix-select-content-available-height': `${metrics.availableHeight}px`,
      '--radix-select-content-available-width': `${metrics.availableWidth}px`,
      '--radix-select-trigger-height': `${metrics.triggerHeight}px`,
      '--radix-select-trigger-width': `${metrics.triggerWidth}px`,
    }"
    @keydown="onKeydown"
  >
    <SelectScrollUpButton />
    <div
      ref="viewport"
      data-slot="select-viewport"
      role="presentation"
      class="at-ui-select-viewport h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)] scroll-my-1 p-1"
      style="position: relative; flex: 1 1 0%; overflow: hidden auto"
      @scroll="updateScroll"
    >
      <SlotOutlet
        :slots="content.slots"
        :version="context.registry.version.value"
      />
    </div>
    <SelectScrollDownButton />
  </div>
</template>

<style>
/* 与 Radix 一致：视口隐藏原生滚动条，由上下滚动按钮提示还有内容。 */
.at-ui-select-viewport {
  scrollbar-width: none;
  -ms-overflow-style: none;
  -webkit-overflow-scrolling: touch;
}

.at-ui-select-viewport::-webkit-scrollbar {
  display: none;
}
</style>
