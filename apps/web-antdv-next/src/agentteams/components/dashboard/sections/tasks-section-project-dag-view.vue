<script setup lang="ts">
import type { BoardProject, BoardTask } from '@/hooks/use-task-board';

import { computed } from 'vue';

import ProjectDagSvg from '@/components/dashboard/project-dag-svg.vue';
import { buildProjectDag } from '@/lib/project-dag';
import { GitBranch } from '@lucide/vue';

import { DAG_NODE_FILL } from './tasks-section';

const props = defineProps<{ project: BoardProject; tasks: BoardTask[] }>();

const dag = computed(() => buildProjectDag(props.tasks, props.project.runId));
</script>

<template>
  <div
    v-if="
      dag.nodes.length > 0 && dag.edges.length === 0 && dag.nodes.length <= 1
    "
  >
    <p
      class="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1.5"
    >
      <GitBranch class="h-3 w-3" aria-hidden="true" />
      依赖图
    </p>
    <p class="text-xs text-muted-foreground italic">
      该项目任务之间暂无依赖关系
    </p>
  </div>

  <div v-else-if="dag.nodes.length > 0">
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
        :node-colors="DAG_NODE_FILL"
        :title="`${project.name} 任务依赖图`"
      />
    </div>
  </div>
</template>
