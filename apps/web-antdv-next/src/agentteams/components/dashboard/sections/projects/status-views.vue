<script setup lang="ts">
import type { ProjectStatus } from '@/lib/agentteams-projects-api';

import { Badge } from '@/components/ui/badge';
import { PROJECT_STATUS_COLOR } from '@/lib/status-colors';

import { PROJECT_STATUS_LABEL } from './workflow-config';

defineProps<{ status: ProjectStatus }>();
</script>

<template>
  <Badge
    :class="`text-xs gap-1 border ${PROJECT_STATUS_COLOR[status] ?? PROJECT_STATUS_COLOR.unknown}`"
  >
    {{ PROJECT_STATUS_LABEL[status] ?? status }}
  </Badge>
</template>
