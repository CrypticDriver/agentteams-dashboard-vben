<script setup lang="ts">
// 可交互团队拓扑（团队与Agent 合并页的唯一拓扑实现）。
//
// - leader 只从 Worker 列表解析（`team.leaderName` 是 Worker 名，不是 Manager）；
// - Manager 展示用 `team.admin`；
// - 成员行是 div[role=button]（行内「拉起就绪」是嵌套按钮，HTML 不允许
//   button 套 button）：点击 / Enter / Space 打开 Worker 详情；
// - 头部齿轮打开团队设置（合并页 = 选中该团队，内联设置面板）。
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import type { InteractiveTeamTopologyProps } from './interactive-team-topology';

import { computed } from 'vue';

import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { AlertTriangle, ArrowLeft, Bot, Settings, Users } from '@lucide/vue';

import MillforgeEntryCard from '../teams/millforge/millforge-entry-card.vue';
import { roleBadgeClass } from './interactive-team-topology';
import MemberEnsureReadyButton from './interactive-team-topology-member-ensure-ready-button.vue';
import {
  isAbnormalPhase,
  leaderWorker,
  memberSessionCount,
  ROLE_LABELS,
  shouldShowEnsureReady,
  teamAgentCounts,
  teamHealthLabel,
  teamMembers,
} from './team-agents-logic';

const props = withDefaults(defineProps<InteractiveTeamTopologyProps>(), {
  highlightWorkerName: null,
  onBack: undefined,
  onOpenMillforge: undefined,
  searchQuery: '',
  userLevel: undefined,
});

const emit = defineEmits<{
  openTeamSettings: [team: TeamResponse];
  openWorker: [worker: WorkerResponse];
}>();

const allMembers = computed(() => teamMembers(props.team, props.workers));
const counts = computed(() => teamAgentCounts(allMembers.value));
const leader = computed(() => leaderWorker(props.team, props.workers));
const query = computed(() => props.searchQuery.trim().toLowerCase());
const teamHit = computed(
  () =>
    !query.value ||
    (props.team.name || '').toLowerCase().includes(query.value) ||
    (props.team.teamName || '').toLowerCase().includes(query.value) ||
    (props.team.description || '').toLowerCase().includes(query.value),
);

const members = computed(() =>
  !query.value || teamHit.value
    ? allMembers.value
    : allMembers.value.filter(({ worker }) =>
        worker.name.toLowerCase().includes(query.value),
      ),
);

const rows = computed(() =>
  members.value.map(({ worker, role }) => ({
    worker,
    role,
    abnormal: isAbnormalPhase(worker.phase),
    sessions: memberSessionCount(worker),
    highlighted: props.highlightWorkerName === worker.name,
    showEnsureReady:
      (props.userLevel ?? 0) >= 3 && shouldShowEnsureReady(worker.phase),
  })),
);

function handleRowKeydown(event: KeyboardEvent, worker: WorkerResponse) {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  emit('openWorker', worker);
}
</script>

