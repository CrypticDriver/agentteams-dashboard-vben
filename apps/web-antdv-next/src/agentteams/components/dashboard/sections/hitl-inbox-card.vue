<script setup lang="ts">
// 待决策卡（HITL 收件箱）：待确认项 + 已暂停项目 + 待接受的 Matrix 邀请。
// 三者皆空时不渲染（原版 return null）。无 props、无事件。
import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useProjects } from '@/hooks/use-projects';
import { selectConfirmationList, useHitlInboxStore } from '@/lib/hitl-inbox';
import {
  formatInterventionTimeout,
  partitionByAge,
  useInterventionTimeoutMs,
} from '@/lib/intervention-timeout';
import { useInviteStore } from '@/lib/matrix-invite-store';
import { useSectionStore } from '@/lib/section-store';
import { ChevronDown, ChevronRight, ShieldAlert } from '@lucide/vue';

import ConfirmationRow from './hitl-inbox-card-confirmation-row.vue';
import PausedProjectRow from './hitl-inbox-card-paused-project-row.vue';
import TimeoutPicker from './hitl-inbox-card-timeout-picker.vue';

const confirmationsMap = useHitlInboxStore((s) => s.confirmations);
const confirmations = computed(() =>
  selectConfirmationList(confirmationsMap.value),
);
// C-4：待办不再静默截断后，列表可以长起来。超过等待窗口的项收到「更早待处理」
// 分组里，默认折叠 —— 不删、不丢，展开就能看到，计数仍包含它们。
const timeoutMs = useInterventionTimeoutMs();
const showAged = ref(false);
const partitioned = computed(() =>
  partitionByAge(confirmations.value, timeoutMs.value),
);
const { data: projectList } = useProjects();
const { data: workers } = useWorkers();
const { data: teams } = useTeams();
const { data: managers } = useManagers();

const pausedProjects = computed(() =>
  (projectList.value?.projects ?? []).filter((p) => p.status === 'paused'),
);

// F-5 / 需求 3.6: the inbox card stays mounted even when confirmations
// and paused projects are empty, as long as there are pending Matrix
// invites — the operator still needs to act on them.
const invitesMap = useInviteStore((s) => s.invites);
const pendingInvites = computed(() => Object.values(invitesMap.value));

const roomLabels = computed(() => {
  const labels: Record<string, string> = {};
  for (const worker of workers.value ?? []) {
    if (worker.roomID) labels[worker.roomID] = worker.name;
  }
  for (const team of teams.value ?? []) {
    if (team.teamRoomID) labels[team.teamRoomID] = team.teamName || team.name;
  }
  for (const manager of managers.value ?? []) {
    if (manager.roomID) labels[manager.roomID] = manager.name;
  }
  return labels;
});

// F-5 / 需求 3.6: jump to the chat section with the invite inbox
// pre-opened. The chat-room sidebar pulls takePendingInbox() during
// render (atomic store consumer) so the click does not need an
// effect setState.
function openInvites() {
  useSectionStore.getState().setActiveSection('chat');
}
</script>

<template>
  <Card
    v-if="
      !(
        confirmations.length === 0 &&
        pausedProjects.length === 0 &&
        pendingInvites.length === 0
      )
    "
    class="glass-card border-amber-500/20"
  >
    <CardHeader class="pb-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <CardTitle class="text-sm font-semibold flex items-center gap-2">
          <ShieldAlert class="w-4 h-4 text-amber-500" aria-hidden="true" />
          待决策
          <Badge
            variant="outline"
            class="text-xs h-4 px-1.5 border-amber-500/30 text-amber-600 dark:text-amber-400"
          >
            {{ confirmations.length + pausedProjects.length }}
          </Badge>
          <Badge
            v-if="pendingInvites.length > 0"
            variant="outline"
            class="text-xs h-4 px-1.5 border-sky-500/30 text-sky-600 dark:text-sky-400"
          >
            待接受的 Matrix 邀请 {{ pendingInvites.length }}
          </Badge>
        </CardTitle>
        <TimeoutPicker :timeout-ms="timeoutMs" />
      </div>
    </CardHeader>
    <CardContent class="pt-0 space-y-1.5">
      <button
        v-if="pendingInvites.length > 0"
        type="button"
        class="w-full text-left rounded-lg border border-sky-500/20 bg-sky-500/5 hover:bg-sky-500/10 px-3 py-2 transition-colors"
        @click="openInvites"
      >
        <div class="text-sm font-medium">
          {{ pendingInvites.length }} 个房间邀请未处理
        </div>
        <div class="mt-0.5 text-xs text-muted-foreground">打开聊天面板查看</div>
      </button>
      <ConfirmationRow
        v-for="item in partitioned.fresh"
        :key="item.id"
        :item="item"
        :room-label="roomLabels[item.roomId] ?? item.roomId"
      />
      <template v-if="partitioned.aged.length > 0">
        <button
          type="button"
          :aria-expanded="showAged"
          class="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
          @click="showAged = !showAged"
        >
          <ChevronDown
            v-if="showAged"
            class="h-3 w-3 shrink-0"
            aria-hidden="true"
          />
          <ChevronRight v-else class="h-3 w-3 shrink-0" aria-hidden="true" />
          另有 {{ partitioned.aged.length }} 条更早待处理（超过
          {{ formatInterventionTimeout(timeoutMs) }}）
        </button>
        <template v-if="showAged">
          <ConfirmationRow
            v-for="item in partitioned.aged"
            :key="item.id"
            :item="item"
            :room-label="roomLabels[item.roomId] ?? item.roomId"
          />
        </template>
      </template>
      <PausedProjectRow
        v-for="project in pausedProjects"
        :key="`${project.team_id ?? ''}:${project.project_id}`"
        :project="project"
      />
    </CardContent>
  </Card>
</template>
