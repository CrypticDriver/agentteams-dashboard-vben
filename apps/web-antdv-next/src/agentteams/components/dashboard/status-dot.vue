<script setup lang="ts">
import type {
  HumanPhase,
  ManagerPhase,
  TeamPhase,
  WorkerPhase,
} from '@/lib/agentteams-api';

import { computed } from 'vue';

type StatusPhase = HumanPhase | ManagerPhase | TeamPhase | WorkerPhase;

type StatusTone =
  | 'amber'
  | 'amberFast'
  | 'amberSlow'
  | 'gray'
  | 'green'
  | 'red';
type StatusShape = 'circle' | 'cross' | 'square' | 'triangle';

interface ToneSpec {
  textClass: string;
  /** CSS animation class from globals.css ('' = static). */
  animClass: string;
  shape: StatusShape;
}

const props = defineProps<{
  phase: StatusPhase;
}>();

// Color + shape double encoding (color-blind friendly):
// green = circle, amber = triangle, red = X, gray = square.
const TONES: Record<StatusTone, ToneSpec> = {
  green: {
    textClass: 'text-emerald-500',
    animClass: 'status-dot-green',
    shape: 'circle',
  },
  amber: {
    textClass: 'text-amber-500',
    animClass: 'status-dot-amber',
    shape: 'triangle',
  },
  amberSlow: {
    textClass: 'text-amber-500',
    animClass: 'status-dot-amber-slow',
    shape: 'triangle',
  },
  amberFast: {
    textClass: 'text-amber-500',
    animClass: 'status-dot-amber-fast',
    shape: 'triangle',
  },
  red: {
    textClass: 'text-red-500',
    animClass: 'status-dot-red-fast',
    shape: 'cross',
  },
  gray: { textClass: 'text-gray-400', animClass: '', shape: 'square' },
};

function toneForPhase(phase: StatusPhase): ToneSpec {
  switch (phase) {
    case 'Active':
    case 'Ready':
    case 'Running': {
      return TONES.green;
    }
    case 'Degraded':
    case 'Failed': {
      return TONES.red; // 0.8s urgent pulse
    }
    case 'Pending':
    case 'Updating': {
      return TONES.amberFast; // 1s fast pulse — transitional state
    }
    case 'Sleeping': {
      return TONES.amberSlow; // 4s gentle pulse
    }
    case 'Stopped': {
      return TONES.gray;
    }
    default: {
      return TONES.gray;
    }
  }
}

const tone = computed(() => toneForPhase(props.phase));
</script>

<template>
  <span
    role="img"
    :aria-label="props.phase"
    :class="`inline-flex items-center justify-center w-2 h-2 rounded-full ${tone.textClass} ${tone.animClass}`"
  >
    <!-- 8x8 box matches the previous w-2 h-2 dot footprint. -->
    <svg
      v-if="tone.shape === 'triangle'"
      viewBox="0 0 8 8"
      class="w-2 h-2"
      aria-hidden="true"
    >
      <path d="M4 1.2 L7.2 6.8 H0.8 Z" fill="currentColor" />
    </svg>
    <svg
      v-else-if="tone.shape === 'cross'"
      viewBox="0 0 8 8"
      class="w-2 h-2"
      aria-hidden="true"
    >
      <path
        d="M1.6 1.6 L6.4 6.4 M6.4 1.6 L1.6 6.4"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        fill="none"
      />
    </svg>
    <svg
      v-else-if="tone.shape === 'square'"
      viewBox="0 0 8 8"
      class="w-2 h-2"
      aria-hidden="true"
    >
      <rect x="1" y="1" width="6" height="6" rx="1" fill="currentColor" />
    </svg>
    <span
      v-else
      class="block w-2 h-2 rounded-full bg-current"
      aria-hidden="true"
    ></span>
  </span>
</template>
