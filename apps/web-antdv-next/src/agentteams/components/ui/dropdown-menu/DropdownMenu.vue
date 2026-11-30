<script setup lang="ts">
import type { RegisteredContent } from '../_shared/content-registry';
import type { DropdownMenuContentProps, DropdownMenuContext } from './context';

import { computed, provide, ref, shallowRef, useId } from 'vue';

import { DROPDOWN_MENU_KEY } from './context';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    defaultOpen?: boolean;
    /** 仅为兼容原版写法而接收；菜单打开时不锁页面滚动、不屏蔽外部指针事件。 */
    modal?: boolean;
    open?: boolean;
  }>(),
  { defaultOpen: false, modal: true, open: undefined },
);

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

const inner = ref(props.defaultOpen);
const open = computed(() =>
  props.open === undefined ? inner.value : props.open,
);

function setOpen(next: boolean): void {
  if (next === open.value) return;
  if (props.open === undefined) inner.value = next;
  emit('update:open', next);
}

const context: DropdownMenuContext = {
  close() {
    const trigger = context.triggerEl.value;
    setOpen(false);
    // 立刻归还焦点（而不是等面板卸载）：条目的 select 常常紧接着打开 Dialog，
    // Dialog 记录"关闭后把焦点还给谁"时，焦点应当已经回到触发按钮上。
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  },
  contentEl: shallowRef(null),
  contentId: useId(),
  interactedOutside: { value: false },
  keyboardOpen: { value: false },
  open,
  registry: {
    content: shallowRef<
      RegisteredContent<DropdownMenuContentProps> | undefined
    >(),
    version: ref(0),
  },
  setOpen,
  triggerEl: shallowRef(null),
};
provide(DROPDOWN_MENU_KEY, context);
</script>

<template>
  <slot :open="open"></slot>
</template>
