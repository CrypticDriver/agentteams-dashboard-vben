<script setup lang="ts">
import type { ClassProp } from '@/components/ui/_shared/types';

import { computed } from 'vue';

import { healthScoreStrokeColor } from '@/lib/agent-health';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    /** Optional text below the score */
    label?: string;
    /** 0-100 */
    score: number;
    /** px, default 40 */
    size?: number;
    /** px, default 3 */
    strokeWidth?: number;
  }>(),
  { class: '', label: undefined, size: 40, strokeWidth: 3 },
);

const radius = computed(() => (props.size - props.strokeWidth) / 2);
const circumference = computed(() => 2 * Math.PI * radius.value);
const offset = computed(
  () => circumference.value - (props.score / 100) * circumference.value,
);
const strokeColor = computed(() => healthScoreStrokeColor(props.score));
const center = computed(() => props.size / 2);
</script>

<template>
  <div class="inline-flex flex-col items-center gap-0.5" :class="[props.class]">
    <svg :width="props.size" :height="props.size" class="transform -rotate-90">
      <!-- Background circle -->
      <circle
        :cx="center"
        :cy="center"
        :r="radius"
        fill="none"
        stroke="currentColor"
        class="text-muted/30"
        :stroke-width="props.strokeWidth"
      />
      <!-- Score arc -->
      <circle
        :cx="center"
        :cy="center"
        :r="radius"
        fill="none"
        :stroke="strokeColor"
        :stroke-width="props.strokeWidth"
        stroke-linecap="round"
        :stroke-dasharray="circumference"
        :stroke-dashoffset="offset"
        style="transition: stroke-dashoffset 0.5s ease"
      />
    </svg>
    <!-- Score text centered over the ring -->
    <span
      class="absolute text-xs font-bold"
      :style="{
        width: `${props.size}px`,
        height: `${props.size}px`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transform: 'none',
        color: strokeColor,
      }"
    >
      {{ props.score }}
    </span>
    <span v-if="props.label" class="text-xs text-muted-foreground leading-none">
      {{ props.label }}
    </span>
  </div>
</template>
