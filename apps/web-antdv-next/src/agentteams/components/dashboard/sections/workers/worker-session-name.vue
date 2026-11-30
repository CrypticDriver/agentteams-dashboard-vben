<script setup lang="ts">
import WorkerSessionDot from '@/components/worker-session-dot.vue';
import { useWorkerSessionState } from '@/hooks/use-worker-session-state';

/**
 * Worker name + session dot (A17). Row-level component (hooks cannot
 * live in the list map callback) — shared by the card and table views.
 * The dot sits next to the name; the leading StatusDot (CR phase)
 * stays untouched — process-level vs session-level, two axes (v1.51
 * decision b).
 */
const props = withDefaults(
  defineProps<{
    class?: string;
    worker: {
      matrixUserID?: string;
      name: string;
      phase?: string;
      roomID?: string;
    };
  }>(),
  { class: '' },
);

const state = useWorkerSessionState(() => props.worker);
</script>

<template>
  <!-- A worker without a Matrix identity has no session to show — name
       only, no dot (a gray "no task" dot would be a lie). -->
  <span
    v-if="!props.worker.matrixUserID"
    :class="`font-medium truncate ${props.class}`"
  >
    {{ props.worker.name }}
  </span>
  <span
    v-else
    :class="`inline-flex min-w-0 items-center gap-1.5 ${props.class}`"
  >
    <span class="font-medium truncate">{{ props.worker.name }}</span>
    <WorkerSessionDot :state="state" />
  </span>
</template>
