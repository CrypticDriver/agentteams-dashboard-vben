<script setup lang="ts">
import type { HealthInfo } from './worker-channels-panel';

import { computed } from 'vue';

const props = defineProps<{
  enabled: boolean;
  info?: HealthInfo;
}>();

const cls = computed(() => {
  const status = props.info?.status;
  if (status === 'healthy') return 'bg-emerald-500';
  if (status === 'unhealthy') return 'bg-red-500';
  if (status === 'disabled') return 'bg-muted-foreground/40';
  return 'bg-amber-400';
});
</script>

<template>
  <span v-if="!props.enabled" class="text-xs text-muted-foreground">{{
    '未启用'
  }}</span>
  <span
    v-else
    :title="props.info?.detail || props.info?.status || '健康检查中…'"
    :class="`inline-block h-2 w-2 rounded-full ${cls}`"
    :aria-label="props.info?.status || 'checking'"
  ></span>
</template>
