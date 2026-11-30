<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue';

import { cn } from '@/lib/utils';

import { readContent } from '../_shared/content-registry';
import { focusSoon, hasFocusWithin } from '../_shared/focus';
import { createTypeahead, enabledItems, itemForKey } from '../_shared/list-nav';
import { SlotOutlet } from '../_shared/slot';
import { useActualSide } from '../_shared/use-actual-side';
import { linkPopup } from '../_shared/use-dismiss-outside';
import { usePopupMetrics } from '../_shared/use-popup-metrics';
import {
  DROPDOWN_MENU_KEY,
  DROPDOWN_MENU_SUB_KEY,
  ITEM_SELECTOR,
} from './context';

/** 内部组件：菜单里真正可见的那块面板（根菜单与子菜单共用）。 */
defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<{ sub?: boolean }>(), { sub: false });

const root = inject(DROPDOWN_MENU_KEY, undefined);
const subSurface = inject(DROPDOWN_MENU_SUB_KEY, undefined);
const found = props.sub ? subSurface : root;
if (!found) {
  throw new Error('DropdownMenuPopup 必须放在 <DropdownMenu> 里面');
}
const surface = found;

const content = computed(() => readContent(surface.registry));
const el = ref<HTMLElement | null>(null);
const side = useActualSide(el, () =>
  props.sub ? 'right' : (content.value?.props.side ?? 'bottom'),
);
const metrics = usePopupMetrics(
  surface.open,
  () => surface.triggerEl.value,
  () => content.value?.props.sideOffset ?? 4,
);
const labelledBy = ref<string>();
const typeahead = createTypeahead();
let cancelFocus: (() => void) | undefined;

const BASE =
  'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-[8rem] origin-(--radix-dropdown-menu-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-md border p-1 shadow-md';
const SUB_BASE =
  'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 min-w-[8rem] origin-(--radix-dropdown-menu-content-transform-origin) overflow-hidden rounded-md border p-1 shadow-lg';

onMounted(() => {
  const node = el.value;
  surface.contentEl.value = node;
  surface.interactedOutside.value = false;
  labelledBy.value = surface.triggerEl.value?.id || undefined;
  linkPopup(node, surface.triggerEl.value);
  if (!node) return;
  const keyboard = surface.keyboardOpen.value;
  cancelFocus = focusSoon(() =>
    keyboard ? (enabledItems(node, ITEM_SELECTOR)[0] ?? node) : node,
  );
});

onBeforeUnmount(() => {
  cancelFocus?.();
  const node = el.value;
  const trigger = surface.triggerEl.value;
  const active = document.activeElement;
  // 焦点还在面板里（或已经丢到 body 上）才归还；已经去了别处（比如同时打开的
  // Dialog）就不要抢。
  const held =
    !active || active === document.body || (!!node && hasFocusWithin(node));
  if (held && !surface.interactedOutside.value && trigger?.isConnected) {
    trigger.focus({ preventScroll: true });
  }
  surface.contentEl.value = null;
  surface.interactedOutside.value = false;
});

function onKeydown(event: KeyboardEvent): void {
  const node = el.value;
  if (!node || event.defaultPrevented) return;
  const target = event.target;
  // 只管焦点在本面板（面板自身或条目）时的按键；面板里嵌的输入框不干预。
  if (
    !(target instanceof HTMLElement) ||
    (target !== node && !target.matches(ITEM_SELECTOR))
  ) {
    return;
  }
  if (event.key === 'Tab') {
    // 菜单不用 Tab 导航（与 Radix 一致）；同时不让 antd 的全局监听把菜单关掉。
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (props.sub && event.key === 'ArrowLeft') {
    event.preventDefault();
    surface.setOpen(false);
    surface.triggerEl.value?.focus({ preventScroll: true });
    return;
  }
  const items = enabledItems(node, ITEM_SELECTOR);
  const current = target === node ? null : target;
  if (event.key === 'Enter' || event.key === ' ') {
    if (current) {
      event.preventDefault();
      current.click();
    }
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
  next?.focus();
}
</script>

<template>
  <div
    v-if="content"
    :id="surface.contentId"
    ref="el"
    role="menu"
    aria-orientation="vertical"
    :aria-labelledby="labelledBy"
    tabindex="-1"
    :data-slot="sub ? 'dropdown-menu-sub-content' : 'dropdown-menu-content'"
    :data-side="side"
    :data-align="sub ? 'start' : (content.props.align ?? 'center')"
    data-state="open"
    v-bind="content.attrs"
    :class="cn(sub ? SUB_BASE : BASE, content.props.class)"
    :style="{
      outline: 'none',
      '--radix-dropdown-menu-content-available-height': `${metrics.availableHeight}px`,
      '--radix-dropdown-menu-content-available-width': `${metrics.availableWidth}px`,
      '--radix-dropdown-menu-trigger-height': `${metrics.triggerHeight}px`,
      '--radix-dropdown-menu-trigger-width': `${metrics.triggerWidth}px`,
    }"
    @keydown="onKeydown"
  >
    <SlotOutlet
      :slots="content.slots"
      :version="surface.registry.version.value"
    />
  </div>
</template>
