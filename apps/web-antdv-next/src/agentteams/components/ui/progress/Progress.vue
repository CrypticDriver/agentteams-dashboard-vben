<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { computed } from 'vue';

import { cn } from '@/lib/utils';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    max?: number;
    /** 0–max；`null` / 不传表示不确定进度（指示条停在 0）。 */
    value?: null | number;
  }>(),
  { class: undefined, max: 100, value: undefined },
);

const state = computed(() => {
  if (props.value === null || props.value === undefined) return 'indeterminate';
  return props.value >= props.max ? 'complete' : 'loading';
});
</script>

<template>
  <div
    data-slot="progress"
    role="progressbar"
    aria-valuemin="0"
    :aria-valuemax="props.max"
    :aria-valuenow="props.value ?? undefined"
    :data-state="state"
    :data-value="props.value ?? undefined"
    :data-max="props.max"
    :class="
      cn(
        'bg-primary/20 relative h-2 w-full overflow-hidden rounded-full',
        props.class,
      )
    "
  >
    <div
      data-slot="progress-indicator"
      :data-state="state"
      class="bg-primary h-full w-full flex-1 transition-all"
      :style="{ transform: `translateX(-${100 - (props.value || 0)}%)` }"
    ></div>
  </div>
</template>
