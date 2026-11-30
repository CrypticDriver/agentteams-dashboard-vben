<script setup lang="ts">
import CopyButton from '@/components/dashboard/copy-button.vue';

const props = defineProps<{
  copy?: string;
  label: string;
  value: string;
}>();
</script>

<template>
  <div class="flex justify-between py-1 border-b border-border/50">
    <span class="text-muted-foreground">{{ props.label }}</span>
    <div v-if="props.copy" class="flex items-center gap-1 min-w-0 max-w-[60%]">
      <span class="font-mono text-xs truncate">{{ props.value }}</span>
      <CopyButton :text="props.copy" />
    </div>
    <span v-else class="font-mono text-xs max-w-[60%] text-right break-all">
      {{ props.value }}
    </span>
  </div>
</template>
