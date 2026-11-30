<script setup lang="ts">
import { computed, onErrorCaptured, shallowRef } from 'vue';

import { Button } from '@/components/ui/button';
import { AlertTriangle, RefreshCw } from '@lucide/vue';

/**
 * Error boundary isolating a single plugin contribution.
 * A throwing plugin renders this card instead of crashing the host view.
 */

const props = withDefaults(
  defineProps<{
    pluginId: string;
    pluginName?: string;
    /** Visual variant: 'block' for pages/widgets, 'inline' for compact spots. */
    variant?: 'block' | 'inline';
  }>(),
  { pluginName: undefined, variant: 'block' },
);

const hasError = shallowRef(false);
const error = shallowRef<Error | null>(null);

const label = computed(() => props.pluginName || props.pluginId);

/**
 * React 的错误边界只接渲染 / 生命周期 / effect 里的错误，事件回调里抛的错不会让
 * 边界翻到失败态。Vue 的 `onErrorCaptured` 连事件回调也会送过来，这里按来源放行，
 * 保持同样的边界：`info` 开发态是来源名，生产态是带错误码的链接（5 / 6 = 事件回调）。
 */
const EVENT_HANDLER_INFO =
  /^(?:native|component) event handler$|#runtime-[56]$/;

onErrorCaptured((err, _instance, info) => {
  if (EVENT_HANDLER_INFO.test(info)) return;
  hasError.value = true;
  error.value = err instanceof Error ? err : new Error(String(err));
  console.error(`[plugins] 插件 ${props.pluginId} 渲染出错:`, err);
  return false;
});

function retry(): void {
  hasError.value = false;
  error.value = null;
}
</script>

<template>
  <slot v-if="!hasError"></slot>
  <span
    v-else-if="props.variant === 'inline'"
    class="inline-flex items-center gap-1 text-xs text-destructive"
  >
    <AlertTriangle class="w-3 h-3" />
    插件「{{ label }}」加载失败
  </span>
  <div
    v-else
    class="rounded-lg border border-destructive/30 bg-destructive/5 p-4 flex flex-col items-center gap-2"
    :data-plugin-error="props.pluginId"
  >
    <AlertTriangle class="w-6 h-6 text-destructive" />
    <p class="text-sm font-medium">插件「{{ label }}」渲染失败</p>
    <p
      class="text-xs text-muted-foreground font-mono break-all max-w-md text-center"
    >
      {{ error?.message }}
    </p>
    <Button variant="outline" size="sm" @click="retry">
      <RefreshCw class="w-3.5 h-3.5 mr-1" />
      重试
    </Button>
  </div>
</template>
