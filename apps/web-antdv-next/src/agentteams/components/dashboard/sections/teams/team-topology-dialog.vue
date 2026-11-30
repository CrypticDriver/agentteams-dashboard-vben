<script setup lang="ts">
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

import TeamTopologyDiagram from './team-topology.vue';

const props = defineProps<{
  team: null | TeamResponse;
  workers: WorkerResponse[];
}>();

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();
</script>

<template>
  <Dialog
    :open="!!props.team"
    @update:open="(open: boolean) => emit('update:open', open)"
  >
    <DialogContent
      class="sm:max-w-xl max-w-[95vw] max-h-[85vh] overflow-y-auto"
    >
      <DialogHeader>
        <DialogTitle>团队拓扑 - {{ props.team?.name }}</DialogTitle>
      </DialogHeader>
      <TeamTopologyDiagram
        v-if="props.team"
        :team="props.team"
        :workers="props.workers"
      />
    </DialogContent>
  </Dialog>
</template>
