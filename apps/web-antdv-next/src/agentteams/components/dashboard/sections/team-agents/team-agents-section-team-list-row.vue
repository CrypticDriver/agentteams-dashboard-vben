<script setup lang="ts">
// A1：团队行——头像（leader 首字母兜底）+ 名 + leader 会话灯（A5）+
// 待决策徽章 + 成员/休眠/异常计数 + 匹配成员提示 + 选中态。
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import type { TeamAgentRow } from './team-agents-logic';

import { computed } from 'vue';

import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import WorkerSessionDot from '@/components/worker-session-dot.vue';
import { useWorkerSessionState } from '@/hooks/use-worker-session-state';
import { Users } from '@lucide/vue';

import {
  leaderWorker,
  teamAgentCounts,
  teamMembers,
} from './team-agents-logic';
import { useTeamAttentionCount } from './team-agents-section';

const props = defineProps<{
  row: TeamAgentRow;
  selected: boolean;
  workers: undefined | WorkerResponse[];
}>();

const emit = defineEmits<{
  select: [team: TeamResponse];
}>();

const team = computed(() => props.row.team);
const members = computed(() => teamMembers(team.value, props.workers));
const counts = computed(() => teamAgentCounts(members.value));
const leader = computed(() => leaderWorker(team.value, props.workers));
const sessionState = useWorkerSessionState(() => ({
  matrixUserID: leader.value?.matrixUserID,
  roomID: leader.value?.roomID,
  phase: leader.value?.phase,
}));
const attentionCount = useTeamAttentionCount(() => team.value.name);
const memberTotal = computed(
  () => team.value.workerNames?.length || team.value.totalWorkers,
);
</script>

<template>
  <li class="min-w-0">
    <button
      type="button"
      :aria-current="props.selected ? 'true' : undefined"
      :class="`flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
        props.selected ? 'bg-primary/10' : 'hover:bg-muted/50'
      }`"
      @click="emit('select', team)"
    >
      <Avatar class="size-7 shrink-0">
        <AvatarFallback class="bg-muted text-xs">
          <template v-if="leader">
            {{ leader.name.slice(0, 1).toUpperCase() }}
          </template>
          <Users v-else class="size-3.5" aria-hidden="true" />
        </AvatarFallback>
      </Avatar>
      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="flex min-w-0 items-center gap-1.5">
          <span class="truncate text-xs font-medium">{{ team.name }}</span>
          <WorkerSessionDot v-if="leader" :state="sessionState" />
          <Badge
            v-if="attentionCount > 0"
            variant="outline"
            class="shrink-0 border-amber-500/40 bg-amber-500/10 text-xs text-amber-600 dark:text-amber-400"
          >
            待决策 {{ attentionCount }}
          </Badge>
        </span>
        <span
          class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground"
        >
          <span>成员 {{ memberTotal }}</span>
          <Badge
            v-if="counts.sleeping > 0"
            variant="outline"
            class="shrink-0 px-1.5 text-xs"
          >
            休眠 {{ counts.sleeping }}
          </Badge>
          <Badge
            v-if="counts.abnormal > 0"
            variant="outline"
            class="shrink-0 border-destructive/40 bg-destructive/10 px-1.5 text-xs text-destructive"
          >
            异常 {{ counts.abnormal }}
          </Badge>
          <span
            v-if="props.row.matchedMembers.length > 0"
            class="min-w-0 truncate text-primary"
          >
            匹配成员：{{ props.row.matchedMembers.join('、') }}
          </span>
        </span>
      </span>
    </button>
  </li>
</template>
