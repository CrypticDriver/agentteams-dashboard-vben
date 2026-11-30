<script setup lang="ts">
import type { HitlConfirmation } from '@/lib/hitl-inbox';
import type { TaskEntry } from '@/lib/task-store';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import { selectConfirmationList, useHitlInboxStore } from '@/lib/hitl-inbox';
import { selectTaskList, useTaskStore } from '@/lib/task-store';
import { Activity, ShieldAlert } from '@lucide/vue';

const props = defineProps<{ roomId: string }>();

function isActiveStatus(status: string): boolean {
  const s = status.toLowerCase();
  return (
    s === 'running' || s === 'in_progress' || s === 'pending' || s === 'active'
  );
}

function taskLabel(task: TaskEntry): string {
  const done = task.steps.filter((step) => {
    const status = (step.status ?? '').toLowerCase();
    return status === 'done' || status === 'completed' || status === 'success';
  }).length;
  if (task.steps.length > 0)
    return `${task.title} · ${done}/${task.steps.length}`;
  return task.title;
}

const tasks = useTaskStore((s) => s.tasks);
const confirmationsMap = useHitlInboxStore((s) => s.confirmations);

const activeTask = computed<TaskEntry | undefined>(() => {
  const roomTasks = selectTaskList(tasks.value).filter(
    (task) => task.roomId === props.roomId,
  );
  return roomTasks.find((task) => isActiveStatus(task.status)) ?? roomTasks[0];
});
const pending = computed<HitlConfirmation | undefined>(() =>
  selectConfirmationList(confirmationsMap.value).find(
    (item) => item.roomId === props.roomId,
  ),
);
</script>

<template>
  <div
    v-if="activeTask || pending"
    class="shrink-0 border-t border-border bg-muted/30 px-3 py-1.5 flex items-center gap-2 min-w-0"
  >
    <div v-if="pending" class="flex items-center gap-1.5 min-w-0 flex-1">
      <ShieldAlert
        class="w-3.5 h-3.5 text-amber-500 shrink-0"
        aria-hidden="true"
      />
      <span class="text-xs text-amber-700 dark:text-amber-400 truncate">
        {{
          `待确认 ${pending.toolName}${pending.triggeredBy ? ` · ${pending.triggeredBy}` : ''}`
        }}
      </span>
      <Badge
        variant="outline"
        class="text-xs h-4 px-1 border-amber-500/40 text-amber-600 shrink-0"
      >
        HITL
      </Badge>
    </div>
    <div
      v-else-if="activeTask"
      class="flex items-center gap-1.5 min-w-0 flex-1"
    >
      <Activity
        class="w-3.5 h-3.5 text-emerald-500 shrink-0"
        aria-hidden="true"
      />
      <span class="text-xs text-muted-foreground truncate">
        {{ taskLabel(activeTask) }}
      </span>
      <Badge variant="outline" class="text-xs h-4 px-1 shrink-0">
        {{ activeTask.status }}
      </Badge>
    </div>
  </div>
</template>
