<script setup lang="ts">
import type { Component } from 'vue';

import { Button } from '@/components/ui/button';

/** 原版 ChatRoomHeader.tsx 里的文件内子组件 `ContextChip`（`onClick` 是 `click` 事件）。 */
defineProps<{
  active: boolean;
  count?: number;
  icon: Component;
  label: string;
}>();

const emit = defineEmits<{ click: [] }>();
</script>

<template>
  <Button
    :variant="active ? 'secondary' : 'ghost'"
    size="sm"
    class="h-8 gap-1.5 px-2 text-sm max-sm:gap-1 max-sm:px-1.5"
    :title="`${active ? '隐藏' : '显示'}${label}`"
    :aria-label="`${active ? '隐藏' : '显示'}${label}`"
    :aria-pressed="active"
    @click="emit('click')"
  >
    <component :is="icon" class="h-4 w-4" aria-hidden="true" />
    <span class="hidden max-sm:inline lg:inline">{{ label }}</span>
    <span
      v-if="typeof count === 'number' && count > 0"
      class="hidden font-mono sm:inline"
    >
      {{ count }}
    </span>
  </Button>
</template>
