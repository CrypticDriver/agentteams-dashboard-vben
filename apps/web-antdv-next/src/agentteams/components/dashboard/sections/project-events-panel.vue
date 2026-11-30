<script setup lang="ts">
// Project task-transition event stream panel (controller /events read
// endpoint, merged upstream as PR #1233 — task state transition engine).
//
// Sibling of ProjectTimelinePanel: 时间线 = intervention snapshots
// (history endpoint), 事件流 = every task transition
// (delegate/ack/submit/report_progress/cancel → one event each).
//
// Data plane: cursor pagination (page 1 = oldest, `next_cursor`
// opaque). On open we load every page (max 10 × 200 = 2000 events,
// then a truncation note). While open, a 15 s poll appends from the
// retained tail cursor; `cursor_expired` (50-entry writer cap
// truncated the anchor / legacy snapshot drift) resets the load from
// the beginning. 404 (Controller predates #1233) renders the
// "active after upgrade" placeholder, not an error.
import type { ProjectEvent } from '@/lib/agentteams-projects-api';

import { computed, ref, watch } from 'vue';

import { getProjectEvents } from '@/lib/agentteams-projects-api';
import { isUnsupportedEndpointError, loadErrorMessage } from '@/lib/api-error';
import { Activity, ChevronDown, ChevronRight } from '@lucide/vue';

type LoadState =
  | { events: ProjectEvent[]; kind: 'ok'; truncated: boolean }
  | { kind: 'error'; message: string }
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'not-deployed' };

const props = defineProps<{
  projectId: string;
  teamId?: string;
}>();

const MAX_PAGES = 10;
const PAGE_SIZE = 200;
const POLL_MS = 15_000;

