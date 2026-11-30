<script setup lang="ts">
import type { TaskStatus } from '@/hooks/use-task-board';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';

import { TASK_STATUS_COLUMNS } from './tasks-section';

const props = defineProps<{ status: TaskStatus }>();

const cfg = computed(() =>
  TASK_STATUS_COLUMNS.find((c) => c.key === props.status),
);
</script>

<template>
  <Badge v-if="!cfg" variant="outline" class="text-xs">未知</Badge>
  <Badge v-else :class="`text-xs gap-1 border ${cfg.color}`">
    <component
      :is="cfg.icon"
      :class="`h-2.5 w-2.5 ${status === 'in_progress' ? 'animate-spin' : ''}`"
      aria-hidden="true"
    />
    {{ cfg.label }}
  </Badge>
</template>
