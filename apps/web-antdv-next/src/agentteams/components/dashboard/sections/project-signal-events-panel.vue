<script setup lang="ts">
// Project signal-event panel (controller /signal-events read endpoint, merged
// upstream as PR #1433 — the browser read surface for SIG-* events).
//
// Sibling of ProjectEventsPanel: 事件流 = task state transitions
// (delegate/ack/submit/…), 信号 = the protocol signal feed (SIG-* markers
// written by controller control endpoints and TeamHarness task/loop
// emitters). The 11-field contract has no project_id, so the controller
// attributes events by `ref` / task meta — the frontend always scopes by
// (team, project id).
//
// Data plane: cursor pagination (oldest first). On open we load one page
// (50 events, newest tail shown first) and poll the first page while open;
// `next_cursor` drives the "load more" button for older events. 404
// (Controller predates #1433) renders the "active after upgrade"
// placeholder, not an error.
import type { ProjectSignalEvent } from '@/lib/agentteams-projects-api';

import { computed, ref, watch } from 'vue';

import { getProjectSignalEvents } from '@/lib/agentteams-projects-api';
import { isUnsupportedEndpointError, loadErrorMessage } from '@/lib/api-error';
import { ChevronDown, ChevronRight, Radio } from '@lucide/vue';

type LoadState =
  | {
      events: ProjectSignalEvent[];
      kind: 'ok';
      nextCursor: string;
    }
  | { kind: 'error'; message: string }
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'not-deployed' };

const props = defineProps<{
  projectId: string;
  teamId?: string;
}>();

const PAGE_SIZE = 50;
const POLL_MS = 15_000;

/** "2026-09-18T12:34:56Z" → "09-18 12:34:56" (local time). */
function fmtEventTime(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Merge pages by event_id, newest last, then reverse for display. */
function mergeEvents(
  current: ProjectSignalEvent[],
  incoming: ProjectSignalEvent[],
): ProjectSignalEvent[] {
  const seen = new Set(current.map((ev) => ev.event_id));
  const merged = [...current];
  for (const ev of incoming) {
    if (seen.has(ev.event_id)) continue;
    seen.add(ev.event_id);
    merged.push(ev);
  }
  return merged.toSorted((a, b) =>
    a.occurred_at === b.occurred_at
      ? a.event_id.localeCompare(b.event_id)
      : a.occurred_at.localeCompare(b.occurred_at),
  );
}

function payloadEntries(payload?: Record<string, unknown>) {
  if (!payload) return [];
  return Object.entries(payload).filter(
    ([, v]) => v !== null && v !== undefined && v !== '',
  );
}

function payloadText(payload?: Record<string, unknown>): string {
  return payloadEntries(payload)
    .map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join(' ');
}

function loopText(event: ProjectSignalEvent): string {
  return typeof event.iteration_index === 'number'
    ? `#${event.iteration_index}`
    : (event.loop_id ?? '');
}

const open = ref(false);
const state = ref<LoadState>({ kind: 'idle' });
let busy = false;

function toggle() {
  if (!open.value) state.value = { kind: 'loading' };
  open.value = !open.value;
}

// First load on open + poll the latest page while open. The retained
// events are merged by event_id so a poll never duplicates entries.
watch(
  [open, () => props.projectId, () => props.teamId],
  (_value, _previous, onCleanup) => {
    if (!open.value) return;
    let stopped = false;
    const run = () => {
      if (busy) return;
      busy = true;
      getProjectSignalEvents(props.projectId, props.teamId, {
        limit: PAGE_SIZE,
      })
        .then((resp) => {
          if (stopped) return;
          const prev = state.value;
          const current = prev.kind === 'ok' ? prev.events : [];
          state.value = {
            kind: 'ok',
            events: mergeEvents(current, resp.events),
            // Keep the older anchor when a "load more" page was fetched:
            // a fresh first page always carries the newest tail cursor.
            nextCursor:
              prev.kind === 'ok' && prev.nextCursor
                ? prev.nextCursor
                : (resp.next_cursor ?? ''),
          };
        })
        .catch((error: unknown) => {
          if (stopped) return;
          state.value = isUnsupportedEndpointError(error)
            ? { kind: 'not-deployed' }
            : {
                kind: 'error',
                message: loadErrorMessage(error, '信号加载失败'),
              };
        })
        .finally(() => {
          busy = false;
        });
    };
    run();
    const timer = window.setInterval(run, POLL_MS);
    onCleanup(() => {
      stopped = true;
      window.clearInterval(timer);
    });
  },
  { immediate: true },
);

function loadMore() {
  const snapshot = state.value;
  if (snapshot.kind !== 'ok' || !snapshot.nextCursor || busy) return;
  busy = true;
  getProjectSignalEvents(props.projectId, props.teamId, {
    limit: PAGE_SIZE,
    cursor: snapshot.nextCursor,
  })
    .then((resp) => {
      const prev = state.value;
      if (prev.kind !== 'ok') return;
      state.value = {
        kind: 'ok',
        events: mergeEvents(prev.events, resp.events),
        nextCursor: resp.next_cursor ?? '',
      };
    })
    .catch((error: unknown) => {
      if (state.value.kind === 'ok') return;
      state.value = {
        kind: 'error',
        message: loadErrorMessage(error, '信号加载失败'),
      };
    })
    .finally(() => {
      busy = false;
    });
}

const shown = computed(() =>
  state.value.kind === 'ok' ? [...state.value.events].toReversed() : [],
);
const hasMore = computed(
  () => state.value.kind === 'ok' && Boolean(state.value.nextCursor),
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
      <Radio class="h-3.5 w-3.5" aria-hidden="true" />
      <span>信号</span>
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
        信号端点未部署——Controller 升级到含 signal-event 读端（上游
        #1433）的版本后这里会聚合
      </span>
      <span
        v-else-if="state.kind === 'ok' && shown.length === 0"
        class="text-muted-foreground"
      >
        暂无信号——出现暂停/恢复/升级/超时等协议事件后这里会聚合
      </span>
      <template v-else-if="state.kind === 'ok'">
        <div
          v-for="event in shown"
          :key="event.event_id"
          class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
        >
          <span class="tabular-nums text-muted-foreground">
            {{ fmtEventTime(event.occurred_at) }}
          </span>
          <span class="font-medium text-foreground">{{
            event.event_type
          }}</span>
          <span
            v-if="event.is_signal"
            class="rounded bg-violet-500/15 px-1 text-xs text-violet-700 dark:text-violet-300"
          >
            信号
          </span>
          <span v-if="event.task_id" class="font-mono text-muted-foreground">
            {{ event.task_id }}
          </span>
          <span v-if="loopText(event)" class="text-muted-foreground">
            loop {{ loopText(event) }}
          </span>
          <span v-if="event.source_event?.origin" class="text-muted-foreground">
            {{ event.source_event.origin }}
          </span>
          <span
            v-if="payloadEntries(event.payload).length > 0"
            class="max-w-[320px] truncate text-muted-foreground"
            :title="JSON.stringify(event.payload)"
          >
            {{ payloadText(event.payload) }}
          </span>
        </div>
        <button
          v-if="hasMore"
          type="button"
          class="mt-1 text-xs text-sky-600 hover:underline dark:text-sky-400"
          @click="loadMore"
        >
          加载更早的信号
        </button>
      </template>
      <span v-else class="text-muted-foreground">加载中…</span>
    </div>
  </div>
</template>