/** "2026-09-18T12:34:56Z" → "09-18 12:34:56" (local time). */
function fmtEventTime(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/**
 * Pure data fetch: page from the beginning until the tail.
 * Never touches component state — the component applies the result inside
 * promise callbacks. `signal.stopped` bails out mid-page.
 */
async function fetchAllProjectEvents(
  projectId: string,
  teamId: string | undefined,
  signal: { stopped: boolean },
): Promise<
  | { events: ProjectEvent[]; kind: 'ok'; truncated: boolean }
  | { kind: 'error'; message: string }
  | { kind: 'not-deployed' }
> {
  let cursor = '';
  const all: ProjectEvent[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    if (signal.stopped) {
      return { kind: 'ok', events: all, truncated: false };
    }
    try {
      const resp = await getProjectEvents(projectId, teamId, {
        limit: PAGE_SIZE,
        ...(cursor ? { cursor } : {}),
      });
      if (signal.stopped) {
        return { kind: 'ok', events: all, truncated: false };
      }
      if (resp.cursor_expired) {
        // Anchor no longer resolvable: reload from the beginning.
        // If that happens a second time, stop (avoid a loop on
        // pathological data).
        if (page > 0) return { kind: 'ok', events: all, truncated: true };
        cursor = '';
        all.length = 0;
        continue;
      }
      all.push(...resp.events);
      if (!resp.next_cursor) {
        return { kind: 'ok', events: all, truncated: false };
      }
      cursor = resp.next_cursor;
    } catch (error: unknown) {
      if (isUnsupportedEndpointError(error)) {
        return { kind: 'not-deployed' };
      }
      return {
        kind: 'error',
        message: loadErrorMessage(error, '事件流加载失败'),
      };
    }
  }
  return { kind: 'ok', events: all, truncated: true };
}

function statusTone(value: string): string {
  if (value === 'completed') return 'text-emerald-600 dark:text-emerald-400';
  if (value === 'in_progress' || value === 'assigned') {
    return 'text-blue-600 dark:text-blue-400';
  }
  if (value === 'cancelled') return 'text-red-600 dark:text-red-400';
  return 'text-muted-foreground';
}

const open = ref(false);
const state = ref<LoadState>({ kind: 'idle' });
let busy = false;

// Lazy load: mark loading synchronously from the event handler (same
// pattern as ProjectTimelinePanel).
function toggle() {
  if (!open.value) state.value = { kind: 'loading' };
  open.value = !open.value;
}

// First load on open + poll while open.
watch(
  [open, () => props.projectId, () => props.teamId],
  (_value, _previous, onCleanup) => {
    if (!open.value) return;
    const signal = { stopped: false };
    const run = () => {
      if (busy) return;
      busy = true;
      fetchAllProjectEvents(props.projectId, props.teamId, signal)
        .then((result) => {
          if (signal.stopped) return;
          if (result.kind === 'ok') {
            state.value = {
              kind: 'ok',
              events: result.events,
              truncated: result.truncated,
            };
          } else if (result.kind === 'not-deployed') {
            state.value = { kind: 'not-deployed' };
          } else {
            state.value = { kind: 'error', message: result.message };
          }
        })
        .catch((error: unknown) => {
          if (signal.stopped) return;
          state.value = {
            kind: 'error',
            message: loadErrorMessage(error, '事件流加载失败'),
          };
        })
        .finally(() => {
          busy = false;
        });
    };
    run();
    const timer = window.setInterval(run, POLL_MS);
    onCleanup(() => {
      signal.stopped = true;
      window.clearInterval(timer);
    });
  },
  { immediate: true },
);

// Newest first (the API pages are oldest first).
const shown = computed(() =>
  state.value.kind === 'ok' ? [...state.value.events].toReversed() : [],
);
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
      <Activity class="h-3.5 w-3.5" aria-hidden="true" />
      <span>事件流</span>
      <span
        v-if="state.kind === 'ok' && shown.length > 0"
        class="rounded-full bg-muted px-1.5 text-xs"
      >
        {{ shown.length }}
      </span>
    </button>
    <div
      v-if="open"
      class="mt-2 space-y-1.5 overflow-y-auto pl-4 text-xs"
      style="max-height: 320px"
    >
      <span v-if="state.kind === 'error'" class="text-muted-foreground">
        {{ state.message }}
      </span>
      <span
        v-else-if="state.kind === 'not-deployed'"
        class="text-muted-foreground"
      >
        事件流端点未部署——Controller 升级到含任务状态转换引擎（上游
        #1233）的版本后这里会聚合
      </span>
      <span
        v-else-if="state.kind === 'ok' && shown.length === 0"
        class="text-muted-foreground"
      >
        暂无转换事件——Agent
        执行任务（delegate/ack/submit/report_progress）后这里会聚合
      </span>
      <template v-else-if="state.kind === 'ok'">
        <div v-if="state.truncated" class="text-amber-600 dark:text-amber-400">
          更早事件超出 2000 条窗口，仅显示最近部分
        </div>
        <div
          v-for="(ev, i) in shown"
          :key="`${ev.seq ?? 'x'}-${ev.ts}-${ev.task_id}-${i}`"
          class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
        >
          <span class="tabular-nums text-muted-foreground">
            {{ fmtEventTime(ev.ts) }}
          </span>
          <span class="font-medium text-foreground">{{ ev.action }}</span>
          <span class="whitespace-nowrap">
            <span :class="`font-medium ${statusTone(ev.from)}`">{{
              ev.from || '—'
            }}</span>
            <span class="text-muted-foreground"> → </span>
            <span :class="`font-medium ${statusTone(ev.to)}`">{{
              ev.to || '—'
            }}</span>
          </span>
          <span v-if="ev.task_id" class="font-mono text-muted-foreground">
            {{ ev.task_id }}
          </span>
          <span v-if="ev.actor" class="text-muted-foreground">
            by {{ (ev.actor.split(':')[0] ?? '').replace(/^@/, '') }}
          </span>
          <span
            v-if="ev.note"
            class="max-w-[420px] truncate text-muted-foreground"
            :title="ev.note"
          >
            {{ ev.note }}
          </span>
        </div>
      </template>
      <span v-else class="text-muted-foreground">加载中…</span>
    </div>
  </div>
</template>
