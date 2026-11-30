<script setup lang="ts">
import { Button } from '@/components/ui/button';

const props = defineProps<{
  currentPage: number;
  label: string;
  pageKey: string;
  totalItems: number;
  totalPages: number;
}>();

const emit = defineEmits<{
  change: [page: number];
}>();
</script>

<template>
  <div
    v-if="props.totalPages > 1"
    :key="props.pageKey"
    class="flex items-center justify-between text-xs text-muted-foreground pt-2"
  >
    <span>
      第 {{ props.currentPage }} / {{ props.totalPages }} 页 · 共
      {{ props.totalItems }} 个{{ props.label }}
    </span>
    <div class="flex gap-2">
      <Button
        variant="outline"
        size="sm"
        class="h-7 text-xs"
        :disabled="props.currentPage <= 1"
        @click="emit('change', props.currentPage - 1)"
      >
        上一页
      </Button>
      <Button
        variant="outline"
        size="sm"
        class="h-7 text-xs"
        :disabled="props.currentPage >= props.totalPages"
        @click="emit('change', props.currentPage + 1)"
      >
        下一页
      </Button>
    </div>
  </div>
</template>
