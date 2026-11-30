<script setup lang="ts">
import type { ProjectDag } from '@/lib/project-dag';

import { computed } from 'vue';

import ProjectDagSvg from '@/components/dashboard/project-dag-svg.vue';
import SectionEmptyState from '@/components/dashboard/section-empty-state.vue';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useProjectWorkflow } from '@/hooks/use-projects';
import { openChatRoom } from '@/lib/open-chat-room';
import { buildWorkflowDag } from '@/lib/project-dag';
import { GitBranch, Loader2 } from '@lucide/vue';

import { WORKFLOW_NODE_FILL } from './workflow-config';

// ----- Workflow DAG view (topo) -----

const props = defineProps<{
  projectId: string;
  teamId?: string;
}>();

const {
  data: wf,
  isLoading,
  isError,
} = useProjectWorkflow(
  () => props.projectId,
  () => props.teamId,
);
// 卡住节点定位（F5.1）：责任 Agent 名 → roomID，点击直达其会话。
const { data: workers } = useWorkers();
const dag = computed<ProjectDag>(() =>
  wf.value
    ? buildWorkflowDag(
        wf.value.nodes.map((n) => ({
          id: n.id,
          name: n.name,
          status: n.status,
          ...(n.assignee ? { assignee: n.assignee } : {}),
        })),
        wf.value.edges.map((e) => ({
          source: e.source,
          target: e.target,
          ...(e.conditional === true ? { conditional: true } : {}),
        })),
        wf.value.next,
      )
    : { nodes: [], edges: [], externalDeps: [] as string[] },
);

function stuckNodeOwnerRoom(nodeId: string): string | undefined {
  const node = dag.value.nodes.find((n) => n.id === nodeId);
  if (!node?.assignee) return undefined;
  return workers.value?.find((w) => w.name === node.assignee)?.roomID;
}
</script>

<template>
  <div
    v-if="isLoading"
    class="flex items-center justify-center py-10 text-muted-foreground text-sm gap-2"
  >
    <Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" /> 加载工作流…
  </div>
  <p
    v-else-if="isError || !wf"
    class="text-center py-10 text-muted-foreground text-sm"
  >
    无法加载工作流（项目不存在或 API 不可用）
  </p>
  <SectionEmptyState
    v-else-if="dag.nodes.length === 0"
    :icon="GitBranch"
    title="该项目暂无任务节点"
  />
  <p
    v-else-if="dag.edges.length === 0 && dag.nodes.length <= 1"
    class="text-center py-10 text-muted-foreground text-sm italic"
  >
    该项目任务之间暂无依赖关系
  </p>
  <div v-else>
    <p
      class="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1.5"
    >
      <GitBranch class="h-3 w-3" aria-hidden="true" />
      依赖图
      <span class="text-xs text-muted-foreground/70 font-normal">
        {{ dag.nodes.length }} 任务 · {{ dag.edges.length }} 依赖{{
          dag.externalDeps.length > 0
            ? ` · ${dag.externalDeps.length} 外部依赖`
            : ''
        }}
      </span>
    </p>
    <div class="rounded-lg border bg-background/40 overflow-x-auto p-2">
      <ProjectDagSvg
        :dag="dag"
        :node-colors="WORKFLOW_NODE_FILL"
        :title="`${wf.title} 任务依赖图（amber=关键路径 · 虚线=条件分支 · 红点=卡住节点）`"
        :on-stuck-node-click="
          (nodeId: string) => openChatRoom(stuckNodeOwnerRoom(nodeId))
        "
      />
      <p class="mt-1.5 text-xs text-muted-foreground/70">
        <span
          class="inline-block w-2 h-2 rounded-full bg-amber-500 mr-1 align-middle"
          aria-hidden="true"
        ></span>
        关键路径
        <span
          class="inline-block w-4 border-t border-dashed border-muted-foreground ml-3 mr-1 align-middle"
          aria-hidden="true"
        ></span>
        条件分支
        <span
          class="inline-block w-2 h-2 rounded-full bg-red-500 ml-3 mr-1 align-middle"
          aria-hidden="true"
        ></span>
        卡住节点（点击直达责任 Agent 会话）
      </p>
    </div>
  </div>
</template>
