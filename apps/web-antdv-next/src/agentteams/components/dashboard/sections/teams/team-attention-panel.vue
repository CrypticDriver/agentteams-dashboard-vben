<script setup lang="ts">
// Team attention inbox panel (controller /teams/{name}/attention read
// endpoint, merged upstream as PR #1503).
//
// Sibling of ProjectAttentionPanel, one level up: every project of the team,
// then every graph task of every project. The worker records in-flight human
// requests (approval / decision / escalation) into each task meta's
// `attention` list; the human answer still goes to the task's Matrix room, so
// this panel is read-only.
//
// Data plane: one GET on open plus a 15 s poll; 404 (Controller predates
// #1503) renders the "active after upgrade" placeholder, not an error. The
// row carries `overdue`, resolved by the controller's clock, so no local
// deadline comparison is needed here.
import type { TeamAttentionResponse } from '@/lib/agentteams-api';

import { computed, ref, watch } from 'vue';

import { agentteamsApi } from '@/lib/agentteams-api';
import { isUnsupportedEndpointError, loadErrorMessage } from '@/lib/api-error';
import { AlertTriangle, ChevronDown, ChevronRight, Inbox } from '@lucide/vue';

import AttentionRow from './team-attention-panel-attention-row.vue';

type LoadState =
  | { data: TeamAttentionResponse; kind: 'ok' }
  | { kind: 'error'; message: string }
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'not-deployed' };

const props = withDefaults(
  defineProps<{
    defaultOpen?: boolean;
    teamName: string;
  }>(),
  { defaultOpen: false },
);

const POLL_MS = 15_000;

const open = ref(props.defaultOpen);
const state = ref<LoadState>({ kind: 'idle' });

function toggle() {
  if (!open.value) state.value = { kind: 'loading' };
  open.value = !open.value;
}

watch(
  [open, () => props.teamName],
  (_value, _previous, onCleanup) => {
    if (!open.value) return;
    let stopped = false;
    let inflight = false;
    const run = () => {
      if (inflight) return;
      inflight = true;
      agentteamsApi
        .getTeamAttention(props.teamName)
        .then((data) => {
          if (stopped) return;
          state.value = { kind: 'ok', data };
        })
        .catch((error: unknown) => {
          if (stopped) return;
          state.value = isUnsupportedEndpointError(error)
            ? { kind: 'not-deployed' }
            : {
                kind: 'error',
                message: loadErrorMessage(error, '团队待决策加载失败'),
              };
        })
        .finally(() => {
          inflight = false;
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

const items = computed(() =>
  state.value.kind === 'ok' ? state.value.data.items : [],
);
const unresolved = computed(() => items.value.filter((it) => !it.resolved));
const overdue = computed(() =>
  items.value.filter((it) => it.overdue && !it.resolved),
);
const count = computed(() => unresolved.value.length);
const truncated = computed(
  () => state.value.kind === 'ok' && state.value.data.truncated,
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
      <Inbox class="h-3.5 w-3.5" aria-hidden="true" />
      <span>团队待决策</span>
      <span
        v-if="count > 0"
        class="rounded-full bg-sky-500/15 px-1.5 text-xs text-sky-700 dark:text-sky-300"
      >
        {{ count }}
      </span>
      <span
        v-if="overdue.length > 0"
        class="flex items-center gap-0.5 rounded-full bg-red-500/15 px-1.5 text-xs text-red-700 dark:text-red-300"
      >
        <AlertTriangle class="h-3 w-3" aria-hidden="true" />
        超时 {{ overdue.length }}
      </span>
    </button>
    <div
      v-if="open"
      class="mt-2 space-y-1.5 overflow-y-auto pl-4"
      style="max-height: 320px"
    >
      <span v-if="state.kind === 'error'" class="text-muted-foreground">
        {{ state.message }}
      </span>
      <span
        v-else-if="state.kind === 'not-deployed'"
        class="text-muted-foreground"
      >
        团队待决策端点未部署——Controller 升级到含团队 attention 收件箱（上游
        #1503）的版本后这里会聚合
      </span>
      <span
        v-else-if="state.kind === 'ok' && items.length === 0"
        class="text-muted-foreground"
      >
        暂无待决策——团队成员发起审批/决策/升级请求后这里会聚合
      </span>
      <template v-else-if="state.kind === 'ok'">
        <AttentionRow
          v-for="(item, i) in items"
          :key="`${item.projectId}-${item.taskId}-${item.kind}-${item.eventId ?? i}`"
          :item="item"
        />
        <span v-if="truncated" class="block pt-1 text-xs text-muted-foreground">
          还有更多匹配项——收件箱按上限截断，缩小范围请到项目视图查看
        </span>
      </template>
      <span v-else class="text-muted-foreground">加载中…</span>
    </div>
  </div>
</template>
