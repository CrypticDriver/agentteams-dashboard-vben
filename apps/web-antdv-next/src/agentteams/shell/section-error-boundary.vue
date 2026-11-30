<script setup lang="ts">
import { onErrorCaptured, ref } from 'vue';

import { Button } from '@/components/ui/button';
import { AlertTriangle, RefreshCw } from '@lucide/vue';

const props = defineProps<{ sectionName?: string }>();

const CHUNK_HEAL_KEY = 'agentteams-chunk-heal';

// A lazy section chunk that no longer exists on the server means the tab is
// running a stale build (dashboard was redeployed underneath it). A full
// reload fetches the new build manifest — retrying in place never can.
function isChunkLoadError(error: Error): boolean {
  if (error.name === 'ChunkLoadError') return true;
  const message = error.message || '';
  return (
    /Failed to fetch dynamically imported module/i.test(message) ||
    /Loading (?:chunk|CSS chunk) \S+ failed/i.test(message) ||
    /error loading dynamically imported module/i.test(message)
  );
}

const error = ref<Error | null>(null);

onErrorCaptured((captured) => {
  const caught =
    captured instanceof Error ? captured : new Error(String(captured));
  console.error(
    `[SectionErrorBoundary] ${props.sectionName || 'Unknown'} crashed:`,
    caught,
  );
  if (typeof window !== 'undefined' && isChunkLoadError(caught)) {
    // Self-heal once per session; if the reload does not fix it (e.g. the
    // server really is down), fall through to the manual retry UI.
    try {
      if (!sessionStorage.getItem(CHUNK_HEAL_KEY)) {
        sessionStorage.setItem(CHUNK_HEAL_KEY, '1');
        setTimeout(() => window.location.reload(), 1500);
      }
    } catch {
      /* sessionStorage unavailable — leave manual retry */
    }
  }
  error.value = caught;
  return false;
});

// 出错时子树已卸载，清掉错误即重新挂载。
function handleRetry() {
  error.value = null;
}
</script>

<template>
  <div
    v-if="error"
    class="flex flex-col items-center justify-center px-4 py-16"
  >
    <div
      class="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/10"
    >
      <AlertTriangle class="h-7 w-7 text-amber-500" />
    </div>
    <p class="mb-1 text-lg font-medium">该模块遇到了问题</p>
    <p class="text-muted-foreground mb-6 max-w-md text-center text-sm">
      {{ props.sectionName ? `"${props.sectionName}" ` : '' }}渲染时发生错误
    </p>
    <p
      v-if="error.message"
      class="text-muted-foreground mb-4 max-w-md text-center font-mono text-xs break-all"
    >
      {{ error.message }}
    </p>
    <Button variant="outline" size="sm" @click="handleRetry">
      <RefreshCw class="mr-1.5 h-4 w-4" />
      重试
    </Button>
  </div>
  <slot v-else></slot>
</template>
