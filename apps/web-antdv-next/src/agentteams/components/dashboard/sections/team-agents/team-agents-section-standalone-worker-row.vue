<script setup lang="ts">
// A5：独立 Worker 行（会话灯在名字前；未派生不渲染）。
import type { WorkerResponse } from '@/lib/agentteams-api';

import WorkerSessionDot from '@/components/worker-session-dot.vue';
import { useWorkerSessionState } from '@/hooks/use-worker-session-state';

const props = defineProps<{
  selected: boolean;
  worker: WorkerResponse;
}>();

const emit = defineEmits<{
  select: [worker: WorkerResponse];
}>();

const sessionState = useWorkerSessionState(() => ({
  matrixUserID: props.worker.matrixUserID,
  roomID: props.worker.roomID,
  phase: props.worker.phase,
}));
</script>

<template>
  <button
    type="button"
    :aria-current="props.selected ? 'true' : undefined"
    :class="`flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
      props.selected ? 'bg-primary/10' : 'hover:bg-muted/50'
    }`"
    @click="emit('select', props.worker)"
  >
    <WorkerSessionDot v-if="props.worker.matrixUserID" :state="sessionState" />
    <span class="min-w-0 truncate text-foreground">{{
      props.worker.name
    }}</span>
  </button>
</template>