<template>
  <Card class="glass-card flex min-h-0 flex-col overflow-hidden">
    <CardContent class="flex min-h-0 flex-1 flex-col gap-3 p-0">
      <header
        data-testid="team-topology-header"
        class="flex flex-wrap items-start gap-2 border-b px-3 py-2.5"
      >
        <Button
          v-if="props.onBack"
          variant="ghost"
          size="sm"
          class="min-h-11 shrink-0 gap-1 px-2 text-xs md:hidden"
          @click="props.onBack?.()"
        >
          <ArrowLeft class="size-3.5" aria-hidden="true" />
          团队列表
        </Button>
        <div class="min-w-0 flex-1">
          <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <Users
              class="size-4 shrink-0 text-status-done"
              aria-hidden="true"
            />
            <h2 class="truncate text-sm font-semibold">
              {{ props.team.name }}
            </h2>
            <PhaseBadge
              kind="team"
              :phase="props.team.phase"
              class="shrink-0"
            />
            <Badge variant="outline" class="shrink-0 text-xs">
              {{ teamHealthLabel(counts) }}
            </Badge>
            <Badge
              v-if="props.team.admin?.name"
              variant="outline"
              class="shrink-0 text-xs"
            >
              Manager · {{ props.team.admin.name }}
            </Badge>
          </div>
          <p
            class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground"
          >
            <span class="inline-flex items-center gap-1">
              <StatusDot :phase="leader?.phase ?? props.team.phase" />
              Leader {{ leader?.name ?? props.team.leaderName ?? '未指定' }}
            </span>
            <span aria-hidden="true">·</span>
            <span>{{ counts.total }} 名成员</span>
            <span aria-hidden="true">·</span>
            <span>就绪 {{ counts.ready }}/{{ counts.total }}</span>
            <span v-if="counts.sleeping > 0" class="text-status-waiting">
              休眠 {{ counts.sleeping }}
            </span>
            <span
              v-if="counts.abnormal > 0"
              class="inline-flex items-center gap-1 text-destructive"
            >
              <AlertTriangle class="size-3" aria-hidden="true" />
              异常 {{ counts.abnormal }}
            </span>
            <span
              v-if="
                props.team.teamName && props.team.teamName !== props.team.name
              "
              class="truncate"
            >
              {{ props.team.teamName }}
            </span>
          </p>
        </div>
        <Button
          variant="outline"
          size="icon"
          class="min-h-11 min-w-11 shrink-0"
          aria-label="团队设置"
          title="团队设置"
          @click="emit('openTeamSettings', props.team)"
        >
          <Settings class="size-4" aria-hidden="true" />
        </Button>
      </header>

      <div v-if="props.onOpenMillforge" class="px-3">
        <MillforgeEntryCard
          :disabled="(props.userLevel ?? 0) < 3"
          disabled-reason="千锻注入需管理员（L1）权限"
          @click="props.onOpenMillforge?.(props.team)"
        />
      </div>

      <div
        class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-2 custom-scrollbar"
      >
        <p
          v-if="query && !teamHit"
          class="px-1 pb-1 text-xs text-muted-foreground"
          role="status"
        >
          匹配 {{ members.length }} / {{ allMembers.length }} 名成员
        </p>
        <p
          v-if="members.length === 0"
          class="px-2 py-8 text-center text-xs text-muted-foreground"
        >
          {{ allMembers.length === 0 ? '暂无成员' : '没有匹配的成员' }}
        </p>
        <ul v-else class="space-y-0.5" :aria-label="`${props.team.name} 成员`">
          <li v-for="row in rows" :key="row.worker.name" class="min-w-0">
            <div
              role="button"
              tabindex="0"
              :data-worker-name="row.worker.name"
              :data-role="row.role"
              :data-highlighted="row.highlighted || undefined"
              :class="`flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                row.highlighted
                  ? 'border-primary/50 bg-primary/5'
                  : 'border-transparent hover:bg-muted/50'
              }`"
              @click="emit('openWorker', row.worker)"
              @keydown="
                (event: KeyboardEvent) => handleRowKeydown(event, row.worker)
              "
            >
              <Avatar class="size-7 shrink-0">
                <AvatarFallback class="text-xs">
                  {{ row.worker.name.slice(0, 1).toUpperCase() }}
                </AvatarFallback>
              </Avatar>
              <span
                class="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5"
              >
                <span
                  :class="`truncate text-xs ${row.role === 'leader' ? 'font-semibold' : 'font-medium'}`"
                >
                  {{ row.worker.name }}
                </span>
                <Badge
                  variant="outline"
                  :class="`shrink-0 text-xs ${roleBadgeClass(row.role)}`"
                >
                  {{ ROLE_LABELS[row.role] }}
                </Badge>
                <span
                  v-if="row.worker.team"
                  class="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground"
                >
                  <Bot class="size-3 shrink-0" aria-hidden="true" />
                  <span class="truncate">{{ row.worker.team }}</span>
                </span>
              </span>
              <span
                class="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"
              >
                <span
                  v-if="
                    row.worker.runningTaskCount != null &&
                    row.worker.runningTaskCount > 0
                  "
                  class="tabular-nums"
                >
                  在跑 {{ row.worker.runningTaskCount }}
                </span>
                <span v-if="row.sessions !== undefined" class="tabular-nums">
                  {{ row.sessions }} 会话
                </span>
                <span
                  v-if="row.abnormal"
                  class="inline-flex items-center gap-0.5 text-destructive"
                >
                  <AlertTriangle class="size-3" aria-hidden="true" />
                  异常
                </span>
                <StatusDot :phase="row.worker.phase" />
                <PhaseBadge kind="worker" :phase="row.worker.phase" />
              </span>
              <MemberEnsureReadyButton
                v-if="row.showEnsureReady"
                :worker-name="row.worker.name"
              />
            </div>
          </li>
        </ul>
      </div>
    </CardContent>
  </Card>
</template>
