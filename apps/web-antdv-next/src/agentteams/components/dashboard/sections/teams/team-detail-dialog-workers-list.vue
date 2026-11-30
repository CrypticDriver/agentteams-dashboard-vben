<script setup lang="ts">
import type { WorkerResponse } from '@/lib/agentteams-api';

import { computed } from 'vue';

import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import { Bot } from '@lucide/vue';

import { getWorkersForTeam } from './team-selectors';

const props = defineProps<{
  teamName: string;
  workers: WorkerResponse[];
}>();

const teamWorkers = computed(() =>
  getWorkersForTeam(props.workers, props.teamName),
);
</script>

<template>
  <div v-if="teamWorkers.length === 0" class="pt-3 border-t border-border">
    <p class="text-muted-foreground text-xs">该团队暂无 Worker</p>
  </div>
  <div v-else class="pt-3 border-t border-border">
    <p class="text-muted-foreground mb-2">团队中的 Workers</p>
    <div class="space-y-2">
      <div
        v-for="w in teamWorkers"
        :key="w.name"
        class="flex items-center gap-2 p-2 rounded-lg bg-background/50"
      >
        <StatusDot :phase="w.phase" />
        <Bot class="w-4 h-4 text-emerald-500" aria-hidden="true" />
        <span class="text-xs font-medium">{{ w.name }}</span>
        <PhaseBadge kind="worker" :phase="w.phase" class="text-xs ml-auto" />
      </div>
    </div>
  </div>
</template>
