<script setup lang="ts">
import type { RunEndingPayload } from './run-ending-note';

import { computed } from 'vue';

import { AlertCircle, CheckCircle2, CircleSlash } from '@lucide/vue';

/**
 * Run-ending block (任务书 §6.2.7): how a runtime closed the run.
 * cancelled → warning strip, failed → danger strip, quiet → one muted line.
 */
const props = defineProps<{ payload: RunEndingPayload }>();

const isCancelled = computed(() => props.payload.kind === 'cancelled');
const tone = computed(() =>
  isCancelled.value
    ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400'
    : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400',
);
</script>

<template>
  <p
    v-if="props.payload.kind === 'quiet'"
    class="my-1 flex items-center gap-1.5 text-xs text-muted-foreground/70"
    data-testid="run-ending-quiet"
  >
    <CheckCircle2 class="h-3 w-3" aria-hidden="true" />
    {{ props.payload.title }}
  </p>
  <div
    v-else
    :role="isCancelled ? 'status' : 'alert'"
    :data-testid="isCancelled ? 'run-ending-cancelled' : 'run-ending-failed'"
    :class="`my-2 flex w-fit items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium ${tone}`"
  >
    <component
      :is="isCancelled ? CircleSlash : AlertCircle"
      class="h-3.5 w-3.5 shrink-0"
      aria-hidden="true"
    />
    {{ props.payload.title }}
  </div>
</template>
