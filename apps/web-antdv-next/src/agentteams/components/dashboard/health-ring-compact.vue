<script setup lang="ts">
import { computed } from 'vue';

import { healthScoreStrokeColor } from '@/lib/agent-health';

/** Compact inline health badge — just the ring, no label */
const props = withDefaults(
  defineProps<{
    score: number;
    size?: number;
  }>(),
  { size: 28 },
);

const strokeWidth = 2.5;
const radius = computed(() => (props.size - strokeWidth) / 2);
const circumference = computed(() => 2 * Math.PI * radius.value);
const offset = computed(
  () => circumference.value - (props.score / 100) * circumference.value,
);
const strokeColor = computed(() => healthScoreStrokeColor(props.score));
const center = computed(() => props.size / 2);
</script>

<template>
  <div
    class="relative inline-flex items-center justify-center"
    :style="{ width: `${props.size}px`, height: `${props.size}px` }"
  >
    <svg :width="props.size" :height="props.size" class="transform -rotate-90">
      <circle
        :cx="center"
        :cy="center"
        :r="radius"
        fill="none"
        stroke="currentColor"
        class="text-muted/30"
        :stroke-width="strokeWidth"
      />
      <circle
        :cx="center"
        :cy="center"
        :r="radius"
        fill="none"
        :stroke="strokeColor"
        :stroke-width="strokeWidth"
        stroke-linecap="round"
        :stroke-dasharray="circumference"
        :stroke-dashoffset="offset"
        style="transition: stroke-dashoffset 0.5s ease"
      />
    </svg>
    <span class="absolute text-xs font-bold" :style="{ color: strokeColor }">
      {{ props.score }}
    </span>
  </div>
</template>
