<script setup lang="ts">
import { computed } from 'vue';

import MermaidRendererBlock from './mermaid-renderer-block.vue';

const props = defineProps<{ content: string }>();

const chart = computed(() => {
  const match = props.content.match(/```mermaid\n([\s\S]*?)\n```/);
  if (!match) return null;
  return (match[1] ?? '').trim();
});
</script>

<template>
  <MermaidRendererBlock v-if="chart !== null" :chart="chart" />
</template>
