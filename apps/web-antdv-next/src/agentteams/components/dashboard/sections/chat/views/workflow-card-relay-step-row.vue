<script setup lang="ts">
import type { WorkflowItem } from '@/lib/a2ui/workflow';

import { computed } from 'vue';

import ArtifactStateBadge from '@/components/dashboard/sections/projects/artifact-state-badge.vue';
import ReleaseControls from '@/components/dashboard/sections/projects/release-controls.vue';
import { getTaskArtifactUrl } from '@/lib/agentteams-projects-api';
import { artifactStateFromTask } from '@/lib/artifact-state';
import { CircleCheck, CircleX, CornerDownRight, Loader2 } from '@lucide/vue';

import {
  COMPLETE_STATUSES,
  ERROR_STATUSES,
  itemLabel,
  statusLabel,
} from './workflow-card';
import AssigneeChip from './workflow-card-assignee-chip.vue';

/**
 * 接力卡单步（F1.2）：状态 glyph + 名称 + 责任 Agent + 依赖副行；
 * 有摘要或工件的步骤可点开：摘要 + 工件三态（有来源房间时含放行控制，
 * F3.3）+ 产物直达；15s 正源轮询即时反映。
 */
const props = defineProps<{
  expanded: boolean;
  index: number;
  projectId?: string;
  sourceRoomId?: string;
  step: WorkflowItem;
}>();

const emit = defineEmits<{ toggle: [] }>();

const expandable = computed(() =>
  Boolean(props.step.summary || props.step.deliverableCount),
);

function onRowClick() {
  if (expandable.value) emit('toggle');
}
</script>

<template>
  <div>
    <button
      type="button"
      :aria-expanded="expandable ? expanded : undefined"
      :class="`flex w-full items-center gap-2 text-left text-xs ${expandable ? 'cursor-pointer rounded hover:bg-accent/50' : 'cursor-default'}`"
      @click="onRowClick"
    >
      <!-- Step status glyph: completed = solid check, failed = cross, in_progress = spinner, pending = dashed ring. -->
      <CircleCheck
        v-if="COMPLETE_STATUSES.has(step.status || '')"
        class="h-3.5 w-3.5 shrink-0 text-emerald-500"
        aria-hidden="true"
      />
      <CircleX
        v-else-if="ERROR_STATUSES.has(step.status || '')"
        class="h-3.5 w-3.5 shrink-0 text-red-500"
        aria-hidden="true"
      />
      <Loader2
        v-else-if="step.status === 'in_progress' || step.status === 'running'"
        class="h-3.5 w-3.5 shrink-0 animate-spin text-violet-500"
        aria-hidden="true"
      />
      <!-- Pending step glyph: static dashed ring (in_progress is the only spinning state). -->
      <span
        v-else
        class="h-3.5 w-3.5 shrink-0 rounded-full border-[1.5px] border-dashed border-muted-foreground/50"
        aria-hidden="true"
      ></span>
      <span class="min-w-0 flex-1 truncate">{{
        itemLabel(step, `步骤 ${index + 1}`)
      }}</span>
      <AssigneeChip v-if="step.assignedTo" :name="step.assignedTo" />
      <span class="text-muted-foreground">{{ statusLabel(step.status) }}</span>
    </button>
    <div
      v-if="step.dependsOn?.length || (expandable && expanded)"
      class="ml-5 space-y-0.5"
    >
      <p
        v-if="step.dependsOn && step.dependsOn.length > 0"
        class="flex items-center gap-1 text-xs text-muted-foreground"
      >
        <CornerDownRight class="h-3 w-3 shrink-0" aria-hidden="true" />
        依赖：{{ step.dependsOn.join('、') }}
      </p>
      <div
        v-if="expandable && expanded"
        class="rounded bg-muted/50 px-2 py-1.5 space-y-1.5"
      >
        <p
          v-if="step.summary"
          class="text-xs leading-relaxed text-foreground/80"
        >
          {{ step.summary }}
        </p>
        <div
          v-if="step.deliverableCount || step.resultPath"
          class="flex items-center gap-1.5 flex-wrap"
        >
          <span class="text-xs text-muted-foreground shrink-0">工件：</span>
          <ReleaseControls
            v-if="projectId && step.id && sourceRoomId"
            :room-id="sourceRoomId"
            :project-id="projectId"
            :task-id="step.id"
            :task-status="step.status"
            compact
          />
          <!-- 步骤工件态徽标（F1.3）：任务状态推导，projectId 缺失时不渲染（无任务上下文）。 -->
          <ArtifactStateBadge
            v-else-if="projectId && step.id"
            :info="artifactStateFromTask(step)"
          />
          <a
            v-if="projectId && step.resultPath && step.id"
            :href="getTaskArtifactUrl(projectId, step.id, step.resultPath)"
            target="_blank"
            rel="noreferrer"
            class="text-xs text-violet-600 dark:text-violet-400 underline decoration-dotted underline-offset-2"
          >
            {{ step.resultPath.split('/').pop() || step.resultPath }}
          </a>
          <span
            v-if="!projectId && step.deliverableCount"
            class="text-xs text-muted-foreground"
          >
            {{ step.deliverableCount }} 个交付物
          </span>
        </div>
      </div>
    </div>
  </div>
</template>
