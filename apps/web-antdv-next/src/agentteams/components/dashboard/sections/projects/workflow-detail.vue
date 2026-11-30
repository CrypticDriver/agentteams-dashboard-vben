<script setup lang="ts">
// ----- Workflow detail panel -----
//
// Used by the task board's project view to embed the governance panel
// (pause / resume / replan / cancel / artifacts / timeline) for a selected
// project.
import type { WorkflowNodeStatus } from '@/lib/agentteams-projects-api';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/core/toast';
import { useNowTick } from '@/hooks/use-now-tick';
import {
  usePauseProject,
  useProjectWorkflow,
  useReplanProject,
  useResumeProject,
} from '@/hooks/use-projects';
import { ApiError } from '@/lib/api-error';
import {
  CircleAlert,
  GitBranch,
  Loader2,
  Map as MapIcon,
  Pause,
  Play,
  RefreshCw,
} from '@lucide/vue';

import ProjectAttentionPanel from '../project-attention-panel.vue';
import ProjectEventsPanel from '../project-events-panel.vue';
import ProjectSignalEventsPanel from '../project-signal-events-panel.vue';
import ProjectSpawnsPanel from '../project-spawns-panel.vue';
import ProjectTimelinePanel from '../project-timeline-panel.vue';
import MetaEditorEntry from './meta-editor-entry.vue';
import ProjectStatusBadge from './status-views.vue';
import TaskDetailRow from './task-detail.vue';
import {
  NODE_STATUS_COLOR,
  NODE_STATUS_LABEL,
  normalizeNodeStatus,
  toastMutationError,
} from './workflow-config';

const props = defineProps<{
  projectId: string;
  teamId?: string;
}>();

// 模板里属性值含双引号时，eslint（双引号）与 oxfmt（单引号）互相改写，
// 所以放到脚本里。
const REPLAN_PLACEHOLDER = '[{"taskId":"t1","title":"任务一","dependsOn":[]}]';

const {
  data: wf,
  isLoading,
  isError,
  error,
  refetch,
  isRefetching,
} = useProjectWorkflow(
  () => props.projectId,
  () => props.teamId,
);
const pauseMutation = usePauseProject();
const resumeMutation = useResumeProject();
const replanMutation = useReplanProject();
const pausePending = pauseMutation.isPending;
const resumePending = resumeMutation.isPending;
const replanPending = replanMutation.isPending;

// Pause dialog (reason) + replan dialog (JSON tasks) local state.
const pauseOpen = ref(false);
const pauseReason = ref('');
const replanOpen = ref(false);
const replanText = ref('');

const mutationTeamId = computed(() => props.teamId ?? wf.value?.team_id);
// Shared ticking clock for the attention panel's overdue highlight; the
// server-resolved expires_at is authoritative, this only re-renders it.
const now = useNowTick(30_000);

function handlePause() {
  pauseMutation.mutate(
    {
      projectId: props.projectId,
      teamId: mutationTeamId.value,
      reason: pauseReason.value.trim() || undefined,
    },
    {
      onSuccess: () => {
        pauseOpen.value = false;
        pauseReason.value = '';
        toast.success('项目已暂停', { description: '团队已收到暂停通知' });
      },
      onError: (err) => toastMutationError('暂停', err),
    },
  );
}

function handleResume() {
  resumeMutation.mutate(
    { projectId: props.projectId, teamId: mutationTeamId.value },
    {
      onSuccess: () =>
        toast.success('项目已恢复', { description: '任务继续执行' }),
      onError: (err) => toastMutationError('恢复', err),
    },
  );
}

function handleReplan() {
  let tasks: unknown[];
  try {
    const parsed: unknown = JSON.parse(replanText.value.trim());
    if (!Array.isArray(parsed)) {
      throw new TypeError('必须是 tasks 数组（JSON）');
    }
    tasks = parsed;
  } catch (parseError) {
    toast.error('JSON 解析失败', {
      description:
        parseError instanceof Error ? parseError.message : String(parseError),
    });
    return;
  }
  replanMutation.mutate(
    { projectId: props.projectId, teamId: mutationTeamId.value, tasks },
    {
      onSuccess: () => {
        replanOpen.value = false;
        replanText.value = '';
        toast.success('项目已重规划', { description: '新 DAG 已生效' });
      },
      onError: (err) => toastMutationError('重规划', err),
    },
  );
}

