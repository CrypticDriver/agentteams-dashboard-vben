<script setup lang="ts">
import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import { CircleCheck, CircleX, Crown, ListTodo, Loader2 } from '@lucide/vue';

const props = defineProps<{
  perspective: 'global' | 'leader';
  task: { runId: string; status: string; title: string; updatedAt: number };
}>();

const running = computed(
  () => props.task.status === 'in_progress' || props.task.status === 'running',
);
const complete = computed(
  () =>
    props.task.status === 'completed' ||
    props.task.status === 'success' ||
    props.task.status === 'done',
);
const failed = computed(
  () =>
    props.task.status === 'failed' ||
    props.task.status === 'error' ||
    props.task.status === 'cancelled',
);
const accent = computed(() =>
  props.perspective === 'global' ? Crown : ListTodo,
);
</script>

<template>
  <div class="flex items-center gap-2 px-2 py-1.5 rounded bg-muted/30 text-xs">
    <CircleCheck
      v-if="complete"
      class="h-3.5 w-3.5 text-emerald-500 shrink-0"
    />
    <CircleX v-else-if="failed" class="h-3.5 w-3.5 text-red-500 shrink-0" />
    <Loader2 v-else class="h-3.5 w-3.5 animate-spin text-violet-500 shrink-0" />
    <component :is="accent" class="h-3 w-3 text-violet-500 shrink-0" />
    <span class="flex-1 truncate">{{ props.task.title }}</span>
    <span class="font-mono text-xs text-muted-foreground">
      {{ props.task.runId.slice(0, 8) }}
    </span>
    <span class="text-muted-foreground text-xs">
      {{ new Date(props.task.updatedAt).toLocaleTimeString() }}
    </span>
    <Badge v-if="running" variant="outline" class="text-xs px-1 py-0">
      进行中
    </Badge>
  </div>
</template>
