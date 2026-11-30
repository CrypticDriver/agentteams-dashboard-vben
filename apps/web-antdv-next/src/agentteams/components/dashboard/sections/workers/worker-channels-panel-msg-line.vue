<script setup lang="ts">
import type { PanelMessage } from './worker-channels-panel';

import { AlertCircle, Check } from '@lucide/vue';

const props = defineProps<{
  msg: PanelMessage;
}>();
</script>

<template>
  <p
    :class="`flex items-start gap-1 text-xs ${
      props.msg.kind === 'ok'
        ? 'text-emerald-600 dark:text-emerald-400'
        : 'text-red-600 dark:text-red-400'
    }`"
  >
    <Check
      v-if="props.msg.kind === 'ok'"
      class="mt-0.5 h-3 w-3 shrink-0"
      aria-hidden="true"
    />
    <AlertCircle v-else class="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
    <span>{{ props.msg.text }}</span>
  </p>
</template>
