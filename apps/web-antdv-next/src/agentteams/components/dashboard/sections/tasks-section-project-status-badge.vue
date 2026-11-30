<script setup lang="ts">
import type { ProjectStatus } from '@/hooks/use-task-board';

import { Badge } from '@/components/ui/badge';
import { PROJECT_STATUS_COLOR } from '@/lib/status-colors';

import { PROJECT_STATUS_LABEL } from './tasks-section';

defineProps<{ status: ProjectStatus }>();
</script>

<template>
  <Badge :class="`text-xs border ${PROJECT_STATUS_COLOR[status]}`">
    {{ PROJECT_STATUS_LABEL[status] }}
  </Badge>
</template>
