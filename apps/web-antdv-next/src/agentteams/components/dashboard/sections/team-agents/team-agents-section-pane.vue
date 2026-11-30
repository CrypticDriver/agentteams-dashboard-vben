<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    class?: string;
    label: string;
  }>(),
  { class: '' },
);
</script>

<template>
  <section
    :aria-label="props.label"
    :class="`flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-card ${props.class}`"
  >
    <slot></slot>
  </section>
</template>
