<script setup lang="ts">
import type { DistributeStep } from './skill-distribute-to-worker-dialog';

import { computed } from 'vue';

import { Check, Loader2 } from '@lucide/vue';

const props = defineProps<{
  activeStep: DistributeStep;
  label: string;
  stepKey: DistributeStep;
}>();

const order: DistributeStep[] = [
  'downloading',
  'uploading',
  'restarting',
  'done',
];

const state = computed<'done' | 'pending' | 'running'>(() => {
  const activeIdx = order.indexOf(props.activeStep);
  const stepIdx = order.indexOf(props.stepKey);
  if (stepIdx < activeIdx) return 'done';
  else if (stepIdx === activeIdx) return 'running';
  return 'pending';
});
</script>

<template>
  <div class="flex items-center gap-2 text-sm">
    <Loader2
      v-if="state === 'running'"
      class="h-4 w-4 animate-spin text-primary"
      aria-hidden="true"
    />
    <Check
      v-else-if="state === 'done'"
      class="h-4 w-4 text-green-500"
      aria-hidden="true"
    />
    <div
      v-else
      class="h-4 w-4 rounded-full border-2 border-muted-foreground/30"
    ></div>
    <span
      :class="
        state === 'pending'
          ? 'text-muted-foreground'
          : state === 'running'
            ? 'font-medium'
            : ''
      "
    >
      {{ props.label }}
    </span>
  </div>
</template>
