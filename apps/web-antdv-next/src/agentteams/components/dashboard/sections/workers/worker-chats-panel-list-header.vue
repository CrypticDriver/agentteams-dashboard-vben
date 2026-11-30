<script setup lang="ts">
import { Button } from '@/components/ui/button';
import { RefreshCw } from '@lucide/vue';

const emit = defineEmits<{
  refresh: [];
}>();
</script>

<template>
  <div class="flex items-center justify-between">
    <p class="text-muted-foreground">会话（只读 · Agent 上下文）</p>
    <Button
      variant="ghost"
      size="sm"
      class="h-6 px-2 text-xs"
      @click="emit('refresh')"
    >
      <RefreshCw class="mr-1 h-3 w-3" aria-hidden="true" />
      刷新
    </Button>
  </div>
</template>
