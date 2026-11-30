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

/**
 * `click` 声明为组件事件（而不是原生透传），保证调用方的监听先执行；
 * 监听里 `event.preventDefault()` 可以阻止自动关闭（与 Radix 一致）。
 */
const emit = defineEmits<{ click: [event: MouseEvent] }>();

const context = useOverlay('AlertDialogAction');

function onClick(event: MouseEvent): void {
  emit('click', event);
  if (!event.defaultPrevented) context.setOpen(false);
}
</script>

<template>
  <button
    :type="props.type"
    data-slot="alert-dialog-action"
    :class="cn(buttonVariants(), props.class)"
    @click="onClick"
  >
    <slot></slot>
  </button>
</template>
