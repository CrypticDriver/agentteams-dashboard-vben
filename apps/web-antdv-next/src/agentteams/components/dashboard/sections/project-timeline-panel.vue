<script setup lang="ts">
// Project intervention timeline panel (controller history read endpoint).
// Lists the pre-intervention meta snapshots newest-first; clicking one
// fetches the raw snapshot and shows the key audit fields.
import type { ProjectHistorySnapshotDetail } from '@/lib/agentteams-projects-api';

import { computed, ref, watch } from 'vue';

import {
  getProjectHistory,
  getProjectHistorySnapshot,
} from '@/lib/agentteams-projects-api';
import { loadErrorMessage } from '@/lib/api-error';
import { formatNanoTimestamp } from '@/lib/format-timestamp';
import { ChevronDown, ChevronRight, ScrollText } from '@lucide/vue';

type State =
  | { kind: 'error'; message: string }
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ok'; snapshots: { timestamp: string }[] };

const props = defineProps<{
  projectId: string;
  teamId?: string;
}>();

const open = ref(false);
const state = ref<State>({ kind: 'idle' });
const detail = ref<null | ProjectHistorySnapshotDetail>(null);

function toggle() {
  if (open.value) {
    open.value = false;
  } else {
    // Lazy load: mark loading synchronously from the event handler
    // (not inside the watcher), then let the watcher run the fetch.
    state.value = { kind: 'loading' };
    open.value = true;
  }
}

watch(
  [open, () => props.projectId, () => props.teamId],
  (_value, _previous, onCleanup) => {
    if (!open.value) return;
    const controller = new AbortController();
    getProjectHistory(props.projectId, props.teamId, controller.signal)
      .then((resp) => {
        state.value = { kind: 'ok', snapshots: resp.snapshots };
      })
      .catch((error: unknown) => {
        // Aborted (panel closed / component unmounted) — nothing to show.
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        state.value = {
          kind: 'error',
          // 404 = Controller 尚无该端点（未升级）→ 与检查点面板同款占位文案
          message: loadErrorMessage(error, '时间线加载失败'),
        };
      });
    onCleanup(() => {
      controller.abort();
    });
  },
  { immediate: true },
);

function openDetail(ts: string) {
  getProjectHistorySnapshot(props.projectId, ts, props.teamId)
    .then((raw) => {
      detail.value = raw;
    })
    .catch(() => {
      detail.value = null;
    });
}

const rows = computed<[string, unknown][]>(() => {
  const d = detail.value;
  if (!d) return [];
  const all: [string, unknown][] = [
    ['状态', d.status],
    ['标题', d.title],
    ['操作人', d.updated_by],
    ['操作时间', d.updated_at],
    ['暂停原因', d.pause_reason],
  ];
  return all.filter(
    ([, value]) => value !== undefined && value !== null && value !== '',
  );
});
</script>

<template>
  <div class="mt-3 rounded-md border p-3">
    <button
      type="button"
      class="flex w-full items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      @click="toggle"
    >
      <ChevronDown v-if="open" class="h-3.5 w-3.5" aria-hidden="true" />
      <ChevronRight v-else class="h-3.5 w-3.5" aria-hidden="true" />
      <ScrollText class="h-3.5 w-3.5" aria-hidden="true" />
      <span>时间线</span>
      <span
        v-if="state.kind === 'ok' && state.snapshots.length > 0"
        class="rounded-full bg-muted px-1.5 text-xs"
      >
        {{ state.snapshots.length }}
      </span>
    </button>
    <div v-if="open" class="mt-2 space-y-1 pl-4 text-xs">
      <span v-if="state.kind === 'error'" class="text-muted-foreground">
        {{ state.message }}
      </span>
      <span
        v-else-if="state.kind === 'ok' && state.snapshots.length === 0"
        class="text-muted-foreground"
      >
        暂无干预记录
      </span>
      <template v-else-if="state.kind === 'ok'">
        <button
          v-for="s in state.snapshots"
          :key="s.timestamp"
          type="button"
          class="flex w-full items-center gap-2 text-left text-muted-foreground hover:text-foreground"
          @click="openDetail(s.timestamp)"
        >
          <span
            class="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-muted-foreground/40"
          ></span>
          <span>{{ formatNanoTimestamp(s.timestamp) }}</span>
        </button>
      </template>
      <span v-else class="text-muted-foreground">加载中…</span>
    </div>
    <div v-if="detail" class="mt-2 space-y-1 rounded bg-muted/50 p-2 text-xs">
      <div v-for="[label, value] in rows" :key="label">
        <span class="text-muted-foreground">{{ label }}：</span>
        <span>{{ String(value) }}</span>
      </div>
      <div v-if="Array.isArray(detail.tasks)">
        <span class="text-muted-foreground">任务数：</span>
        <span>{{ detail.tasks.length }}</span>
      </div>
      <button
        type="button"
        class="text-muted-foreground underline"
        @click="detail = null"
      >
        收起
      </button>
    </div>
  </div>
</template>
