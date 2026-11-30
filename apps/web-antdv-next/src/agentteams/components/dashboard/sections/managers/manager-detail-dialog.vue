<script setup lang="ts">
import type {
  ManagerResponse,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';
import type { TaskEntry } from '@/lib/task-store';

import { computed } from 'vue';

import RuntimeBadge from '@/components/dashboard/phase-badge-runtime.vue';
import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { RUNTIME_LABELS, WORKER_PHASE_BADGE_CLASSES } from '@/lib/phase-colors';
import { actorAsLeader, actorFromManager } from '@/lib/task-actors';
import { selectTaskList, useTaskStore } from '@/lib/task-store';
import { CircleCheck, CircleX, Crown, ListTodo, Loader2 } from '@lucide/vue';

import DetailRow from './manager-detail-dialog-detail-row.vue';
import TaskRow from './manager-detail-dialog-task-row.vue';
import {
  getManagedTeams,
  getManagedWorkers,
  getManagerSkills,
} from './manager-selectors';

const props = defineProps<{
  manager: ManagerResponse | null;
  teams: TeamResponse[];
  workers: WorkerResponse[];
}>();

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();

const DETAIL_FIELDS: Array<[string, (_m: ManagerResponse) => string]> = [
  ['名称', (m) => m.name],
  ['状态', (m) => m.state],
  ['模型', (m) => m.model || '-'],
  ['运行时', (m) => RUNTIME_LABELS[m.runtime] || m.runtime || '-'],
  ['镜像', (m) => m.image || '-'],
  ['版本', (m) => m.version || '-'],
  ['欢迎消息', (m) => (m.welcomeSent ? '已发送' : '未发送')],
  ['消息', (m) => m.message || '-'],
];

const skills = computed(() =>
  props.manager ? getManagerSkills(props.manager) : [],
);
const managedTeams = computed(() =>
  props.manager ? getManagedTeams(props.teams, props.manager.name) : [],
);
const managedWorkers = computed(() =>
  props.manager
    ? getManagedWorkers(props.workers, props.teams, props.manager.name)
    : [],
);

// Live in-flight tasks for this Manager, sliced into two perspectives:
//  - globalTasks: workflow messages where the Manager is the sender (its
//    own dispatched tasks, regardless of which room they ended up in)
//  - leaderTasks: workflow messages that originated in any Team room the
//    Manager leads (covers Worker-reported sub-flows inside the team)
const taskMap = useTaskStore((s) => s.tasks);
const tasks = computed(() => selectTaskList(taskMap.value));
const sliced = computed<{ globalTasks: TaskEntry[]; leaderTasks: TaskEntry[] }>(
  () => {
    const manager = props.manager;
    if (!manager) return { globalTasks: [], leaderTasks: [] };
    const globalActor = actorFromManager(manager);
    const leader = actorAsLeader(manager, props.teams);
    return {
      globalTasks: tasks.value
        .filter(
          (t) =>
            t.senderMatrixUserId === globalActor.matrixUserId ||
            globalActor.roomIds.has(t.roomId),
        )
        .slice(0, 8),
      leaderTasks: tasks.value
        .filter(
          (t) =>
            leader.roomIds.has(t.roomId) &&
            !(
              globalActor.roomIds.has(t.roomId) &&
              t.senderMatrixUserId === globalActor.matrixUserId
            ),
        )
        .slice(0, 8),
    };
  },
);
const globalTasks = computed(() => sliced.value.globalTasks);
const leaderTasks = computed(() => sliced.value.leaderTasks);

function countByStatus(arr: TaskEntry[]) {
  return {
    running: arr.filter(
      (t) => t.status === 'in_progress' || t.status === 'running',
    ).length,
    completed: arr.filter(
      (t) =>
        t.status === 'completed' ||
        t.status === 'success' ||
        t.status === 'done',
    ).length,
    failed: arr.filter(
      (t) =>
        t.status === 'failed' ||
        t.status === 'error' ||
        t.status === 'cancelled',
    ).length,
  };
}
const globalCounts = computed(() => countByStatus(globalTasks.value));
const leaderCounts = computed(() => countByStatus(leaderTasks.value));
</script>

<template>
  <Dialog
    :open="!!props.manager"
    @update:open="(next: boolean) => emit('update:open', next)"
  >
    <DialogContent
      class="sm:max-w-lg max-w-[95vw] max-h-[85vh] overflow-y-auto"
    >
      <DialogHeader>
        <DialogTitle>Manager 详情 - {{ props.manager?.name }}</DialogTitle>
      </DialogHeader>
      <div v-if="props.manager" class="space-y-3 py-4 text-sm">
        <div class="flex items-center gap-2 mb-3">
          <StatusDot :phase="props.manager.phase" />
          <PhaseBadge kind="manager" :phase="props.manager.phase" />
          <RuntimeBadge :runtime="props.manager.runtime || ''" />
        </div>
        <DetailRow
          v-for="[label, read] in DETAIL_FIELDS"
          :key="label"
          :label="label"
          :value="read(props.manager)"
        />
        <DetailRow
          label="Matrix 用户"
          :value="props.manager.matrixUserID || '-'"
          :copy="props.manager.matrixUserID || undefined"
        />
        <DetailRow
          label="房间 ID"
          :value="props.manager.roomID || '-'"
          :copy="props.manager.roomID || undefined"
        />
        <div class="pt-2">
          <p class="text-muted-foreground mb-2">技能</p>
          <div class="flex flex-wrap gap-1">
            <Badge
              v-for="skill in skills"
              :key="skill"
              variant="outline"
              class="text-xs"
            >
              {{ skill }}
            </Badge>
          </div>
        </div>
        <div class="pt-2">
          <p class="text-muted-foreground mb-2">协调的团队</p>
          <div class="flex flex-wrap gap-1">
            <template v-if="managedTeams.length > 0">
              <Badge
                v-for="t in managedTeams"
                :key="t.name"
                variant="secondary"
                class="text-xs gap-1"
              >
                {{ t.name }}
                <Badge variant="outline" class="text-xs px-1 py-0">
                  {{ t.readyWorkers }}/{{ t.totalWorkers }}
                </Badge>
              </Badge>
            </template>
            <span v-else class="text-xs text-muted-foreground">-</span>
          </div>
        </div>
        <div class="pt-2">
          <p class="text-muted-foreground mb-2">协调的 Workers</p>
          <div class="flex flex-wrap gap-1">
            <template v-if="managedWorkers.length > 0">
              <Badge
                v-for="w in managedWorkers"
                :key="w.name"
                variant="secondary"
                :class="`text-xs ${WORKER_PHASE_BADGE_CLASSES[w.phase] || ''}`"
              >
                {{ w.name }}
              </Badge>
            </template>
            <span v-else class="text-xs text-muted-foreground">-</span>
          </div>
        </div>
        <div class="pt-2">
          <div class="flex items-center justify-between mb-2">
            <p class="text-muted-foreground flex items-center gap-1.5">
              <Crown class="h-3.5 w-3.5" />
              Manager 全局任务
            </p>
            <div class="flex items-center gap-2 text-xs">
              <span
                v-if="globalCounts.running > 0"
                class="flex items-center gap-0.5 text-violet-600 dark:text-violet-400"
              >
                <Loader2 class="h-3 w-3" />
                {{ globalCounts.running }}
              </span>
              <span
                v-if="globalCounts.completed > 0"
                class="flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400"
              >
                <CircleCheck class="h-3 w-3" />
                {{ globalCounts.completed }}
              </span>
              <span
                v-if="globalCounts.failed > 0"
                class="flex items-center gap-0.5 text-red-600 dark:text-red-400"
              >
                <CircleX class="h-3 w-3" />
                {{ globalCounts.failed }}
              </span>
            </div>
          </div>
          <p
            v-if="globalTasks.length === 0"
            class="text-xs text-muted-foreground"
          >
            该 Manager 暂无 sender 任务
          </p>
          <div v-else class="space-y-1.5">
            <TaskRow
              v-for="task in globalTasks"
              :key="task.runId"
              :task="task"
              perspective="global"
            />
          </div>
        </div>
        <div class="pt-2">
          <div class="flex items-center justify-between mb-2">
            <p class="text-muted-foreground flex items-center gap-1.5">
              <ListTodo class="h-3.5 w-3.5" />
              Leader 团队任务
              <span class="text-xs text-muted-foreground/70">
                ({{ managedTeams.length }} 个团队)
              </span>
            </p>
            <div class="flex items-center gap-2 text-xs">
              <span
                v-if="leaderCounts.running > 0"
                class="flex items-center gap-0.5 text-violet-600 dark:text-violet-400"
              >
                <Loader2 class="h-3 w-3" />
                {{ leaderCounts.running }}
              </span>
              <span
                v-if="leaderCounts.completed > 0"
                class="flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400"
              >
                <CircleCheck class="h-3 w-3" />
                {{ leaderCounts.completed }}
              </span>
              <span
                v-if="leaderCounts.failed > 0"
                class="flex items-center gap-0.5 text-red-600 dark:text-red-400"
              >
                <CircleX class="h-3 w-3" />
                {{ leaderCounts.failed }}
              </span>
            </div>
          </div>
          <p
            v-if="leaderTasks.length === 0"
            class="text-xs text-muted-foreground"
          >
            {{
              managedTeams.length > 0
                ? '这些团队房间内暂无 workflow 任务'
                : '该 Manager 当前不是任何 Team 的 leader'
            }}
          </p>
          <div v-else class="space-y-1.5">
            <TaskRow
              v-for="task in leaderTasks"
              :key="task.runId"
              :task="task"
              perspective="leader"
            />
          </div>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>
