<script setup lang="ts">
const props = defineProps<{ title?: string }>();
</script>

<template>
  <section class="rounded-lg border p-3">
    <h4 v-if="props.title" class="mb-1.5 text-xs font-semibold">
      {{ props.title }}
    </h4>
    <slot></slot>
  </section>
</template>
