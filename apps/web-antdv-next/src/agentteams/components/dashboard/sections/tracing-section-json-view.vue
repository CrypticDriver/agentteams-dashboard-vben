<script setup lang="ts">
// 原 tracing-section.tsx 的 JsonView。
import { computed } from 'vue';

const props = defineProps<{
  value: unknown;
}>();

const text = computed(() =>
  props.value === null || props.value === undefined
    ? '未采集'
    : JSON.stringify(props.value, null, 2),
);
</script>

<template>
  <pre
    class="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-xs"
    v-text="text"
  ></pre>
</template>
