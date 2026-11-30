<script setup lang="ts">
import type { CatalogRenderProps } from './catalog-renderer';

import { computed } from 'vue';

const renderProps = defineProps<CatalogRenderProps>();

const colors: Record<string, string> = {
  success:
    'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
  error: 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20',
  running: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20',
  warning:
    'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
  info: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20',
};

const label = computed(() =>
  typeof renderProps.props.label === 'string' ? renderProps.props.label : '',
);
const status = computed(() => (renderProps.props.status as string) || 'info');
</script>

<template>
  <span
    :class="`inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-full border ${colors[status] || colors.info}`"
    v-text="label"
  ></span>
</template>
