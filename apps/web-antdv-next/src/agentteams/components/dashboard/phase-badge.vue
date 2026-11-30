<script setup lang="ts">
import type { ClassProp } from '@/components/ui/_shared/types';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import {
  HUMAN_PHASE_BADGE_CLASSES,
  HUMAN_PHASE_LABELS,
  MANAGER_PHASE_BADGE_CLASSES,
  MANAGER_PHASE_LABELS,
  TEAM_PHASE_BADGE_CLASSES,
  TEAM_PHASE_LABELS,
  WORKER_PHASE_BADGE_CLASSES,
  WORKER_PHASE_LABELS,
} from '@/lib/phase-colors';

type ResourceKind = 'human' | 'manager' | 'team' | 'worker';

const props = defineProps<{
  class?: ClassProp;
  kind: ResourceKind;
  phase: string;
}>();

const PHASE_LABEL_MAPS = {
  worker: WORKER_PHASE_LABELS,
  team: TEAM_PHASE_LABELS,
  manager: MANAGER_PHASE_LABELS,
  human: HUMAN_PHASE_LABELS,
} as const;

const PHASE_CLASS_MAPS = {
  worker: WORKER_PHASE_BADGE_CLASSES,
  team: TEAM_PHASE_BADGE_CLASSES,
  manager: MANAGER_PHASE_BADGE_CLASSES,
  human: HUMAN_PHASE_BADGE_CLASSES,
} as const;

const labelMap = computed(
  () => PHASE_LABEL_MAPS[props.kind] as Record<string, string>,
);
const classMap = computed(
  () => PHASE_CLASS_MAPS[props.kind] as Record<string, string>,
);
</script>

<template>
  <Badge
    :class="[classMap[props.phase] || '', props.class]"
    variant="secondary"
  >
    {{ labelMap[props.phase] || props.phase }}
  </Badge>
</template>
