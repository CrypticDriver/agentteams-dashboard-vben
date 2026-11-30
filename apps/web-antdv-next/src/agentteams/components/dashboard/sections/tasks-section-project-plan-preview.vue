<script setup lang="ts">
import type { BoardProject, PlanItem } from '@/hooks/use-task-board';

import { computed } from 'vue';

import { Layers } from '@lucide/vue';

import { MARKER_LABEL, shortId } from './tasks-section';

const props = defineProps<{ project: BoardProject }>();

const allItems = computed(() => props.project.phases.flatMap((p) => p.items));

// ----- PlanItemRow（原版私有小组件，内联） -----

function markerChar(item: PlanItem): string {
  return item.marker.replaceAll(/[[\]]/g, '');
}

function markerColor(item: PlanItem): string {
  if (item.done) return 'text-emerald-500 line-through opacity-60';
  if (item.inProgress) return 'text-violet-500';
  if (item.blocked) return 'text-red-500';
  return 'text-muted-foreground';
}
</script>

<template>
  <p v-if="allItems.length === 0" class="text-xs text-muted-foreground italic">
    该项目暂无 plan.md 计划阶段
  </p>
  <div v-else class="space-y-3">
    <div
      v-for="(phase, i) in project.phases"
      :key="`${project.runId}-phase-${i}`"
    >
      <p
        class="text-xs font-semibold text-muted-foreground mb-1.5 flex items-center gap-1.5"
      >
        <Layers class="h-3 w-3" aria-hidden="true" />
        {{ phase.heading }}
        <span class="text-xs text-muted-foreground/70 font-normal">
          {{ phase.items.filter((it) => it.done).length }}/{{
            phase.items.length
          }}
        </span>
      </p>
      <div class="space-y-1">
        <p
          v-if="phase.items.length === 0"
          class="text-xs text-muted-foreground italic"
        >
          无子任务
        </p>
        <template v-else>
          <div
            v-for="(item, j) in phase.items"
            :key="`${i}-${j}-${item.taskId ?? item.text}`"
            class="flex items-start gap-2 text-xs"
          >
            <span
              :class="`shrink-0 font-mono w-4 text-center ${markerColor(item)}`"
              :title="MARKER_LABEL[markerChar(item)] ?? markerChar(item)"
            >
              {{ item.marker }}
            </span>
            <div class="flex-1 min-w-0">
              <span :class="item.done ? 'line-through opacity-70' : ''">{{
                item.text
              }}</span>
              <span v-if="item.owner" class="ml-2 text-muted-foreground">
                {{ `@ ${item.owner}` }}
              </span>
              <span
                v-if="item.taskId"
                class="ml-2 text-muted-foreground/70 font-mono"
              >
                {{ `(${shortId(item.taskId, 18)})` }}
              </span>
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>
