<script setup lang="ts">
import type { WorkflowItem } from '@/lib/a2ui/workflow';
import type { TaskEntry } from '@/lib/task-store';

import { computed, h } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getProjectWorkflow } from '@/lib/agentteams-projects-api';
import {
  isProjectMiss,
  workflowLiveFromProject,
} from '@/lib/chat-workflow-live';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import { CircleCheck, CircleX, ExternalLink, Loader2 } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';

/**
 * 房间任务卡：TaskEntry 来自本房间的 Matrix 工作流消息（底座实时事件），
 * 状态/节点用项目 workflow 正源 overlay（与接力卡同 queryKey，避免重复拉取）。
 * runId 不是项目时停探并保留消息快照 —— 不伪造项目状态。
 */
const props = defineProps<{ task: TaskEntry }>();

const COMPLETE_STATUSES = new Set(['completed', 'done', 'success']);
const ERROR_STATUSES = new Set(['canceled', 'cancelled', 'error', 'failed']);

function isRunning(value?: string): boolean {
  return value === 'in_progress' || value === 'running';
}

function statusLabel(value?: string): string {
  if (!value) return '等待中';
  if (COMPLETE_STATUSES.has(value)) return '已完成';
  if (ERROR_STATUSES.has(value)) return '失败';
  if (isRunning(value)) return '进行中';
  return value;
}

function pillClass(value?: string): string {
  if (COMPLETE_STATUSES.has(value ?? '')) {
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400';
  }
  if (ERROR_STATUSES.has(value ?? '')) {
    return 'bg-red-500/15 text-red-700 dark:text-red-400';
  }
  return 'bg-violet-500/15 text-violet-700 dark:text-violet-400';
}

function stepLabel(step: WorkflowItem, index: number): string {
  return step.title || step.name || step.id || `步骤 ${index + 1}`;
}

const { data, isError, error } = useQuery({
  queryKey: computed(() => ['chat-workflow-live', String(props.task.runId)]),
  queryFn: () => getProjectWorkflow(props.task.runId, { includeTasks: true }),
  refetchInterval: (query) =>
    isProjectMiss(query.state.error) ? false : 15_000,
  retry: false,
  staleTime: 5000,
});

const live = computed(() =>
  data.value ? workflowLiveFromProject(data.value) : null,
);
const steps = computed(() =>
  live.value && live.value.steps.length > 0
    ? live.value.steps
    : props.task.steps,
);
const status = computed(() => live.value?.status ?? props.task.status);
const title = computed(() => live.value?.title || props.task.title);
const completed = computed(
  () =>
    steps.value.filter((step) => COMPLETE_STATUSES.has(step.status ?? ''))
      .length,
);
const snapshotOnly = computed(
  () => isError.value && !isProjectMiss(error.value),
);
const progressLabel = computed(() =>
  steps.value.length > 0
    ? `${completed.value}/${steps.value.length} 完成`
    : statusLabel(status.value),
);

/**
 * 进度文字后面紧贴的 live / 快照 标记。原版三者之间没有空白；写在模板里时
 * oxfmt 为保住"紧贴"会把 `>` 折到下一行，又被 eslint 的换行规则打回，所以用渲染函数。
 */
const StateTags = () => [
  data.value
    ? h(
        'span',
        { class: 'ml-1 text-emerald-600 dark:text-emerald-400' },
        'live',
      )
    : null,
  snapshotOnly.value
    ? h('span', { class: 'ml-1 text-amber-600 dark:text-amber-400' }, '快照')
    : null,
];

function openProjectDetail() {
  useHitlInboxStore.getState().setPendingProjectKey({
    id: data.value?.project_id || props.task.runId,
    ...(data.value?.team_id ? { team: data.value.team_id } : {}),
  });
  useSectionStore.getState().setActiveSection('tasks');
}
</script>

<template>
  <div
    class="space-y-2 rounded-lg border border-border/60 bg-background/40 p-2.5"
  >
    <div class="flex items-start gap-2">
      <div class="min-w-0 flex-1">
        <p class="truncate text-xs font-semibold" :title="title">{{ title }}</p>
        <p
          class="truncate font-mono text-xs text-muted-foreground"
          :title="props.task.runId"
        >
          {{ props.task.runId }}
        </p>
      </div>
      <Badge :class="`${pillClass(status)} shrink-0 text-xs`">
        {{ statusLabel(status) }}
      </Badge>
    </div>

    <ul v-if="steps.length > 0" class="space-y-1" aria-label="任务节点">
      <li
        v-for="(step, index) in steps"
        :key="step.id || `${props.task.runId}-${index}`"
        class="flex items-center gap-1.5 text-xs"
      >
        <CircleCheck
          v-if="COMPLETE_STATUSES.has(step.status ?? '')"
          class="h-3 w-3 shrink-0 text-emerald-500"
          aria-hidden="true"
        />
        <CircleX
          v-else-if="ERROR_STATUSES.has(step.status ?? '')"
          class="h-3 w-3 shrink-0 text-red-500"
          aria-hidden="true"
        />
        <Loader2
          v-else-if="isRunning(step.status)"
          class="h-3 w-3 shrink-0 animate-spin text-violet-500"
          aria-hidden="true"
        />
        <span
          v-else
          class="h-2.5 w-2.5 shrink-0 rounded-full border border-dashed border-muted-foreground/50"
          aria-hidden="true"
        ></span>
        <span class="min-w-0 flex-1 truncate" :title="stepLabel(step, index)">
          {{ stepLabel(step, index) }}
        </span>
        <span
          v-if="step.assignedTo"
          class="shrink-0 text-xs text-muted-foreground"
        >
          @{{ step.assignedTo }}
        </span>
      </li>
    </ul>
    <p v-else class="text-xs text-muted-foreground">
      尚未同步到任务节点，等待 Agent 回执。
    </p>

    <div
      class="flex items-center justify-between gap-2 border-t border-border/60 pt-1.5"
    >
      <span class="min-w-0 truncate text-xs text-muted-foreground">
        {{ progressLabel }}<StateTags />
      </span>
      <Button
        variant="ghost"
        size="sm"
        class="h-6 shrink-0 gap-1 px-2 text-xs"
        @click="openProjectDetail"
      >
        <ExternalLink class="h-3 w-3" aria-hidden="true" />
        任务中心
      </Button>
    </div>
  </div>
</template>
