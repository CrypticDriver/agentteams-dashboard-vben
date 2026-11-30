<script setup lang="ts">
import { Button } from '@/components/ui/button';
import { Lock, LogIn } from '@lucide/vue';

const props = defineProps<{ isLoggedIn: boolean }>();

const emit = defineEmits<{ loginClick: [] }>();
</script>

<template>
  <div
    v-if="!props.isLoggedIn"
    class="matrix-status-banner-enter bg-amber-500/10 border border-amber-500/20 rounded-lg p-2.5 flex items-center gap-2"
  >
    <Lock class="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
    <p class="text-xs text-amber-600 dark:text-amber-400 flex-1">
      对话连接已断开，重新连接后即可继续与 Agent 协作。
    </p>
    <Button
      variant="outline"
      size="sm"
      class="h-6 text-xs border-amber-500/30 text-amber-600 dark:text-amber-400"
      @click="emit('loginClick')"
    >
      <LogIn class="w-3 h-3 mr-1" aria-hidden="true" />
      重新连接
    </Button>
  </div>
</template>

<style scoped>
.matrix-status-banner-enter {
  animation: matrix-status-banner-enter 0.3s ease-out both;
}

@keyframes matrix-status-banner-enter {
  from {
    opacity: 0;
    transform: translateY(-10px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>
