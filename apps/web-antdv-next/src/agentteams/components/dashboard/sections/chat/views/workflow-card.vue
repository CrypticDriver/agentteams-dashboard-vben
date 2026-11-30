<script setup lang="ts">
import type { WorkflowPayload } from '@/lib/a2ui/workflow';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { getProjectWorkflow } from '@/lib/agentteams-projects-api';
import {
  isProjectMiss,
  workflowLiveFromProject,
} from '@/lib/chat-workflow-live';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import { ExternalLink, Workflow } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';

import {
  COMPLETE_STATUSES,
  itemLabel,
  statusBadgeClassName,
  statusLabel,
} from './workflow-card';
import RelayStepRow from './workflow-card-relay-step-row.vue';

const props = defineProps<{ payload: WorkflowPayload }>();

const runId = computed(() => props.payload.runId || props.payload.run_id);
const expandedStepId = ref<null | string>(null);
// live 刷新（第 11 轮）：项目工作流卡是一次性发布的快照，任务推进在
// controller 侧 → 按 runId 轮询项目 workflow 正源（与任务看板同源同频 15s）
// overlay 状态/步骤/参与 Worker。workerflow 卡（type=workerflow）运行时靠
// m.replace 实时编辑消息本体（消息管线已聚合）→ 不探正源。
// runId 非项目（404/409/400）→ 停探，永久回退快照。
const isWorkerflow = computed(() => props.payload.type === 'workerflow');
const liveQuery = useQuery({
  queryKey: computed(() => ['chat-workflow-live', String(runId.value ?? '')]),
  queryFn: () =>
    getProjectWorkflow(String(runId.value), { includeTasks: true }),
  enabled: () => !!runId.value && !isWorkerflow.value,
  refetchInterval: (q) => (isProjectMiss(q.state.error) ? false : 15_000),
  retry: false,
  staleTime: 5000,
});
const live = computed(() =>
  liveQuery.data.value ? workflowLiveFromProject(liveQuery.data.value) : null,
);
// 查询成功=正源接通
const liveReady = computed(
  () => liveQuery.isSuccess.value && live.value !== null,
);

const title = computed(
  () =>
    live.value?.title || props.payload.title || props.payload.name || '工作流',
);
const status = computed(() => live.value?.status ?? props.payload.status);
const subagents = computed(() => {
  if (live.value && live.value.subagents.length > 0)
    return live.value.subagents;
  return Array.isArray(props.payload.subagents) ? props.payload.subagents : [];
});
const steps = computed(() => {
  if (live.value && live.value.steps.length > 0) return live.value.steps;
  return Array.isArray(props.payload.steps) ? props.payload.steps : [];
});
const completedSteps = computed(
  () =>
    steps.value.filter((step) => COMPLETE_STATUSES.has(step.status || ''))
      .length,
);
const progress = computed(() =>
  steps.value.length > 0
    ? (completedSteps.value / steps.value.length) * 100
    : 0,
);
const liveStamp = computed(() =>
  liveReady.value
    ? new Date(liveQuery.dataUpdatedAt.value).toLocaleTimeString('zh-CN', {
        hour12: false,
      })
    : null,
);

// 接力卡 F1.2 双向跳转（正源确认是项目才显示入口，避免 workerflow 卡误跳）：
// 卡片 → 任务中心项目详情，复用 HITL 深链通道（setPendingProjectKey + tasks）。
function openProjectDetail() {
  if (!runId.value) return;
  useHitlInboxStore
    .getState()
    .setPendingProjectKey({ id: String(runId.value) });
  useSectionStore.getState().setActiveSection('tasks');
}

function toggleStep(stepId: string | undefined) {
  expandedStepId.value =
    expandedStepId.value === stepId ? null : (stepId ?? null);
}
</script>

<template>
  <Card
    class="my-2 w-[min(100%,56rem)] max-w-full border-l-4 border-l-violet-500 py-4 shadow-none"
  >
    <CardHeader class="gap-2 px-4 py-0">
      <div class="flex items-center justify-between gap-3">
        <CardTitle class="flex items-center gap-2 text-sm">
          <Workflow
            class="h-4 w-4 text-violet-600 dark:text-violet-400"
            aria-hidden="true"
          />
          {{ title }}
          <!-- LIVE 徽标：正源接通且 overlay 生效才显示（快照兜底无噪音）。 -->
          <span
            v-if="liveReady"
            class="flex items-center gap-1 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-xs font-medium text-emerald-600 dark:text-emerald-400"
            :title="`controller 正源 15s 轮询 · 最近更新 ${liveStamp}`"
          >
            <span
              class="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500"
              aria-hidden="true"
            ></span>
            live {{ liveStamp }}
          </span>
        </CardTitle>
        <div class="flex items-center gap-2">
          <Button
            v-if="liveReady && runId"
            variant="outline"
            size="sm"
            class="h-6 gap-1 px-2 text-xs"
            @click="openProjectDetail"
          >
            <ExternalLink class="h-3 w-3" aria-hidden="true" />
            项目详情
          </Button>
          <Badge :class="statusBadgeClassName(status)">
            {{ statusLabel(status) }}
          </Badge>
        </div>
      </div>
      <p v-if="runId" class="font-mono text-xs text-muted-foreground">
        runId: {{ runId }}
      </p>
    </CardHeader>
    <CardContent
      v-if="subagents.length > 0 || steps.length > 0"
      class="space-y-4 px-4 pt-4"
    >
      <section v-if="subagents.length > 0" aria-label="参与 Worker">
        <p class="mb-2 text-xs font-medium text-muted-foreground">
          参与 Worker
        </p>
        <div class="space-y-1.5">
          <div
            v-for="(agent, index) in subagents"
            :key="agent.id || agent.name || String(index)"
            class="flex items-center justify-between gap-3 text-xs"
          >
            <span class="min-w-0 truncate">{{
              itemLabel(agent, `Worker ${index + 1}`)
            }}</span>
            <Badge :class="statusBadgeClassName(agent.status)">
              {{ statusLabel(agent.status) }}
            </Badge>
          </div>
        </div>
      </section>
      <section v-if="steps.length > 0" aria-label="执行步骤">
        <div
          class="mb-2 flex items-center justify-between text-xs text-muted-foreground"
        >
          <span>执行步骤</span>
          <span>{{ completedSteps }}/{{ steps.length }}</span>
        </div>
        <Progress
          :value="progress"
          :aria-label="`执行进度 ${completedSteps}/${steps.length}`"
        />
        <div class="mt-2 space-y-1.5">
          <RelayStepRow
            v-for="(step, index) in steps"
            :key="step.id || step.name || String(index)"
            :step="step"
            :index="index"
            :project-id="live?.projectId"
            :source-room-id="live?.sourceRoomId"
            :expanded="Boolean(step.id) && expandedStepId === step.id"
            @toggle="toggleStep(step.id)"
          />
        </div>
      </section>
    </CardContent>
  </Card>
</template>
