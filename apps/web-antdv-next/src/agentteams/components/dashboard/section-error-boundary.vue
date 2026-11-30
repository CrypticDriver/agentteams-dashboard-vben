<script setup lang="ts">
import { ErrorCodes, onErrorCaptured, shallowRef } from 'vue';

import { Button } from '@/components/ui/button';
import { AlertTriangle, RefreshCw } from '@lucide/vue';

const props = defineProps<{
  sectionName?: string;
}>();

const CHUNK_HEAL_KEY = 'agentteams-chunk-heal';

/**
 * Lazy-section chunks are content-addressed per build, so after a redeploy an
 * already-open page requests .next chunks that the new container (or CDN
 * cache) no longer serves. One automatic reload picks up the fresh page and
 * its chunks; the sessionStorage guard caps self-heal at one attempt per
 * browser session so a genuinely broken deployment degrades to the error
 * card instead of an infinite refresh loop.
 */
function isChunkLoadError(error: Error | null): boolean {
  if (!error) return false;
  return (
    error.name === 'ChunkLoadError' ||
    /Failed to fetch dynamically imported module/i.test(error.message) ||
    /Loading (?:chunk|CSS chunk) \S+ failed/i.test(error.message) ||
    /error loading dynamically imported module/i.test(error.message)
  );
}

// React 的错误边界不接事件处理函数里抛出的错误，而 onErrorCaptured 会一并送来；
// 按 info（开发态是说明文字，生产态是带错误码的链接）把这一类放行，让它继续往上冒。
const EVENT_HANDLER_INFO = new Set([
  `https://vuejs.org/error-reference/#runtime-${ErrorCodes.COMPONENT_EVENT_HANDLER}`,
  `https://vuejs.org/error-reference/#runtime-${ErrorCodes.NATIVE_EVENT_HANDLER}`,
  'component event handler',
  'native event handler',
]);

const hasError = shallowRef(false);
const error = shallowRef<Error | null>(null);
let healScheduled = false;

function scheduleHeal(caught: Error): void {
  if (healScheduled) return;
  if (typeof window === 'undefined') return;
  if (!isChunkLoadError(caught)) return;
  if (window.sessionStorage.getItem(CHUNK_HEAL_KEY)) return;
  healScheduled = true;
  window.sessionStorage.setItem(CHUNK_HEAL_KEY, '1');
  window.setTimeout(() => window.location.reload(), 1500);
}

onErrorCaptured((caught, _instance, info) => {
  if (EVENT_HANDLER_INFO.has(info)) return;
  hasError.value = true;
  error.value = caught;
  scheduleHeal(caught);
  return false;
});

function handleRetry(): void {
  hasError.value = false;
  error.value = null;
}
</script>

<template>
  <div
    v-if="hasError"
    class="flex flex-col items-center justify-center py-16 px-4"
  >
    <div
      class="w-14 h-14 rounded-full bg-amber-500/10 flex items-center justify-center mb-4"
    >
      <AlertTriangle class="w-7 h-7 text-amber-500" aria-hidden="true" />
    </div>
    <p class="text-lg font-medium mb-1">该模块遇到了问题</p>
    <p class="text-sm text-muted-foreground mb-6 text-center max-w-md">
      {{ props.sectionName ? `"${props.sectionName}" ` : '' }}渲染时发生错误
    </p>
    <p
      class="text-xs text-muted-foreground font-mono mb-4 max-w-md text-center break-all"
    >
      {{ error?.message }}
    </p>
    <Button variant="outline" size="sm" @click="handleRetry">
      <RefreshCw class="w-4 h-4 mr-1.5" aria-hidden="true" />
      重试
    </Button>
  </div>
  <slot v-else></slot>
</template>
