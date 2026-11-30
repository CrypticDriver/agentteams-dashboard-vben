<script setup lang="ts">
// 原版 `theme-tab.tsx` 里的 `ThemeCard`。`icon` 属性改为同名插槽。
import { Badge } from '@/components/ui/badge';

withDefaults(
  defineProps<{
    active: boolean;
    badges?: string[];
    disabled?: boolean;
    label: string;
  }>(),
  { badges: () => [], disabled: false },
);

const emit = defineEmits<{ click: [] }>();
</script>

<template>
  <button
    :disabled="disabled"
    :class="`rounded-lg border p-3 text-left text-sm transition-colors flex flex-col gap-1.5 ${
      active
        ? 'border-primary bg-primary/5 ring-1 ring-primary'
        : 'border-border hover:border-primary/50'
    } disabled:opacity-50 disabled:cursor-not-allowed`"
    @click="emit('click')"
  >
    <span class="flex items-center gap-1.5">
      <slot name="icon"></slot>
      <span class="truncate">{{ label }}</span>
    </span>
    <span v-if="badges.length > 0" class="flex gap-1">
      <Badge
        v-for="b in badges"
        :key="b"
        variant="secondary"
        class="text-xs px-1 h-4"
      >
        {{ b }}
      </Badge>
    </span>
  </button>
</template>
