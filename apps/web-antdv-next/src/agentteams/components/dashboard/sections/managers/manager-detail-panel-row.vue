<script setup lang="ts">
const props = defineProps<{
  label: string;
}>();
</script>

<template>
  <div class="flex min-w-0 items-baseline gap-2">
    <span class="w-24 shrink-0 text-xs text-muted-foreground">
      {{ props.label }}
    </span>
    <span class="min-w-0 flex-1 break-words text-xs"><slot></slot></span>
  </div>
</template>
