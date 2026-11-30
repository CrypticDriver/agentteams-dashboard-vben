<script setup lang="ts">
import type { RegisteredContent } from '../_shared/content-registry';
import type { PopoverContentProps, PopoverContext } from './context';

import { computed, provide, ref, shallowRef, useId } from 'vue';

import { POPOVER_KEY } from './context';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    defaultOpen?: boolean;
    /** 仅为兼容原版写法而接收；始终按非模态处理（页面里没有用到 modal）。 */
    modal?: boolean;
    open?: boolean;
  }>(),
  { defaultOpen: false, modal: false, open: undefined },
);

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

const inner = ref(props.defaultOpen);
const open = computed(() =>
  props.open === undefined ? inner.value : props.open,
);

const context: PopoverContext = {
  anchorCount: ref(0),
  anchorEl: shallowRef(null),
  contentEl: shallowRef(null),
  contentId: useId(),
  interactedOutside: { value: false },
  notify: shallowRef(),
  open,
  registry: {
    content: shallowRef<RegisteredContent<PopoverContentProps> | undefined>(),
    version: ref(0),
  },
  setOpen(next) {
    if (next === open.value) return;
    if (props.open === undefined) inner.value = next;
    emit('update:open', next);
  },
  triggerEl: shallowRef(null),
};
provide(POPOVER_KEY, context);
</script>

<template>
  <slot :open="open"></slot>
</template>