function openReplanDialog() {
  // Seed the editor with the current graph so adjustments are easy.
  // tasks_detail has no depends_on field — rebuild dependencies from the
  // workflow edges (edge source -> target means target depends on source)
  // so submitting the seed verbatim preserves the original DAG.
  const dependsOf = new Map<string, string[]>();
  for (const edge of wf.value?.edges ?? []) {
    const list = dependsOf.get(edge.target) ?? [];
    list.push(edge.source);
    dependsOf.set(edge.target, list);
  }
  const current = (wf.value?.tasks_detail ?? []).map((t) => ({
    taskId: t.task_id,
    title: t.summary ?? t.task_id,
    ...(t.assigned_to ? { assignedTo: t.assigned_to } : {}),
    // status deliberately omitted: the controller preserves the previous
    // status when a task id already exists (and defaults to planned) —
    // an explicit status here would override in-flight/completed states
    // and pollute the new plan.
    ...((dependsOf.get(t.task_id)?.length ?? 0) > 0
      ? { dependsOn: dependsOf.get(t.task_id) }
      : {}),
  }));
  replanText.value = JSON.stringify(current, null, 2);
  replanOpen.value = true;
}

const resumeInterrupt = computed(() =>
  wf.value?.interrupts.find(
    (it) => it.action_request?.action === 'resume' && it.config?.allow_accept,
  ),
);

const canPause = computed(
  () =>
    !!wf.value &&
    (wf.value.status === 'active' || wf.value.status === 'planning'),
);
const canReplan = computed(
  () =>
    !!wf.value &&
    wf.value.status === 'active' &&
    (wf.value.plan_type ?? 'dag') === 'dag',
);

// 409 = 同一 project_id 在多个团队存在（(team, project_id) 复合身份），
// 单独提示而非笼统的"不可用"。
const ambiguous = computed(
  () => error.value instanceof ApiError && error.value.status === 409,
);

const statuses = computed(() =>
  Object.entries(wf.value?.values?.task_count ?? {}),
);

function pauseSourceLabel(source: string): string {
  if (source === 'user') return '人工';
  if (source === 'project') return '项目';
  return source;
}

function nodeName(taskId: string): string {
  return wf.value?.nodes.find((n) => n.id === taskId)?.name ?? taskId;
}
</script>

