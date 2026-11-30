<script setup lang="ts">
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import { computed } from 'vue';

import HealthRingCompact from '@/components/dashboard/health-ring-compact.vue';
import HealthRing from '@/components/dashboard/health-ring.vue';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { RUNTIME_LABELS } from '@/lib/phase-colors';
import { computeTeamAnalytics } from '@/lib/team-analytics';
import { AlertTriangle } from '@lucide/vue';

const props = defineProps<{
  allWorkers: WorkerResponse[];
  team: TeamResponse;
}>();

const analytics = computed(() =>
  computeTeamAnalytics(props.team, props.allWorkers),
);
const memberHealth = computed(() => [
  ...analytics.value.memberHealth.entries(),
]);
const runtimeDistribution = computed(() =>
  Object.entries(analytics.value.runtimeDistribution),
);
</script>

<template>
  <div class="space-y-4 p-4 bg-muted/20 rounded-lg border border-border/50">
    <!-- Header with overall score -->
    <div class="flex items-center gap-4">
      <HealthRing
        :score="analytics.healthScore"
        :size="64"
        :stroke-width="5"
        :label="analytics.label"
      />
      <div class="flex-1 space-y-1">
        <h4 class="text-sm font-semibold">团队健康度</h4>
        <div class="flex items-center gap-2">
          <span class="text-xs text-muted-foreground">就绪率</span>
          <Progress :value="analytics.readinessPct" class="h-1.5 flex-1" />
          <span class="text-xs font-mono">{{ analytics.readinessPct }}%</span>
        </div>
        <p class="text-xs text-muted-foreground">
          {{ props.team.readyWorkers }}/{{ props.team.totalWorkers }} Workers
          就绪
        </p>
      </div>
    </div>

    <!-- Critical workers warning -->
    <div
      v-if="analytics.criticalWorkers.length > 0"
      class="flex items-start gap-2 p-2 rounded bg-red-500/10 border border-red-500/20"
    >
      <AlertTriangle
        class="w-4 h-4 text-red-500 shrink-0 mt-0.5"
        aria-hidden="true"
      />
      <div>
        <p class="text-xs font-medium text-red-500">异常 Workers</p>
        <p class="text-xs text-muted-foreground">
          {{ analytics.criticalWorkers.join(', ') }}
        </p>
      </div>
    </div>

    <!-- Member health grid -->
    <div v-if="memberHealth.length > 0">
      <p class="text-xs font-medium mb-2">成员健康</p>
      <div class="grid grid-cols-2 gap-2">
        <div
          v-for="[name, score] in memberHealth"
          :key="name"
          class="flex items-center gap-2 p-1.5 rounded bg-background/50"
        >
          <HealthRingCompact :score="score" :size="20" />
          <span class="text-xs truncate">{{ name }}</span>
        </div>
      </div>
    </div>

    <!-- Runtime distribution -->
    <div v-if="runtimeDistribution.length > 0">
      <p class="text-xs font-medium mb-1.5">运行时分布</p>
      <div class="flex flex-wrap gap-1.5">
        <Badge
          v-for="[runtime, count] in runtimeDistribution"
          :key="runtime"
          variant="secondary"
          class="text-xs"
        >
          {{ RUNTIME_LABELS[runtime] || runtime }}: {{ count }}
        </Badge>
      </div>
    </div>
  </div>
</template>
