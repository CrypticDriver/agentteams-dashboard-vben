<script setup lang="ts">
import type { BoardProject, BoardTask } from '@/hooks/use-task-board';

import { computed } from 'vue';

import SectionEmptyState from '@/components/dashboard/section-empty-state.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { setHash } from '@/core/router-bridge';
import { ChevronRight, ListTodo } from '@lucide/vue';

import { activeWorkRows } from '../overview-section';

const props = defineProps<{
  isLoading: boolean;
  projects: BoardProject[];
  tasks: BoardTask[];
}>();

const rows = computed(() => activeWorkRows(props.projects, props.tasks));

function goTasks(): void {
  setHash('tasks');
}
</script>

<template>
  <Card class="glass-card">
    <CardHeader class="pb-2">
      <div class="flex items-center justify-between gap-2">
        <CardTitle class="text-sm font-semibold flex items-center gap-2">
          <ListTodo class="w-4 h-4 text-violet-500" />
          进行中的工作
        </CardTitle>
        <Button
          variant="ghost"
          size="sm"
          class="h-7 text-xs gap-0.5"
          @click="goTasks"
        >
          任务看板
          <ChevronRight class="w-3.5 h-3.5" />
        </Button>
      </div>
    </CardHeader>
    <CardContent class="p-4 pt-0">
      <div
        v-if="isLoading"
        class="space-y-2.5 py-1"
        role="status"
        aria-label="加载中"
      >
        <Skeleton v-for="i in 3" :key="i" class="h-12 w-full" />
      </div>
      <SectionEmptyState
        v-else-if="rows.length === 0"
        :icon="ListTodo"
        title="暂无进行中的项目"
        description="在聊天中向团队下达目标后，项目将在此跟踪"
        class="py-4"
      />
      <div v-else class="space-y-2.5">
        <button
          v-for="{ project, stat, meta, pct } in rows"
          :key="project.runId"
          class="w-full text-left flex items-center gap-3 p-2.5 rounded-lg bg-background/50 border border-border/50 hover:bg-accent/50 transition-colors"
          @click="goTasks"
        >
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <span class="text-sm font-medium truncate">
                {{ project.name }}
              </span>
              <Badge
                variant="outline"
                :class="`h-4 px-1.5 text-xs shrink-0 ${meta.className}`"
              >
                {{ meta.label }}
              </Badge>
            </div>
            <div v-if="stat.total > 0" class="flex items-center gap-2 mt-1.5">
              <Progress :value="pct" class="h-1.5 flex-1" />
              <span class="text-xs text-muted-foreground shrink-0">
                {{ stat.done }}/{{ stat.total }} 任务
              </span>
            </div>
          </div>
          <ChevronRight class="w-4 h-4 text-muted-foreground/50 shrink-0" />
        </button>
      </div>
    </CardContent>
  </Card>
</template>
