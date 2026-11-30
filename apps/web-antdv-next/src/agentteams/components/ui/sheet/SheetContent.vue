<script lang="ts">
export type SheetSide = 'bottom' | 'left' | 'right' | 'top';
</script>

<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

import OverlayContent from '../_shared/overlay/OverlayContent.vue';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    showCloseButton?: boolean;
    side?: SheetSide;
  }>(),
  { class: undefined, showCloseButton: true, side: 'right' },
);

const emit = defineEmits<{
  closeAutoFocus: [event: Event];
  openAutoFocus: [event: Event];
}>();
</script>

<template>
  <OverlayContent
    v-bind="$attrs"
    :side="props.side"
    :class="
      cn(
        'bg-background data-[state=open]:animate-in data-[state=closed]:animate-out fixed z-50 flex flex-col gap-4 shadow-lg transition ease-in-out data-[state=closed]:duration-200 data-[state=open]:duration-300',
        props.side === 'right' &&
          'inset-y-0 right-0 h-full w-full border-l data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:max-w-[480px]',
        props.side === 'left' &&
          'inset-y-0 left-0 h-full w-full border-r data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left sm:max-w-[480px]',
        props.side === 'top' &&
          'inset-x-0 top-0 h-auto border-b data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top',
        props.side === 'bottom' &&
          'inset-x-0 bottom-0 h-auto border-t data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom',
        props.class,
      )
    "
    :show-close-button="props.showCloseButton"
    close-label="关闭"
    @open-auto-focus="emit('openAutoFocus', $event)"
    @close-auto-focus="emit('closeAutoFocus', $event)"
  >
    <slot></slot>
  </OverlayContent>
</template>
