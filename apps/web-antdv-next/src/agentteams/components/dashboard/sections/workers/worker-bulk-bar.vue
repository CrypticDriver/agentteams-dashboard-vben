<script setup lang="ts">
import type { BulkAction } from './worker-bulk-bar';

import { Button } from '@/components/ui/button';
import { MoonStar, SunMedium, Trash2, XSquare } from '@lucide/vue';

const props = defineProps<{
  count: number;
}>();

const emit = defineEmits<{
  clear: [];
  trigger: [action: BulkAction];
}>();
</script>

<template>
  <Transition name="worker-bulk-bar">
    <div
      v-if="props.count > 0"
      class="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 glass-card px-4 py-3 rounded-xl border border-border shadow-lg flex items-center gap-3"
    >
      <span class="text-sm font-medium">已选择 {{ count }} 个 Worker</span>
      <Button
        variant="ghost"
        size="sm"
        class="h-7 text-xs"
        @click="emit('trigger', 'wake')"
      >
        <SunMedium class="w-3 h-3 mr-1" aria-hidden="true" />
        批量唤醒
      </Button>
      <Button
        variant="ghost"
        size="sm"
        class="h-7 text-xs"
        @click="emit('trigger', 'sleep')"
      >
        <MoonStar class="w-3 h-3 mr-1" aria-hidden="true" />
        批量休眠
      </Button>
      <Button
        variant="ghost"
        size="sm"
        class="h-7 text-xs text-destructive hover:text-destructive"
        @click="emit('trigger', 'delete')"
      >
        <Trash2 class="w-3 h-3 mr-1" aria-hidden="true" />
        批量删除
      </Button>
      <Button
        variant="ghost"
        size="sm"
        class="h-7 text-xs"
        @click="emit('clear')"
      >
        <XSquare class="w-3 h-3 mr-1" aria-hidden="true" />
        取消选择
      </Button>
    </div>
  </Transition>
</template>

<style scoped>
.worker-bulk-bar-enter-active,
.worker-bulk-bar-leave-active {
  transition:
    opacity 0.3s ease-out,
    transform 0.3s ease-out;
}

.worker-bulk-bar-enter-from,
.worker-bulk-bar-leave-to {
  opacity: 0;
  transform: translateY(20px);
}
</style>