<template>
  <div
    v-if="isLoading"
    class="flex items-center justify-center py-10 text-muted-foreground text-sm gap-2"
  >
    <Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" /> 加载工作流…
  </div>

  <div
    v-else-if="isError || !wf"
    class="text-center py-10 text-muted-foreground text-sm space-y-1"
  >
    <template v-if="ambiguous">
      <p>该项目 id 在多个团队下存在（Controller 返回 409）。</p>
      <p class="text-xs">
        请从左侧选择带正确团队标签的条目重试；若列表只显示一条，请在 Controller
        侧核对 project meta 的 team 归属。
      </p>
    </template>
    <p v-else>无法加载项目工作流（项目不存在或 API 不可用）</p>
  </div>

  <div v-else class="space-y-4">
    <div class="flex items-center justify-between">
      <h3 class="text-sm font-semibold flex items-center gap-1.5">
        <GitBranch class="h-4 w-4" aria-hidden="true" />
        {{ wf.title }}
        <ProjectStatusBadge :status="wf.status" />
        <!-- 项目 meta 编辑（ETag/If-Match；405 → 入口静默隐藏） -->
        <MetaEditorEntry
          kind="project"
          :id="wf.project_id"
          :title="wf.title"
          :team-id="mutationTeamId"
          @saved="refetch()"
        />
      </h3>
      <div class="flex items-center gap-1">
        <Button
          v-if="canPause"
          variant="outline"
          size="sm"
          :disabled="pausePending"
          class="text-xs"
          @click="pauseOpen = true"
        >
          <Pause class="h-3.5 w-3.5 mr-1" aria-hidden="true" />
          暂停
        </Button>
        <Button
          v-if="canReplan"
          variant="outline"
          size="sm"
          :disabled="replanPending"
          class="text-xs"
          @click="openReplanDialog"
        >
          <MapIcon class="h-3.5 w-3.5 mr-1" aria-hidden="true" />
          重规划
        </Button>
        <Button
          variant="ghost"
          size="sm"
          :disabled="isRefetching"
          @click="refetch()"
        >
          <RefreshCw
            :class="`h-3.5 w-3.5 ${isRefetching ? 'animate-spin' : ''}`"
            aria-hidden="true"
          />
        </Button>
      </div>
    </div>

    <!-- Pause dialog: optional reason (POST .../pause) -->
    <Dialog
      :open="pauseOpen"
      @update:open="(value: boolean) => (pauseOpen = value)"
    >
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>暂停项目</DialogTitle>
          <DialogDescription>
            暂停后任务停止派发，团队会收到暂停通知。可在中断卡处随时恢复。
          </DialogDescription>
        </DialogHeader>
        <Textarea
          v-model:value="pauseReason"
          placeholder="暂停原因（可选，将通知团队）"
          :rows="3"
          class="text-sm"
        />
        <DialogFooter>
          <Button variant="ghost" size="sm" @click="pauseOpen = false">
            取消
          </Button>
          <Button size="sm" :disabled="pausePending" @click="handlePause">
            <Loader2
              v-if="pausePending"
              class="h-3.5 w-3.5 mr-1 animate-spin"
              aria-hidden="true"
            />
            确认暂停
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Replan dialog: JSON tasks payload (POST .../replan) -->
    <Dialog
      :open="replanOpen"
      @update:open="(value: boolean) => (replanOpen = value)"
    >
      <DialogContent class="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>重规划 DAG</DialogTitle>
          <DialogDescription>
            粘贴新任务图（tasks
            数组：taskId/title/assignedTo/dependsOn/status）。 Controller
            校验重复任务、未知依赖与环。有任务执行中时会被 409 拒绝。
          </DialogDescription>
        </DialogHeader>
        <Textarea
          v-model:value="replanText"
          :placeholder="REPLAN_PLACEHOLDER"
          :rows="10"
          class="font-mono text-xs"
        />
        <DialogFooter>
          <Button variant="ghost" size="sm" @click="replanOpen = false">
            取消
          </Button>
          <Button size="sm" :disabled="replanPending" @click="handleReplan">
            <Loader2
              v-if="replanPending"
              class="h-3.5 w-3.5 mr-1 animate-spin"
              aria-hidden="true"
            />
            提交重规划
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <p v-if="wf.team_id" class="text-xs text-muted-foreground">
      {{ wf.team_id ? `团队 ${wf.team_id} · ` : ''
      }}{{ wf.mode ?? 'project' }} · {{ wf.plan_type ?? 'dag'
      }}{{ wf.source ? ` · 来源 ${wf.source}` : '' }}
    </p>

    <!-- Interrupts (paused project surfaces action_request resume) -->
    <div v-if="wf.interrupts.length > 0" class="space-y-2">
      <p class="text-xs font-semibold text-muted-foreground">中断</p>
      <p
        v-if="wf.pause_reason"
        class="text-xs text-orange-700 dark:text-orange-400"
      >
        暂停原因：{{ wf.pause_reason }}
      </p>
      <div
        v-for="it in wf.interrupts"
        :key="it.id"
        class="rounded-lg border border-orange-500/30 bg-orange-500/5 p-2.5 text-xs"
      >
        <p
          class="font-medium text-orange-700 dark:text-orange-400 flex items-center gap-1.5"
        >
          <CircleAlert class="h-3.5 w-3.5" aria-hidden="true" />
          {{ it.value }}
          <span v-if="it.description" class="font-normal opacity-75">
            — {{ it.description }}
          </span>
        </p>
        <p
          v-if="it.action_request"
          class="text-xs text-muted-foreground mt-1 font-mono"
        >
          action: {{ it.action_request.action
          }}{{ it.config?.allow_accept ? ' · 可接受(恢复)' : '' }}
        </p>
        <Button
          v-if="it === resumeInterrupt"
          size="sm"
          class="mt-1.5 text-xs"
          :disabled="resumePending"
          @click="handleResume"
        >
          <Loader2
            v-if="resumePending"
            class="h-3.5 w-3.5 mr-1 animate-spin"
            aria-hidden="true"
          />
          <Play v-else class="h-3.5 w-3.5 mr-1" aria-hidden="true" />
          恢复执行
        </Button>
      </div>
    </div>

    <!-- Loop progress -->
    <div v-if="wf.loop" class="rounded-lg border p-2.5 text-xs space-y-1">
      <p class="font-semibold text-muted-foreground">
        Loop 进度
        <span v-if="wf.loop.status" class="ml-2 font-normal opacity-75">{{
          wf.loop.status
        }}</span>
      </p>
      <!-- Additive pause gate (#1402/#1431): dispatch stays paused while
           any source remains. Resuming one source leaves the others. -->
      <p
        v-if="wf.loop.pause_sources && wf.loop.pause_sources.length > 0"
        class="text-amber-700 dark:text-amber-400"
      >
        暂停来源：{{ wf.loop.pause_sources.map(pauseSourceLabel).join('、') }}
      </p>
      <div
        v-if="
          typeof wf.loop.current_iteration === 'number' &&
          typeof wf.loop.max_iterations === 'number'
        "
        class="flex items-center gap-2"
      >
        <div class="h-1.5 flex-1 rounded-full bg-muted overflow-hidden">
          <div
            class="h-full bg-violet-500/70"
            :style="{
              width: `${Math.min(100, (wf.loop.current_iteration / Math.max(1, wf.loop.max_iterations)) * 100)}%`,
            }"
          ></div>
        </div>
        <span class="text-xs text-muted-foreground">
          {{ wf.loop.current_iteration }}/{{ wf.loop.max_iterations }}
        </span>
      </div>
      <p v-if="wf.loop.goal" class="text-muted-foreground pt-1">
        {{ wf.loop.goal }}
      </p>
      <div
        v-if="wf.loop.tasks && wf.loop.tasks.length > 0"
        class="pt-2 space-y-1"
      >
        <div
          v-for="t in wf.loop.tasks"
          :key="t.task_id"
          class="flex items-center gap-2 text-xs"
        >
          <span class="font-mono text-xs text-muted-foreground">
            {{ t.task_id }}
          </span>
          <span class="truncate">{{ t.title }}</span>
          <span v-if="t.assigned_to" class="text-xs text-muted-foreground">
            {{ t.assigned_to }}
          </span>
          <Badge
            v-if="t.status"
            :class="`text-xs border ${NODE_STATUS_COLOR[normalizeNodeStatus(t.status)]}`"
          >
            {{ NODE_STATUS_LABEL[normalizeNodeStatus(t.status)] }}
          </Badge>
        </div>
      </div>
    </div>

    <!-- Next runnable tasks (next: 依赖全完成、当前可执行) -->
    <div v-if="wf.next.length > 0">
      <p class="text-xs font-semibold text-muted-foreground mb-1.5">
        下一步（{{ wf.next.length }}）
      </p>
      <div class="flex flex-wrap gap-1.5">
        <Badge
          v-for="taskId in wf.next"
          :key="taskId"
          class="text-xs border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
        >
          {{ nodeName(taskId) }}
        </Badge>
      </div>
    </div>

    <!-- Task count distribution -->
    <div v-if="statuses.length > 0">
      <p class="text-xs font-semibold text-muted-foreground mb-1.5">任务分布</p>
      <div class="flex flex-wrap gap-1.5">
        <Badge
          v-for="[status, count] in statuses"
          :key="status"
          :class="`text-xs border ${NODE_STATUS_COLOR[status as WorkflowNodeStatus] ?? ''}`"
        >
          {{ NODE_STATUS_LABEL[status as WorkflowNodeStatus] ?? status }}:
          {{ count }}
        </Badge>
      </div>
    </div>

    <!-- Task details (includeTasks → tasks_detail + artifact download) -->
    <div v-if="wf.tasks_detail && wf.tasks_detail.length > 0">
      <p class="text-xs font-semibold text-muted-foreground mb-1.5">
        任务详情（{{ wf.tasks_detail.length }}）
      </p>
      <div class="space-y-1.5">
        <TaskDetailRow
          v-for="t in wf.tasks_detail"
          :key="t.task_id"
          :task="t"
          :project-id="wf.project_id"
          :team-id="mutationTeamId"
          :room-id="wf.source_room_id"
          @meta-saved="refetch()"
        />
      </div>
    </div>

    <!-- Attention aggregate (controller /attention, upstream #1434) -->
    <ProjectAttentionPanel
      :project-id="wf.project_id"
      :team-id="mutationTeamId"
      :now="now"
    />

    <!-- Spawn subagent tree + lazy message stream (controller /spawns) -->
    <ProjectSpawnsPanel :project-id="wf.project_id" :team-id="mutationTeamId" />

    <!-- Intervention timeline (controller history endpoint) -->
    <ProjectTimelinePanel
      :project-id="wf.project_id"
      :team-id="mutationTeamId"
    />

    <!-- Task-transition event stream (controller /events, upstream #1233) -->
    <ProjectEventsPanel :project-id="wf.project_id" :team-id="mutationTeamId" />

    <!-- Protocol signal feed (controller /signal-events, upstream #1433) -->
    <ProjectSignalEventsPanel
      :project-id="wf.project_id"
      :team-id="mutationTeamId"
    />

    <!-- Nodes -->
    <div>
      <p class="text-xs font-semibold text-muted-foreground mb-1.5">
        节点（{{ wf.nodes.length }}）
      </p>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-1.5">
        <div
          v-for="n in wf.nodes"
          :key="n.id"
          class="rounded-lg border bg-background/40 p-2 text-xs flex items-center justify-between gap-2"
        >
          <div class="min-w-0">
            <p class="truncate font-medium">{{ n.name }}</p>
            <p class="text-xs text-muted-foreground font-mono truncate">
              {{ n.id }}
            </p>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span v-if="n.assignee" class="text-xs text-muted-foreground">
              {{ n.assignee }}
            </span>
            <Badge
              :class="`text-xs border ${NODE_STATUS_COLOR[n.status] ?? ''}`"
            >
              {{ NODE_STATUS_LABEL[n.status] ?? n.status }}
            </Badge>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
