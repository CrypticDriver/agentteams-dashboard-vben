<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

import OverlayContent from '../_shared/overlay/OverlayContent.vue';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    showCloseButton?: boolean;
  }>(),
  { class: undefined, showCloseButton: true },
);

const emit = defineEmits<{
  closeAutoFocus: [event: Event];
  openAutoFocus: [event: Event];
}>();
</script>

<template>
  <OverlayContent
    v-bind="$attrs"
    :class="
      cn(
        'bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid max-h-[calc(100dvh-2rem)] w-full min-w-0 max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 overflow-x-hidden overflow-y-auto rounded-lg border p-6 shadow-lg duration-200 sm:max-w-lg [&>*]:min-w-0',
        props.class,
      )
    "
    :show-close-button="props.showCloseButton"
    close-label="Close"
    @open-auto-focus="emit('openAutoFocus', $event)"
    @close-auto-focus="emit('closeAutoFocus', $event)"
  >
    <slot></slot>
  </OverlayContent>
</template>
