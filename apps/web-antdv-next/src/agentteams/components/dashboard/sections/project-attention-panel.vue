<script setup lang="ts">
// Project attention panel (controller /attention read endpoint, merged
// upstream as PR #1434 — workbench decision modal).
//
// The worker records in-flight attention requests (approval / decision /
// escalation) into each task meta's `attention` list; the human answer still
// goes to the task's Matrix room. This panel is the read-only aggregate so
// the operator can see every unanswered question across the project's graph
// tasks without opening each room.
//
// Data plane: one GET on open plus a 15 s poll; 404 (Controller predates
// #1434) renders the "active after upgrade" placeholder, not an error.
// `expires_at` is the server-resolved S0 deadline (`timeoutAt`), so overdue
// highlighting uses the controller's clock rather than a local window.
import type { ProjectAttentionItem } from '@/lib/agentteams-projects-api';

import { computed, ref, watch } from 'vue';

import { getProjectAttention } from '@/lib/agentteams-projects-api';
import { isUnsupportedEndpointError, loadErrorMessage } from '@/lib/api-error';
import { openChatRoom } from '@/lib/open-chat-room';
import { ChevronDown, ChevronRight, HelpCircle } from '@lucide/vue';

type LoadState =
  | { items: ProjectAttentionItem[]; kind: 'ok' }
  | { kind: 'error'; message: string }
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'not-deployed' };

const props = defineProps<{
  now: number;
  projectId: string;
  teamId?: string;
}>();

const POLL_MS = 15_000;

/** "2026-11-04T08:00:00Z" → "12分钟前" (local clock). */
function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  if (!Number.isFinite(timestamp)) return '';
  if (diff < 60_000) return `${Math.max(1, Math.floor(diff / 1000))}秒前`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}小时前`;
  return `${Math.floor(diff / 86_400_000)}天前`;
}

function isOverdue(item: ProjectAttentionItem, now: number): boolean {
  if (!item.expires_at) return false;
  const at = Date.parse(item.expires_at);
  return Number.isFinite(at) && at < now;
}

function rowClass(item: ProjectAttentionItem): string {
  const overdue = isOverdue(item, props.now);
  const pending = !item.resolved;
  let tone = 'border-border/60 bg-background/40 hover:bg-accent/60';
  if (overdue && pending) {
    tone = 'border-red-500/30 bg-red-500/5 hover:bg-red-500/10';
  } else if (pending) {
    tone = 'border-sky-500/20 bg-sky-500/5 hover:bg-sky-500/10';
  }
  return `w-full rounded-lg border px-3 py-2 text-left text-xs transition-colors ${tone}`;
}

const open = ref(false);
const state = ref<LoadState>({ kind: 'idle' });

function toggle() {
  if (!open.value) state.value = { kind: 'loading' };
  open.value = !open.value;
}

watch(
  [open, () => props.projectId, () => props.teamId],
  (_value, _previous, onCleanup) => {
    if (!open.value) return;
    let stopped = false;
    let inflight = false;
    const run = () => {
      if (inflight) return;
      inflight = true;
      getProjectAttention(props.projectId, props.teamId)
        .then((resp) => {
          if (stopped) return;
          state.value = { kind: 'ok', items: resp.items };
        })
        .catch((error: unknown) => {
          if (stopped) return;
          state.value = isUnsupportedEndpointError(error)
            ? { kind: 'not-deployed' }
            : {
                kind: 'error',
                message: loadErrorMessage(error, '待决策加载失败'),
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
  state.value.kind === 'ok' ? state.value.items : [],
);
const unresolved = computed(() => items.value.filter((it) => !it.resolved));
const overdue = computed(() =>
  unresolved.value.filter((it) => isOverdue(it, props.now)),
);
const count = computed(() => unresolved.value.length);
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
      <HelpCircle class="h-3.5 w-3.5" aria-hidden="true" />
      <span>待决策</span>
      <span
        v-if="count > 0"
        class="rounded-full bg-sky-500/15 px-1.5 text-xs text-sky-700 dark:text-sky-300"
      >
        {{ count }}
      </span>
      <span
        v-if="overdue.length > 0"
        class="rounded-full bg-red-500/15 px-1.5 text-xs text-red-700 dark:text-red-300"
      >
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
        待决策端点未部署——Controller 升级到含项目 attention 读端（上游
        #1434）的版本后这里会聚合
      </span>
      <span
        v-else-if="state.kind === 'ok' && items.length === 0"
        class="text-muted-foreground"
      >
        暂无待决策——Agent 发起审批/决策/升级请求后这里会聚合
      </span>
      <template v-else-if="state.kind === 'ok'">
        <!-- Only items bound to a task room can deep-link; the rest are
             read-only context (the controller never owns the answer path). -->
        <component
          :is="item.room_id ? 'button' : 'div'"
          v-for="(item, i) in items"
          :key="`${item.task_id}-${item.kind}-${item.attempt}-${item.event_id ?? i}`"
          :type="item.room_id ? 'button' : undefined"
          :class="rowClass(item)"
          @click="item.room_id ? openChatRoom(item.room_id) : undefined"
        >
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <span class="truncate font-medium">
              {{ item.kind || '提问'
              }}{{ item.attempt > 0 ? ` · 第 ${item.attempt} 次` : ''
              }}{{
                item.options?.length ? ` · ${item.options.length} 个选项` : ''
              }}
            </span>
            <span class="whitespace-nowrap text-xs text-muted-foreground">
              {{
                formatRelativeTime(Date.parse(item.requested_at) || Date.now())
              }}
            </span>
          </div>
          <div class="mt-0.5 truncate text-xs text-muted-foreground">
            {{ item.question || '（无问题文本）' }}
          </div>
          <div
            class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground"
          >
            <span class="truncate font-mono">{{ item.task_id }}</span>
            <span v-if="item.task_title" class="truncate">
              · {{ item.task_title }}
            </span>
            <span v-if="item.suggested" class="truncate">
              · 建议 {{ item.suggested }}
            </span>
            <span
              v-if="isOverdue(item, now) && !item.resolved"
              class="text-red-600 dark:text-red-400"
            >
              · 已超时
            </span>
            <span
              v-if="item.resolved"
              class="text-emerald-600 dark:text-emerald-400"
            >
              · 已处理
            </span>
          </div>
        </component>
      </template>
      <span v-else class="text-muted-foreground">加载中…</span>
    </div>
  </div>
</template>
