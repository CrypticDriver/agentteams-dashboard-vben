<script setup lang="ts">
import type { RegisteredContent } from '../_shared/content-registry';
import type { TooltipContentProps } from './context';

import { computed, inject, provide, ref, shallowRef, useId } from 'vue';

import { TOOLTIP_KEY, TOOLTIP_PROVIDER_KEY } from './context';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    defaultOpen?: boolean;
    /** 毫秒；不传则取 TooltipProvider 的值（默认 0）。 */
    delayDuration?: number;
    open?: boolean;
  }>(),
  { defaultOpen: false, delayDuration: undefined, open: undefined },
);

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

const provider = inject(TOOLTIP_PROVIDER_KEY, undefined);
const inner = ref(props.defaultOpen);
const open = computed(() =>
  props.open === undefined ? inner.value : props.open,
);

provide(TOOLTIP_KEY, {
  contentId: useId(),
  delayDuration: computed(
    () => props.delayDuration ?? provider?.delayDuration.value ?? 0,
  ),
  open,
  registry: {
    content: shallowRef<RegisteredContent<TooltipContentProps> | undefined>(),
    version: ref(0),
  },
  setOpen(next) {
    if (next === open.value) return;
    if (props.open === undefined) inner.value = next;
    emit('update:open', next);
  },
});
</script>

<template>
  <slot :open="open"></slot>
</template>
