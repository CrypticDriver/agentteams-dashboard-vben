<script setup lang="ts">
const props = defineProps<{
  label: string;
}>();
</script>

<template>
  <div class="flex justify-between gap-3 py-1 border-b border-border/50">
    <span class="text-muted-foreground shrink-0">{{ props.label }}</span>
    <span class="min-w-0 max-w-[65%] text-right font-mono text-xs break-all">
      <slot></slot>
    </span>
  </div>
</template>
