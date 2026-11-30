<script setup lang="ts">
const props = defineProps<{
  label: string;
  value: string;
}>();
</script>

<template>
  <div class="flex items-baseline gap-2">
    <span class="w-20 shrink-0 text-xs text-muted-foreground">
      {{ props.label }}
    </span>
    <span class="min-w-0 flex-1 truncate text-xs" :title="props.value">
      {{ props.value }}
    </span>
  </div>
</template>
