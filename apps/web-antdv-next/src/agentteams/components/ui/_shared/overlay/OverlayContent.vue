<script setup lang="ts">
import type { ClassProp } from '../types';

import { computed, shallowRef, watch } from 'vue';

import { cn } from '@/lib/utils';
import { XIcon } from '@lucide/vue';
import { Modal } from 'antdv-next';

import { firstTabbable, hasFocusWithin, tabbables } from '../focus';
import { useOverlay } from './context';

import '../popup.css';

/**
 * Dialog / AlertDialog / Sheet 的内容宿主。
 *
 * antd Modal 只当"行为引擎"用（传送门、遮罩、锁滚动、焦点圈定、Esc、层级），它自己的
 * 面板被下面的非 scoped 样式压成 0 尺寸透明壳；真正可见的面板是这里的
 * `div[data-slot=*-content]`，原版的 Tailwind 类（含调用方的宽度 / 定位类）原样生效。
 */
defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    closeLabel?: string;
    showCloseButton?: boolean;
    side?: string;
  }>(),
  {
    class: undefined,
    closeLabel: 'Close',
    showCloseButton: false,
    side: undefined,
  },
);

const emit = defineEmits<{
  closeAutoFocus: [event: Event];
  openAutoFocus: [event: Event];
}>();

const context = useOverlay('OverlayContent');
const contentEl = shallowRef<HTMLElement | null>(null);

const isAlert = computed(() => context.kind === 'alert-dialog');

function setContentEl(node: unknown): void {
  contentEl.value = node instanceof HTMLElement ? node : null;
}

/** 打开前拥有焦点的元素；关闭后把焦点还回去（Radix 的默认行为）。 */
let returnFocusTo: HTMLElement | null = null;

watch(
  () => context.open.value,
  (open) => {
    if (!open) return;
    const active = document.activeElement;
    returnFocusTo =
      active instanceof HTMLElement && active !== document.body ? active : null;
  },
  { flush: 'pre', immediate: true },
);

function autoFocus(node: HTMLElement): void {
  const event = new Event('openAutoFocus', { cancelable: true });
  emit('openAutoFocus', event);
  if (event.defaultPrevented) return;
  // 调用方（autofocus 属性 / onMounted 里手动 focus）已经把焦点放进来了就不抢。
  if (hasFocusWithin(node) && document.activeElement !== node) return;
  const target =
    (isAlert.value
      ? node.querySelector<HTMLElement>(
          '[data-slot="alert-dialog-cancel"]:not(:disabled)',
        )
      : undefined) ??
    firstTabbable(node) ??
    node;
  target.focus({ preventScroll: true });
}

function restoreFocus(): void {
  const event = new Event('closeAutoFocus', { cancelable: true });
  emit('closeAutoFocus', event);
  const target = returnFocusTo;
  returnFocusTo = null;
  if (event.defaultPrevented || !target?.isConnected) return;
  target.focus({ preventScroll: true });
}

watch(
  contentEl,
  (node, previous) => {
    if (!node) {
      // 内容已卸载（antd 的焦点圈定随之解除），此时归还焦点才不会被拉回去。
      if (previous) restoreFocus();
      return;
    }
    // antd 面板自带 role=dialog；可访问性树里只留我们自己的这一个。
    const panel = node.closest('[role="dialog"][aria-modal]:not([data-slot])');
    panel?.removeAttribute('role');
    panel?.removeAttribute('aria-modal');
    autoFocus(node);
  },
  { flush: 'post' },
);

/**
 * Tab 圈定在内容里。antd 自带的圈定靠"焦点跑到外面再拉回来"，而弹层是 body 的最后
 * 一个节点时，从最后一个元素按 Tab 会先落到浏览器 UI 上，所以这里自己收口首尾。
 */
function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const node = contentEl.value;
  if (!node) return;
  const active = document.activeElement;
  // 焦点在内容里弹出的下拉 / 浮层（传送在别处）时不干预。
  if (!active || !node.contains(active)) return;
  const list = tabbables(node);
  const first = list[0];
  const last = list[list.length - 1];
  if (!first || !last) {
    event.preventDefault();
    return;
  }
  if (event.shiftKey && (active === first || active === node)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
</script>

<template>
  <Modal
    :open="context.open.value"
    root-class="at-root at-ui-popup at-ui-overlay"
    :classes="{
      mask: 'at-ui-overlay-mask animate-in fade-in-0',
      wrapper: 'at-ui-overlay-wrap',
      container: 'at-ui-overlay-shell',
      body: 'at-ui-overlay-shell',
    }"
    :closable="false"
    :footer="null"
    :keyboard="true"
    :mask-closable="!isAlert"
    destroy-on-hidden
    :focus-trigger-after-close="false"
    transition-name=""
    mask-transition-name=""
    @cancel="context.setOpen(false)"
  >
    <div
      :id="context.contentId"
      :ref="setContentEl"
      :role="isAlert ? 'alertdialog' : 'dialog'"
      aria-modal="true"
      :aria-labelledby="context.titleId"
      :aria-describedby="context.descriptionId"
      tabindex="-1"
      :data-slot="`${context.kind}-content`"
      :data-side="props.side"
      data-state="open"
      v-bind="$attrs"
      :class="cn(props.class)"
      @keydown="onKeydown"
    >
      <slot></slot>
      <button
        v-if="props.showCloseButton"
        type="button"
        :data-slot="`${context.kind}-close`"
        class="ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-2 right-2 flex size-11 items-center justify-center rounded-md opacity-70 transition-opacity hover:bg-accent hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
        @click="context.setOpen(false)"
      >
        <XIcon />
        <span class="sr-only">{{ props.closeLabel }}</span>
      </button>
    </div>
  </Modal>
</template>

<style>
/*
 * 非 scoped、不进 @layer：antd 的 cssinjs 样式不在任何 layer 里，
 * 放进 layer 的规则压不住它。这里只负责把 antd Modal 的面板"清空"。
 */
.at-ui-overlay.at-root .at-ui-overlay-mask {
  background-color: rgb(0 0 0 / 50%);
  backdrop-filter: none;
}

/* 保持 position: fixed —— antd 的焦点圈定以它为开关。 */
.at-ui-overlay.at-root .at-ui-overlay-wrap {
  overflow: hidden;
}

.at-ui-overlay.at-root .at-ui-overlay-wrap > div {
  position: static;
  top: auto;
  width: 0 !important;
  max-width: none;
  height: 0;
  padding: 0;
  margin: 0;
  font: inherit;
  line-height: inherit;
  color: inherit;
  pointer-events: none;
  transform: none;
  animation: none;
}

.at-ui-overlay.at-root .at-ui-overlay-shell {
  position: static;
  padding: 0;
  font: inherit;
  line-height: inherit;
  color: inherit;
  pointer-events: none;
  background: transparent;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}

.at-ui-overlay.at-root .at-ui-overlay-shell > [data-slot$='-content'] {
  pointer-events: auto;
}
</style>
