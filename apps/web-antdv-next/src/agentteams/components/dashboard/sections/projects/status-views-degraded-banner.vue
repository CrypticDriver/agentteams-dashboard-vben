<script setup lang="ts">
import { computed } from 'vue';

import { CircleAlert } from '@lucide/vue';

// ----- Degraded banner (consumes degradedReason from the proxy) -----

const props = defineProps<{
  degraded?: boolean;
  degradedReason?: 'api-not-deployed' | 'controller-error';
  error?: string;
}>();

const message = computed(() =>
  props.degradedReason === 'controller-error'
    ? 'Controller 端点存在但调用失败（可能 MinIO 不可达）'
    : 'Controller 项目 API 不可用（Controller 未升级到含项目 API 的版本）',
);
</script>

<template>
  <div
    v-if="degraded"
    class="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-400 flex items-start gap-2"
  >
    <CircleAlert class="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
    <div>
      <p class="font-medium">项目 API 降级</p>
      <p class="text-xs opacity-80">{{ message }}</p>
      <p v-if="error" class="text-xs opacity-60 mt-1 font-mono">{{ error }}</p>
    </div>
  </div>
</template>
