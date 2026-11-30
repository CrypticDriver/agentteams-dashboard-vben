<script setup lang="ts">
import type { WorkerResponse } from '@/lib/agentteams-api';

import HealthRing from '@/components/dashboard/health-ring.vue';
import { useAgentHealth } from '@/hooks/use-agent-health';

import HealthBar from './worker-detail-dialog-health-bar.vue';

const props = defineProps<{
  worker: WorkerResponse;
}>();

const health = useAgentHealth(() => props.worker);
</script>

<template>
  <div
    v-if="health"
    class="flex items-center gap-4 p-3 rounded-lg bg-muted/30 border border-border/50"
  >
    <HealthRing
      :score="health.overall"
      :size="56"
      :stroke-width="4"
      :label="health.label"
    />
    <div class="flex-1 space-y-1.5">
      <HealthBar label="可用性" :value="health.availability" />
      <HealthBar label="稳定性" :value="health.stability" />
      <HealthBar label="就绪度" :value="health.readiness" />
    </div>
  </div>
</template>
