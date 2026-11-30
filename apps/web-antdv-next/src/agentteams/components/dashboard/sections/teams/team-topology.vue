<script setup lang="ts">
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import { computed } from 'vue';

import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import { Badge } from '@/components/ui/badge';
import { Bot, Crown, Users } from '@lucide/vue';

import { getWorkersForTeam } from './team-selectors';

/**
 * 旧「查看拓扑」弹窗里的静态图（兼容 #console/resources 资源容器）。
 *
 * Leader 语义修正：`TeamResponse.leaderName` 是 Worker 名，只在 Worker 列表里
 * 解析；`team.admin` 才是 Manager。新「团队与Agent」页不使用本组件，改用
 * `sections/team-agents/interactive-team-topology`。
 */
const props = defineProps<{
  team: TeamResponse;
  workers: WorkerResponse[];
}>();

const teamWorkers = computed(() =>
  getWorkersForTeam(props.workers, props.team.name),
);
const leader = computed(
  () =>
    props.workers.find((worker) => worker.name === props.team.leaderName) ??
    null,
);
</script>

<template>
  <div class="flex flex-col items-center gap-0 py-4">
    <div
      class="flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-purple-500/40 bg-purple-500/10 shadow-sm"
    >
      <StatusDot :phase="leader?.phase ?? props.team.phase" />
      <Crown class="w-4 h-4 text-purple-500" aria-hidden="true" />
      <span class="text-sm font-medium">
        {{ props.team.leaderName || '未指定' }}
      </span>
      <Badge
        variant="outline"
        class="text-xs border-purple-500/30 text-purple-600 dark:text-purple-400"
      >
        Leader
      </Badge>
    </div>
    <div class="w-0.5 h-6 bg-purple-500/30"></div>
    <div
      class="flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-emerald-500/40 bg-emerald-500/10 shadow-sm"
    >
      <StatusDot :phase="props.team.phase" />
      <Users class="w-4 h-4 text-emerald-500" aria-hidden="true" />
      <span class="text-sm font-medium">{{ props.team.name }}</span>
      <PhaseBadge kind="team" :phase="props.team.phase" />
      <Badge v-if="props.team.admin?.name" variant="outline" class="text-xs">
        Manager {{ props.team.admin.name }}
      </Badge>
    </div>
    <template v-if="teamWorkers.length > 0">
      <div class="w-0.5 h-6 bg-emerald-500/30"></div>
      <div class="relative flex items-start justify-center gap-3 flex-wrap">
        <div
          v-if="teamWorkers.length > 1"
          class="absolute top-0 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] h-0.5 bg-emerald-500/20 max-w-[400px]"
        ></div>
        <div
          v-for="w in teamWorkers"
          :key="w.name"
          class="flex flex-col items-center"
        >
          <div class="w-0.5 h-4 bg-emerald-500/20"></div>
          <div
            class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5"
          >
            <StatusDot :phase="w.phase" />
            <Bot class="w-3 h-3 text-emerald-500" aria-hidden="true" />
            <span class="text-xs font-medium">{{ w.name }}</span>
          </div>
        </div>
      </div>
    </template>
    <p
      v-if="teamWorkers.length === 0"
      class="text-xs text-muted-foreground mt-2"
    >
      暂无 Worker
    </p>
  </div>
</template>
