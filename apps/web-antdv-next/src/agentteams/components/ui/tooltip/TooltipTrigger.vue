<script setup lang="ts">
import { computed, inject, nextTick } from 'vue';

import { cn } from '@/lib/utils';
import { Tooltip as AntTooltip } from 'antdv-next';

import { readContent } from '../_shared/content-registry';
import { toPlacement } from '../_shared/placement';
import { Slot, SlotOutlet } from '../_shared/slot';
import { linkPopup } from '../_shared/use-dismiss-outside';
import { usePopupRealign } from '../_shared/use-popup-realign';
import { TOOLTIP_KEY } from './context';

import '../_shared/popup.css';

/**
 * 默认插槽里的那个元素就是触发元素（等价于原版的 `asChild`），不额外包 DOM。
 * 插槽不是单个元素（纯文本 / 多个节点）时才包一层 `span.inline-flex`。
 */
defineOptions({ inheritAttrs: false });

const found = inject(TOOLTIP_KEY, undefined);
if (!found) {
  throw new Error('<TooltipTrigger> 必须放在 <Tooltip> 里面');
}
const context = found;

const content = computed(() => readContent(context.registry));
const isOpen = computed(() => context.open.value && !!content.value);
const side = computed(() => content.value?.props.side ?? 'top');
const realign = usePopupRealign(isOpen);
const state = computed(() => {
  if (!isOpen.value) return 'closed';
  return context.delayDuration.value > 0 ? 'delayed-open' : 'instant-open';
});

function onOpenChange(next: boolean): void {
  context.setOpen(next);
}

function isFocusVisible(target: HTMLElement): boolean {
  try {
    return target.matches(':focus-visible');
  } catch {
    return false;
  }
}

/** 键盘聚焦才打开；鼠标点击带来的 focus 不算（与 Radix 一致）。 */
function onFocus(event: FocusEvent): void {
  const target = event.currentTarget;
  if (target instanceof HTMLElement && isFocusVisible(target)) {
    context.setOpen(true);
  }
}

function close(): void {
  context.setOpen(false);
}

// 提示内容登记为"从触发元素弹出"：触发元素在别的浮层 / 菜单里时，点提示内容不算点到
// 那一层的外面。
let triggerEl: HTMLElement | null = null;

function setTriggerEl(node: HTMLElement | null): void {
  triggerEl = node;
}

/**
 * antd 给自己的容器也写了 role="tooltip" 和同一个 id（见模板里的 :id），而且容器在
 * 关闭后还会多留 1s。把它们摘掉，让 role=tooltip 只落在我们自己的内容 div 上：
 * 页面上不会出现嵌套 / 重复 id 的 tooltip，关闭后 `[role=tooltip]` 也立即消失。
 * （容器的这两个属性是常量，Vue 之后不会再补回来。）
 */
function stripShell(node: HTMLElement): void {
  const shell = node.parentElement?.closest('[role="tooltip"]');
  shell?.removeAttribute('role');
  shell?.removeAttribute('id');
}

function setContentEl(node: unknown): void {
  if (!(node instanceof HTMLElement)) return;
  linkPopup(node, triggerEl);
  stripShell(node);
  // 一开始就是打开状态时，这里早于内容挂进 antd 容器，下一拍再补一次。
  void nextTick(() => stripShell(node));
}
</script>

<template>
  <!-- id：antd 打开时会用它覆盖触发元素的 aria-describedby，所以必须与内容 div 的 id 一致 -->
  <AntTooltip
    :id="context.contentId"
    :open="isOpen"
    :placement="toPlacement(side, content?.props.align ?? 'center')"
    :mouse-enter-delay="context.delayDuration.value / 1000"
    :mouse-leave-delay="0.1"
    :motion="{ name: 'at-ui-motion' }"
    :unique="false"
    :classes="{
      root: 'at-root at-ui-popup at-ui-tooltip',
      container: 'at-ui-tooltip-shell',
      arrow: 'at-ui-tooltip-arrow',
    }"
    destroy-on-hidden
    @open-change="onOpenChange"
  >
    <template #title>
      <div
        v-if="content && isOpen && realign() >= 0"
        :id="context.contentId"
        :ref="setContentEl"
        role="tooltip"
        data-slot="tooltip-content"
        :data-side="side"
        :data-align="content.props.align ?? 'center'"
        :data-state="state"
        v-bind="content.attrs"
        :class="
          cn(
            'bg-primary text-primary-foreground animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 w-fit origin-(--radix-tooltip-content-transform-origin) rounded-md px-3 py-1.5 text-xs text-balance',
            content.props.class,
          )
        "
      >
        <SlotOutlet
          :slots="content.slots"
          :version="context.registry.version.value"
        />
      </div>
      <!--
        关闭后内容立即卸载（antd 的弹层外壳还会多留 1s）。占位不能省：
        antd 发现 title 为空时既不打开、也不派发 openChange。
      -->
      <span v-else-if="content" hidden></span>
    </template>
    <Slot
      :forward-el="setTriggerEl"
      data-slot="tooltip-trigger"
      :data-state="state"
      :aria-describedby="isOpen ? context.contentId : undefined"
      v-bind="$attrs"
      @focus="onFocus"
      @blur="close"
      @pointerdown="close"
    >
      <slot></slot>
    </Slot>
  </AntTooltip>
</template>

<style>
/* 非 scoped、不进 @layer：把 antd Tooltip 的容器清成透明壳，可见面板是我们自己的 div。 */
.at-ui-tooltip.at-root {
  width: max-content;
  max-width: calc(100vw - 16px);
}

.at-ui-tooltip.at-root .at-ui-tooltip-shell {
  min-width: 0;
  min-height: 0;
  padding: 0;
  font: inherit;
  line-height: inherit;
  color: inherit;
  text-align: start;
  background: transparent;
  border-radius: 0;
  box-shadow: none;
}

.at-ui-tooltip.at-root .at-ui-tooltip-arrow::before {
  background: hsl(var(--primary));
}
</style>
