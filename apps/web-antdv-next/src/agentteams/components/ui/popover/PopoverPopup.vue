<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue';

import { cn } from '@/lib/utils';

import { readContent } from '../_shared/content-registry';
import {
  focusSoon,
  hasFocusWithin,
  loopTabWithin,
  tabbables,
} from '../_shared/focus';
import { SlotOutlet } from '../_shared/slot';
import { useActualSide } from '../_shared/use-actual-side';
import { linkPopup } from '../_shared/use-dismiss-outside';
import { POPOVER_KEY } from './context';

/** 内部组件：弹层里真正可见的那块面板（由 PopoverHost 渲染进 antd 的弹层）。 */
defineOptions({ inheritAttrs: false });

const found = inject(POPOVER_KEY, undefined);
if (!found) {
  throw new Error('PopoverPopup 必须放在 <Popover> 里面');
}
const context = found;

const content = computed(() => readContent(context.registry));
const el = ref<HTMLElement | null>(null);
const side = useActualSide(el, () => content.value?.props.side ?? 'bottom');
let cancelFocus: (() => void) | undefined;

onMounted(() => {
  const node = el.value;
  context.contentEl.value = node;
  context.interactedOutside.value = false;
  linkPopup(node, context.triggerEl.value ?? context.anchorEl.value);
  if (!node) return;
  const event = new Event('openAutoFocus', { cancelable: true });
  context.notify.value?.('openAutoFocus', event);
  if (event.defaultPrevented || hasFocusWithin(node)) return;
  // 与 Radix FocusScope 一致：第一个可 Tab 的非链接元素，没有就聚焦面板自身。
  cancelFocus = focusSoon(
    () => tabbables(node).find((item) => item.tagName !== 'A') ?? node,
  );
});

onBeforeUnmount(() => {
  cancelFocus?.();
  const node = el.value;
  const trigger = context.triggerEl.value;
  const active = document.activeElement;
  // 焦点还在面板里（或已经丢到 body 上）才归还；已经去了别处（比如同时打开的
  // Dialog）就不要抢。
  const held =
    !active || active === document.body || (!!node && hasFocusWithin(node));
  const event = new Event('closeAutoFocus', { cancelable: true });
  context.notify.value?.('closeAutoFocus', event);
  if (
    held &&
    !event.defaultPrevented &&
    !context.interactedOutside.value &&
    trigger?.isConnected
  ) {
    trigger.focus({ preventScroll: true });
  }
  context.contentEl.value = null;
  context.interactedOutside.value = false;
});

function onKeydown(event: KeyboardEvent): void {
  if (el.value) loopTabWithin(event, el.value);
}
</script>

<template>
  <div
    v-if="content"
    :id="context.contentId"
    ref="el"
    role="dialog"
    tabindex="-1"
    data-slot="popover-content"
    :data-side="side"
    :data-align="content.props.align ?? 'center'"
    data-state="open"
    v-bind="content.attrs"
    :class="
      cn(
        'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 w-72 origin-(--radix-popover-content-transform-origin) rounded-md border p-4 shadow-md outline-hidden',
        content.props.class,
      )
    "
    @keydown="onKeydown"
  >
    <SlotOutlet
      :slots="content.slots"
      :version="context.registry.version.value"
    />
  </div>
</template>
