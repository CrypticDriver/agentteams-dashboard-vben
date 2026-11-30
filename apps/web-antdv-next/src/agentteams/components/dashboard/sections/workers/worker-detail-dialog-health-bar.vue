<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  label: string;
  value: number;
}>();

const color = computed(() => {
  if (props.value >= 80) return 'bg-emerald-500';
  if (props.value >= 60) return 'bg-green-500';
  if (props.value >= 40) return 'bg-amber-500';
  return 'bg-red-500';
});
</script>

<template>
  <div class="flex items-center gap-2">
    <span class="text-xs text-muted-foreground w-10">{{ props.label }}</span>
    <div class="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
      <div
        :class="`h-full rounded-full transition-all duration-500 ${color}`"
        :style="{ width: `${props.value}%` }"
      ></div>
    </div>
    <span class="text-xs font-mono w-6 text-right">{{ props.value }}</span>
  </div>
</template>
