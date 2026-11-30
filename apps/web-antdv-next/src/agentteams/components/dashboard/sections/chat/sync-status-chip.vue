<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { syncStatusOf, useSyncDiagnostics } from '@/lib/matrix-sync-buffer';

function agoLabel(ts: number, now: number): string {
  if (!ts) return '—';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return `${s}s 前`;
  if (s < 3600) return `${Math.floor(s / 60)}min 前`;
  return `${Math.floor(s / 3600)}h 前`;
}

/**
 * Live /sync health chip for the chat header.
 *
 * This is the D1 diagnostic surface: when chat "doesn't update", the chip
 * tells you *which* layer is broken —
 *  - `实时`   = /sync batches arriving (server + connection healthy);
 *  - `延迟`   = batches completed but > 45s ago (loop stalled / slow net);
 *  - `断开`   = consecutive /sync failures (auth, homeserver, network) with
 *               the last error in the tooltip;
 *  - `连接中` = no batch yet since page load.
 * The logged-in account itself is visible in the ChatAuthBadge next door —
 * together they answer "is the dashboard even logged in as the account that
 * is a member of these rooms?".
 */
const d = useSyncDiagnostics();
const now = ref(Date.now());

let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now();
  }, 5000);
});
onBeforeUnmount(() => {
  clearInterval(timer);
});

const status = computed(() => syncStatusOf(d.value, now.value));
const dot = computed(() => {
  switch (status.value) {
    case 'error': {
      return 'bg-red-500';
    }
    case 'live': {
      return 'bg-emerald-500';
    }
    case 'stale': {
      return 'bg-amber-500';
    }
    default: {
      return 'bg-muted-foreground/40';
    }
  }
});
const label = computed(() => {
  switch (status.value) {
    case 'error': {
      return '断开';
    }
    case 'live': {
      return '实时';
    }
    case 'stale': {
      return '延迟';
    }
    default: {
      return '连接中';
    }
  }
});

const title = computed(() =>
  [
    `最后同步：${agoLabel(d.value.lastSyncAt, now.value)}`,
    `最后事件：${agoLabel(d.value.lastEventTs, now.value)}`,
    d.value.error
      ? `错误：${d.value.error}（连续 ${d.value.failCount} 次）`
      : '错误：无',
  ].join('\n'),
);
</script>

<template>
  <span
    class="flex items-center gap-1.5 h-7 px-2 rounded-md border border-border text-xs text-muted-foreground select-none"
    :title="title"
  >
    <span class="w-1.5 h-1.5 rounded-full" :class="dot"></span>
    {{ label }}
  </span>
</template>
