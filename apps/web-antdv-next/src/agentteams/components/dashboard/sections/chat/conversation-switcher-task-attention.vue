<script setup lang="ts">
import type { ConversationAttention } from './conversation-switcher';

const props = defineProps<{
  counts?: ConversationAttention;
  pending?: string;
}>();
</script>

<template>
  <span v-if="props.pending" class="text-xs text-muted-foreground">
    {{ props.pending }}
  </span>
  <span v-else-if="props.counts" class="flex flex-wrap gap-x-2 gap-y-1 text-xs">
    <span v-if="props.counts.confirmation > 0" class="text-status-waiting">
      待确认 {{ props.counts.confirmation }}
    </span>
    <span v-if="props.counts.review > 0" class="text-status-waiting">
      待验收 {{ props.counts.review }}
    </span>
    <span v-if="props.counts.failed > 0" class="text-status-failed">
      失败 {{ props.counts.failed }}
    </span>
  </span>
</template>
