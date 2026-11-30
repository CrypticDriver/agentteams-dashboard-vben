<script setup lang="ts">
import type { BoardTask } from '@/hooks/use-task-board';

import type { TaskMetaDetail } from './tasks-section';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { apiUrl, requestJson } from '@/lib/api-base';
import { useQuery } from '@tanstack/vue-query';

import OutcomeBadge from './tasks-section-outcome-badge.vue';
import StatusBadge from './tasks-section-status-badge.vue';

const props = defineProps<{
  task: BoardTask | null;
  teamId?: string;
}>();

const emit = defineEmits<{ close: []; openProject: [] }>();

const {
  data: detail,
  isLoading,
  isError,
  refetch,
} = useQuery({
  queryKey: computed(() => ['task-detail', props.task?.runId, props.teamId]),
  queryFn: () =>
    requestJson<TaskMetaDetail>(
      apiUrl(
        `/api/agentteams/tasks/${encodeURIComponent(props.task?.runId ?? '')}/meta${props.teamId ? `?team=${encodeURIComponent(props.teamId)}` : ''}`,
      ),
    ),
  enabled: computed(() => !!props.task),
  retry: false,
  throwOnError: false,
});

function handleOpenChange(open: boolean) {
  if (!open) emit('close');
}
</script>

<template>
  <Sheet :open="!!task" @update:open="handleOpenChange">
    <SheetContent class="sm:max-w-lg">
      <SheetHeader class="border-b border-border pr-12">
        <SheetTitle>{{ task?.title ?? '任务详情' }}</SheetTitle>
        <SheetDescription>查看任务状态、执行说明与交付结果</SheetDescription>
      </SheetHeader>
      <div
        v-if="task"
        class="min-h-0 flex-1 space-y-6 overflow-y-auto p-5 custom-scrollbar"
      >
        <div class="flex items-center gap-2">
          <Badge
            v-if="detail?.status === 'submitted'"
            variant="outline"
            class="text-status-waiting"
          >
            待验收
          </Badge>
          <StatusBadge v-else :status="task.status" />
          <OutcomeBadge v-if="task.outcome" :outcome="task.outcome" />
        </div>
        <dl class="grid grid-cols-[5rem_1fr] gap-x-4 gap-y-3 text-sm">
          <dt class="text-muted-foreground">负责人</dt>
          <dd>{{ task.assignedTo || '未分配' }}</dd>
          <dt class="text-muted-foreground">任务编号</dt>
          <dd class="break-all font-mono text-xs">{{ task.runId }}</dd>
          <template v-if="task.projectId">
            <dt class="text-muted-foreground">所属项目</dt>
            <dd>
              <button
                class="text-primary hover:underline"
                @click="emit('openProject')"
              >
                查看项目详情
              </button>
            </dd>
          </template>
          <template v-if="task.dependsOn.length > 0">
            <dt class="text-muted-foreground">前置依赖</dt>
            <dd class="break-all">{{ task.dependsOn.join('、') }}</dd>
          </template>
        </dl>
        <p v-if="isLoading" role="status" class="text-sm text-muted-foreground">
          正在加载详情…
        </p>
        <div v-if="isError" role="alert" class="text-sm text-status-failed">
          详情暂时无法加载<Button variant="ghost" size="sm" @click="refetch()">
            重试
          </Button>
        </div>
        <section class="space-y-2">
          <h3 class="text-sm font-medium">任务说明</h3>
          <p
            class="whitespace-pre-wrap text-sm leading-6 text-muted-foreground"
          >
            {{
              detail?.description ||
              detail?.summary ||
              task.spec ||
              '暂无补充说明'
            }}
          </p>
        </section>
        <section
          v-if="detail?.result_summary || detail?.result_path"
          class="space-y-2"
        >
          <h3 class="text-sm font-medium">执行结果</h3>
          <p
            class="whitespace-pre-wrap break-all text-sm leading-6 text-muted-foreground"
          >
            {{ detail.result_summary || detail.result_path }}
          </p>
        </section>
        <section v-if="detail?.deliverables?.length" class="space-y-2">
          <h3 class="text-sm font-medium">交付文件</h3>
          <ul class="space-y-2">
            <li
              v-for="(file, i) in detail.deliverables"
              :key="i"
              class="break-all rounded-md border border-border px-3 py-2 text-sm"
            >
              {{
                typeof file === 'string'
                  ? file
                  : file.name || file.path || file.description || '交付文件'
              }}
            </li>
          </ul>
        </section>
      </div>
    </SheetContent>
  </Sheet>
</template>
