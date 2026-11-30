<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

import { useOverlay } from '../_shared/overlay/context';
import { buttonVariants } from '../button';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    type?: 'button' | 'reset' | 'submit';
  }>(),
  { class: undefined, type: 'button' },
);

/** 同 AlertDialogAction：调用方的 click 监听先执行，preventDefault 可阻止关闭。 */
const emit = defineEmits<{ click: [event: MouseEvent] }>();

const context = useOverlay('AlertDialogCancel');

function onClick(event: MouseEvent): void {
  emit('click', event);
  if (!event.defaultPrevented) context.setOpen(false);
}
</script>

<template>
  <button
    :type="props.type"
    data-slot="alert-dialog-cancel"
    :class="cn(buttonVariants({ variant: 'outline' }), props.class)"
    @click="onClick"
  >
    <slot></slot>
  </button>
</template>
