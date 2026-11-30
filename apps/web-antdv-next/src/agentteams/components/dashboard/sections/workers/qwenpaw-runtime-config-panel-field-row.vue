<script setup lang="ts">
const props = defineProps<{ hint?: string; label: string }>();
</script>

<template>
  <div
    class="flex flex-col gap-1.5 border-b border-border/40 py-2.5 last:border-0 sm:flex-row sm:items-center sm:gap-3"
  >
    <div class="min-w-0 flex-1">
      <p class="text-xs font-medium">{{ props.label }}</p>
      <p v-if="props.hint" class="text-xs text-muted-foreground">
        {{ props.hint }}
      </p>
    </div>
    <div class="flex shrink-0 items-center gap-2"><slot></slot></div>
  </div>
</template>
