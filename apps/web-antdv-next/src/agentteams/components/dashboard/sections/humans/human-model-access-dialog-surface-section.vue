<script setup lang="ts">
const props = defineProps<{
  hint?: string;
  title: string;
}>();
</script>

<template>
  <div class="space-y-1.5 rounded-md border border-border/70 p-2.5">
    <div class="flex flex-wrap items-baseline gap-2">
      <span class="text-xs font-semibold">{{ props.title }}</span>
      <span v-if="props.hint" class="text-xs text-muted-foreground">
        {{ props.hint }}
      </span>
    </div>
    <slot></slot>
  </div>
</template>
