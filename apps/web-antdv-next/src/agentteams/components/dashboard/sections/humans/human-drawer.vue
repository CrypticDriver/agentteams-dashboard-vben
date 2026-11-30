<script setup lang="ts">
import type { HumanResponse } from '@/lib/agentteams-api';

import HumanDrawerContent from './human-drawer-content.vue';

const props = defineProps<{
  human: HumanResponse | null;
  onRetryTeams?: () => void;
  teams: { humanMembers?: string[]; name: string }[];
  teamsError?: boolean;
  teamsErrorMessage?: string;
  teamsLoading?: boolean;
  userLevel: number;
  workers: { name: string }[];
}>();

const emit = defineEmits<{
  deleted: [];
  'update:open': [open: boolean];
}>();
</script>

<template>
  <HumanDrawerContent
    v-if="props.human"
    :human="props.human"
    :teams="props.teams"
    :workers="props.workers"
    :teams-loading="props.teamsLoading"
    :teams-error="props.teamsError"
    :teams-error-message="props.teamsErrorMessage"
    :on-retry-teams="props.onRetryTeams"
    :user-level="props.userLevel"
    @update:open="(next: boolean) => emit('update:open', next)"
    @deleted="emit('deleted')"
  />
</template>
