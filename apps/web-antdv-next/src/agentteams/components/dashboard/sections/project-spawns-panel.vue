<script setup lang="ts">
// Project "子会话" card — spawn subagent tree + lazy message stream.
//
// Data plane: one GET `/api/agentteams/projects/{id}/spawns` on mount (the
// panel is only mounted from the project/workflow detail, so there is no
// background cost elsewhere), and one GET per node's 「消息」 click (lazy —
// never batch-fetched with the tree).
//
// Honest degradation:
// - 404 / 405 (Controller predates the spawn routes) → the whole card is
//   hidden, never a blank shell or an error box;
// - other failures → inline 加载失败 · 重试, staying inside the card;
// - message stream: 404 = 暂无消息, 403 = 无权限查看, rest = retryable,
//   `has_more` = 仅显示最近 N 条.
import type { ProjectWorkerSpawns } from '@/lib/agentteams-projects-api';

import { computed, ref, useId, watch } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { getProjectSpawns } from '@/lib/agentteams-projects-api';
import { shortErrorMessage } from '@/lib/api-error';
import {
  buildSpawnForest,
  classifySpawnError,
  countSpawnNodes,
} from '@/lib/spawns';
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  RefreshCw,
  Users,
} from '@lucide/vue';

import { activationKeyDown } from './project-spawns-panel';
import SpawnWorkerGroup from './project-spawns-panel-worker-group.vue';

type SpawnsState =
  | { kind: 'error'; message: string }
  | { kind: 'loading' }
  | { kind: 'ok'; workers: ProjectWorkerSpawns[] }
  | { kind: 'unsupported' };

const props = defineProps<{
  projectId: string;
  teamId?: string;
}>();

const tick = ref(0);
const open = ref(true);
const state = ref<SpawnsState>({ kind: 'loading' });
const bodyId = useId();

function toggleOpen() {
  open.value = !open.value;
}
const onToggleKeyDown = activationKeyDown(toggleOpen);

watch(
  [() => props.projectId, () => props.teamId, tick],
  (_value, _previous, onCleanup) => {
    if (!props.projectId) return;
    const controller = new AbortController();
    if (state.value.kind !== 'ok') state.value = { kind: 'loading' };
    getProjectSpawns(props.projectId, props.teamId, controller.signal)
      .then((resp) => {
        state.value = { kind: 'ok', workers: resp.workers };
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        state.value =
          classifySpawnError(error) === 'unsupported'
            ? { kind: 'unsupported' }
            : { kind: 'error', message: shortErrorMessage(error) };
      });
    onCleanup(() => controller.abort());
  },
  { immediate: true },
);

const total = computed(() => {
  const current = state.value;
  if (current.kind !== 'ok') return null;
  let sum = 0;
  for (const group of current.workers) {
    sum += countSpawnNodes(buildSpawnForest(group.spawns));
  }
  return sum;
});

// No project id → nothing to address; endpoint absent → hide the whole block
// (the root `v-if` below).
const subtitle = computed(() => {
  if (state.value.kind === 'loading') return '加载中…';
  if (state.value.kind === 'error') return '加载失败';
  return total.value ? `按 Worker 分组 · 共 ${total.value} 个` : '暂无子会话';
});
</script>

<template>
  <Card v-if="projectId && state.kind !== 'unsupported'">
    <CardHeader>
      <CardTitle class="text-sm">
        <button
          type="button"
          :aria-expanded="open"
          :aria-controls="bodyId"
          aria-label="展开或收起子会话"
          class="flex min-h-11 w-full min-w-0 flex-wrap items-center gap-1.5 text-left"
          @click="toggleOpen"
          @keydown="onToggleKeyDown"
        >
          <ChevronDown
            v-if="open"
            class="h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <ChevronRight
            v-else
            class="h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <Users class="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>子会话</span>
          <Badge
            v-if="total !== null && total > 0"
            variant="outline"
            class="text-xs"
          >
            {{ total }}
          </Badge>
        </button>
      </CardTitle>
      <p class="text-xs text-muted-foreground">{{ subtitle }}</p>
      <CardAction>
        <Button
          variant="ghost"
          size="icon"
          aria-label="刷新子会话"
          title="刷新子会话"
          class="size-11"
          @click.stop="tick += 1"
        >
          <RefreshCw class="h-4 w-4" aria-hidden="true" />
        </Button>
      </CardAction>
    </CardHeader>
    <CardContent :id="bodyId" :hidden="!open" class="min-w-0">
      <p
        v-if="state.kind === 'loading'"
        class="flex items-center gap-1.5 text-xs text-muted-foreground"
      >
        <Loader2 class="h-3 w-3 animate-spin" aria-hidden="true" /> 加载中…
      </p>
      <div
        v-else-if="state.kind === 'error'"
        class="flex flex-wrap items-center gap-2"
      >
        <Button
          variant="outline"
          size="sm"
          class="min-h-11 text-xs"
          @click="tick += 1"
        >
          加载失败 · 重试
        </Button>
        <span
          v-if="state.message"
          class="min-w-0 break-words text-xs text-muted-foreground"
        >
          {{ state.message }}
        </span>
      </div>
      <p
        v-else-if="state.kind === 'ok' && state.workers.length === 0"
        class="text-xs text-muted-foreground"
      >
        暂无子会话
      </p>
      <ScrollArea v-else-if="state.kind === 'ok'" class="max-h-[420px] w-full">
        <div class="space-y-2 pr-2">
          <SpawnWorkerGroup
            v-for="group in state.workers"
            :key="group.worker"
            :group="group"
            :project-id="projectId"
          />
        </div>
      </ScrollArea>
    </CardContent>
  </Card>
</template>
