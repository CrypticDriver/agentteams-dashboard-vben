<script setup lang="ts">
import type { ManagerLogState } from './manager-logs-card';

import { computed, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  RefreshCw,
  Terminal,
} from '@lucide/vue';

import { loadManagerLogs } from './manager-logs-card';

const props = withDefaults(
  defineProps<{
    /** 日志端点需管理员权限（'manage'）；false = 整卡不显。 */
    enabled?: boolean;
    managerName: string;
  }>(),
  { enabled: true },
);

const open = ref(false);
const tick = ref(0);
const state = ref<ManagerLogState>({ kind: 'idle' });

watch(
  [open, () => props.enabled, () => props.managerName, tick],
  (_value, _previous, onCleanup) => {
    if (!open.value || !props.enabled) return;
    let alive = true;
    state.value = { kind: 'loading' };
    void loadManagerLogs(props.managerName).then((next) => {
      if (alive) state.value = next;
    });
    onCleanup(() => {
      alive = false;
    });
  },
  { immediate: true },
);

function reload() {
  open.value = true;
  tick.value += 1;
}

const LOG_PRE_CLASS =
  'max-h-80 min-w-0 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all';

const logText = computed(() =>
  state.value.kind === 'ok' ? state.value.lines.join('\n') : '',
);

const subtitle = computed(() => {
  const current = state.value;
  if (current.kind === 'loading') return '加载中…';
  if (current.kind === 'missing')
    return '容器日志不可用（Manager 尚未起容器或已删除）';
  if (current.kind === 'forbidden') return '无权限查看日志';
  if (current.kind === 'error') return '加载失败';
  if (current.kind === 'ok')
    return `最近 ${current.lines.length} 行（tail 300）`;
  return '点击加载（tail 300）';
});
</script>

<template>
  <section
    v-if="props.enabled"
    class="min-w-0 rounded-lg border"
    aria-label="容器日志"
  >
    <div class="flex min-w-0 items-center gap-1 pr-1.5">
      <button
        type="button"
        :aria-expanded="open"
        class="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 p-2.5 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        @click="open = !open"
      >
        <Terminal
          class="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          <span class="block text-xs font-semibold">容器日志</span>
          <span class="block truncate text-xs text-muted-foreground">
            {{ subtitle }}
          </span>
        </span>
        <ChevronDown
          v-if="open"
          class="size-3.5 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <ChevronRight
          v-else
          class="size-3.5 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      </button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        class="h-11 w-11 shrink-0 p-0"
        aria-label="刷新日志"
        title="刷新"
        @click="reload"
      >
        <RefreshCw class="size-3.5" aria-hidden="true" />
      </Button>
    </div>

    <div v-if="open" class="min-w-0 border-t p-2.5">
      <p
        v-if="state.kind === 'loading' || state.kind === 'idle'"
        class="flex items-center gap-2 text-xs text-muted-foreground"
      >
        <Loader2 class="size-3.5 animate-spin" aria-hidden="true" />
        加载中…
      </p>
      <p
        v-else-if="state.kind === 'missing'"
        class="text-xs text-muted-foreground"
      >
        该 Manager 暂无容器日志（未起容器 / 已删除 / Controller 未提供 Docker
        代理）
      </p>
      <p
        v-else-if="state.kind === 'forbidden'"
        class="text-xs text-destructive"
      >
        无权限查看日志：需要 L1 管理员权限
      </p>
      <div
        v-else-if="state.kind === 'error'"
        class="flex flex-wrap items-center gap-2"
      >
        <Button size="sm" variant="outline" class="h-9 text-xs" @click="reload">
          加载失败 · 重试
        </Button>
        <span class="text-xs text-muted-foreground">{{ state.message }}</span>
      </div>
      <p
        v-else-if="state.lines.length === 0"
        class="text-xs text-muted-foreground"
      >
        （无日志行）
      </p>
      <pre v-else :class="LOG_PRE_CLASS">{{ logText }}</pre>
    </div>
  </section>
</template>
