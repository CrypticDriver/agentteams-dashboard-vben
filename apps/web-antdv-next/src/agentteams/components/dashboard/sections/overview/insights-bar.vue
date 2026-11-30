<script setup lang="ts">
import type {
  InfrastructureInfo,
  ManagerResponse,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';
import type { DeploymentMode } from '@/lib/deployment-mode';

import { computed } from 'vue';

import { computeInsights } from '@/lib/insights-engine';

import InsightBadge from './insight-badge.vue';

const props = defineProps<{
  infrastructure: InfrastructureInfo | null | undefined;
  isConnected: boolean;
  managers: ManagerResponse[] | undefined;
  mode: DeploymentMode | null | undefined;
  teams: TeamResponse[] | undefined;
  workers: undefined | WorkerResponse[];
}>();

const insights = computed(() =>
  computeInsights(
    props.workers,
    props.teams,
    props.managers,
    props.infrastructure ?? undefined,
    props.isConnected,
    props.mode,
  ),
);
</script>

<template>
  <div
    v-if="insights.length > 0"
    class="flex gap-2 overflow-x-auto pb-1 scrollbar-none"
  >
    <InsightBadge
      v-for="insight in insights"
      :key="insight.id"
      :insight="insight"
    />
  </div>
</template>
