<script setup lang="ts">
const props = defineProps<{
  label: string;
}>();
</script>

<template>
  <div class="flex items-start justify-between gap-3">
    <span class="shrink-0 text-xs text-muted-foreground">{{
      props.label
    }}</span>
    <span class="min-w-0 break-all text-right text-xs"><slot></slot></span>
  </div>
</template>
