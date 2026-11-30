<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { inject } from 'vue';

import { cn } from '@/lib/utils';
import { ChevronUpIcon } from '@lucide/vue';

import { SELECT_SCROLL_KEY } from './context';

/** 只在内容能往上滚时出现；鼠标停在上面自动滚动。SelectContent 已内置，一般不用自己放。 */
const props = defineProps<{ class?: ClassProp }>();
const scroll = inject(SELECT_SCROLL_KEY, undefined);
</script>

<template>
  <div
    v-if="scroll?.canScrollUp.value"
    aria-hidden="true"
    data-slot="select-scroll-up-button"
    :class="
      cn('flex cursor-default items-center justify-center py-1', props.class)
    "
    style="flex-shrink: 0"
    @pointerdown="scroll.startScroll(-1)"
    @pointermove="scroll.startScroll(-1)"
    @pointerleave="scroll.stopScroll()"
  >
    <ChevronUpIcon class="size-4" />
  </div>
</template>
