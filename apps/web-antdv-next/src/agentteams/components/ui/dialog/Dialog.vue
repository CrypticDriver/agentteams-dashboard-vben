<script setup lang="ts">
import { useOverlayRoot } from '../_shared/overlay/context';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    defaultOpen?: boolean;
    /** 不传 = 非受控（配合 DialogTrigger / DialogClose 使用）。 */
    open?: boolean;
  }>(),
  { defaultOpen: false, open: undefined },
);

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

const context = useOverlayRoot('dialog', props, (open) =>
  emit('update:open', open),
);
</script>

<template>
  <slot :open="context.open.value"></slot>
</template>
