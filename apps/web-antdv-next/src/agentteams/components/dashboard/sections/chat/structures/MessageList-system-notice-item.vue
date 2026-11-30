<script setup lang="ts">
import type { ChatSystemNotice } from './MessageList';

import { computed, ref, watch } from 'vue';

import { AlertTriangle, RotateCcw, X } from '@lucide/vue';

/**
 * 原版 MessageList.tsx 里的文件内子组件 `SystemNoticeItem`
 * （`onRetry` / `onDismiss` 是 `retry(notice)` / `dismiss(notice)` 事件）。
 */
const props = defineProps<{ notice: ChatSystemNotice }>();

const emit = defineEmits<{
  dismiss: [notice: ChatSystemNotice];
  retry: [notice: ChatSystemNotice];
}>();

// 原版 `useState(() => …)`：只在创建时取一次初值，notice 换了也不重置（照留）。
const leftMs = ref(
  props.notice.autoRetry && props.notice.retryAfterMs
    ? props.notice.retryAfterMs
    : 0,
);

// f4-2: notice 对象来自 useOutboundMessages 的状态数组，身份稳定。原版为了不让
// 倒计时被父级重渲染反复重置，用 ref 固定最新的 onRetry、effect 的 deps 收敛到
// [notice]；这里 emit 天然取最新监听器，watcher 只盯 notice 的对象身份即可。
// immediate：原版 effect 在挂载后首次执行，这里在 setup 里执行，起点早一个挂载的
// 时间（毫秒级），对 250ms 粒度的倒计时没有可见差别。
watch(
  () => props.notice,
  (notice, _previous, onCleanup) => {
    if (!notice.autoRetry || !notice.retryAfterMs) return;
    const retryAfterMs = notice.retryAfterMs;
    const start = Date.now();
    const timer = setInterval(() => {
      const remaining = retryAfterMs - (Date.now() - start);
      if (remaining <= 0) {
        clearInterval(timer);
        emit('retry', notice);
        return;
      }
      leftMs.value = remaining;
    }, 250);
    onCleanup(() => clearInterval(timer));
  },
  { immediate: true },
);

const seconds = computed(() => Math.max(1, Math.ceil(leftMs.value / 1000)));
</script>

<template>
  <div class="flex items-center justify-center px-4 py-1.5">
    <div
      :class="`flex items-center gap-2 max-w-[92%] rounded-lg border px-3 py-1.5 text-xs ${
        notice.kind === 'rate-limited'
          ? 'border-amber-500/40 bg-amber-500/10 text-amber-700'
          : 'border-red-500/40 bg-red-500/10 text-red-600'
      }`"
    >
      <AlertTriangle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span class="truncate">{{ notice.message }}</span>
      <span
        v-if="notice.kind === 'rate-limited' && notice.autoRetry"
        class="shrink-0 font-mono opacity-80"
      >
        {{ seconds }}s
      </span>
      <button
        class="shrink-0 inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-foreground/10 transition-colors"
        title="重新发送"
        @click="emit('retry', notice)"
      >
        <RotateCcw class="w-3 h-3" aria-hidden="true" />
        重试
      </button>
      <button
        class="shrink-0 rounded p-0.5 hover:bg-foreground/10 transition-colors"
        title="关闭"
        @click="emit('dismiss', notice)"
      >
        <X class="w-3 h-3" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>
