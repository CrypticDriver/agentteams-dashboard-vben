<script setup lang="ts">
import WorkerSessionDot from '@/components/worker-session-dot.vue';

/** Team-room variant: the blue running dot, or nothing at all. */
const props = defineProps<{
  running: boolean;
}>();
</script>

<template>
  <WorkerSessionDot v-if="props.running" state="running" />
</template>
