<script setup lang="ts">
// A4：列表底部「未归属团队的 Worker（N）」可折叠行（空 = 不渲染）。
import type { WorkerResponse } from '@/lib/agentteams-api';

import { ChevronDown, ChevronRight } from '@lucide/vue';

import StandaloneWorkerRow from './team-agents-section-standalone-worker-row.vue';

const props = defineProps<{
  expanded: boolean;
  selectedName: null | string;
  workers: WorkerResponse[];
}>();

const emit = defineEmits<{
  select: [worker: WorkerResponse];
  toggle: [];
}>();
</script>

<template>
  <div class="rounded-lg border border-dashed p-1">
    <button
      type="button"
      :aria-expanded="props.expanded"
      class="flex min-h-11 w-full cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-left text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      @click="emit('toggle')"
    >
      <span class="min-w-0 truncate">
        未归属团队的 Worker（{{ props.workers.length }}）
      </span>
      <ChevronDown
        v-if="props.expanded"
        class="ml-auto size-3.5 shrink-0"
        aria-hidden="true"
      />
      <ChevronRight
        v-else
        class="ml-auto size-3.5 shrink-0"
        aria-hidden="true"
      />
    </button>
    <div v-if="props.expanded" class="space-y-0.5 p-1.5">
      <p class="px-1 text-xs text-muted-foreground">
        独立
        Worker——能运行、能被私聊，不参与团队任务；点名字看详情，在团队设置里可加进团队。
      </p>
      <StandaloneWorkerRow
        v-for="worker in props.workers"
        :key="worker.name"
        :worker="worker"
        :selected="props.selectedName === worker.name"
        @select="(item: WorkerResponse) => emit('select', item)"
      />
    </div>
  </div>
</template>
