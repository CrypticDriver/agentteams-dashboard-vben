<script setup lang="ts">
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Users } from '@lucide/vue';

import TeamAttentionPanel from './team-attention-panel.vue';
import TeamWorkersList from './team-detail-dialog-workers-list.vue';
import TeamHealthPanel from './team-health-panel.vue';

const props = defineProps<{
  team: null | TeamResponse;
  workers: WorkerResponse[];
}>();

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();

const DETAIL_FIELDS: Array<[string, (_t: TeamResponse) => string]> = [
  ['名称', (t) => t.name],
  ['团队名称', (t) => t.teamName || '-'],
  ['描述', (t) => t.description || '-'],
  ['Leader', (t) => t.leaderName || '-'],
  ['Leader 就绪', (t) => (t.leaderReady ? '是' : '否')],
  ['Workers', (t) => `${t.readyWorkers}/${t.totalWorkers}`],
  ['人类成员', (t) => (t.humanMembers || []).join(', ') || '-'],
  ['Worker 列表', (t) => (t.workerNames || []).join(', ') || '-'],
  ['团队房间', (t) => t.teamRoomID || '-'],
  ['Leader DM 房间', (t) => t.leaderDMRoomID || '-'],
  ['空闲超时', (t) => t.workerIdleTimeout || '-'],
  ['消息', (t) => t.message || '-'],
];
</script>

<template>
  <Dialog
    :open="!!props.team"
    @update:open="(open: boolean) => emit('update:open', open)"
  >
    <DialogContent
      class="sm:max-w-lg max-w-[95vw] max-h-[85vh] overflow-y-auto"
    >
      <DialogHeader>
        <DialogTitle>团队详情 - {{ props.team?.name }}</DialogTitle>
      </DialogHeader>
      <div v-if="props.team" class="space-y-3 py-4 text-sm">
        <div class="flex items-center gap-2 mb-3">
          <StatusDot :phase="props.team.phase" />
          <Users class="w-5 h-5 text-emerald-500" aria-hidden="true" />
          <PhaseBadge kind="team" :phase="props.team.phase" />
        </div>
        <TeamHealthPanel :team="props.team" :all-workers="props.workers" />
        <div
          v-for="[label, read] in DETAIL_FIELDS"
          :key="label"
          class="flex justify-between py-1 border-b border-border/50"
        >
          <span class="text-muted-foreground">{{ label }}</span>
          <span class="font-mono text-xs max-w-[60%] text-right break-all">
            {{ read(props.team) }}
          </span>
        </div>
        <div v-if="props.team.leaderHeartbeat" class="pt-2">
          <p class="text-muted-foreground mb-1">Leader 心跳</p>
          <p class="text-xs font-mono">
            启用: {{ props.team.leaderHeartbeat.enabled ? '是' : '否' }} / 间隔:
            {{ props.team.leaderHeartbeat.every }}
          </p>
        </div>
        <TeamWorkersList
          :team-name="props.team.name"
          :workers="props.workers"
        />
        <TeamAttentionPanel :team-name="props.team.name" />
      </div>
    </DialogContent>
  </Dialog>
</template>
