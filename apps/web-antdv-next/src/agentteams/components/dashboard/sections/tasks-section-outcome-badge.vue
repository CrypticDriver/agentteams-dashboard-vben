<script setup lang="ts">
import type { BoardTask } from '@/hooks/use-task-board';

import { Badge } from '@/components/ui/badge';
import { OUTCOME_COLOR } from '@/lib/status-colors';

import { OUTCOME_LABEL } from './tasks-section';

defineProps<{ outcome: BoardTask['outcome'] }>();
</script>

<template>
  <Badge v-if="outcome" :class="`text-xs border ${OUTCOME_COLOR[outcome]}`">
    {{ OUTCOME_LABEL[outcome] }}
  </Badge>
</template>
