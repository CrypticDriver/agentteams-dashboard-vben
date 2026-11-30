<script setup lang="ts">
import { ref, watch } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { atFetch } from '@/core/request';
import { AlertCircle, Loader2, RefreshCw } from '@lucide/vue';

interface CheckpointNode {
  is_head: boolean;
  kind: string;
  name: string;
  ref: string;
  subject: string;
  timestamp_ms: number;
}

interface CheckpointGraph {
  nodes: CheckpointNode[];
  summary: {
    auto: number;
    heads: number;
    safety: number;
    snapshots: number;
    total: number;
  };
  truncated?: boolean;
}

interface CheckpointStatus {
  auto_enabled: boolean;
  has_checkpoints: boolean;
  workspace_dir: string;
}

type State =
  | { graph: CheckpointGraph; kind: 'ready'; status: CheckpointStatus }
  | { kind: 'error'; message: string }
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'unsupported' };

/** 检查点只读卡：GET /workers/{name}/checkpoints/{status,graph}。 */
const props = defineProps<{
  workerName: string;
}>();

const state = ref<State>({ kind: 'loading' });

function fmtTime(ms: number): string {
  if (!ms) return '-';
  try {
    return new Date(ms).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return '-';
  }
}

async function load() {
  state.value = { kind: 'loading' };
  const base = `/api/agentteams/workers/${encodeURIComponent(props.workerName)}/checkpoints`;
  try {
    const [statusRes, graphRes] = await Promise.all([
      atFetch(`${base}/status`, { cache: 'no-store' }),
      atFetch(`${base}/graph?limit=20`, { cache: 'no-store' }),
    ]);
    if (
      [statusRes.status, graphRes.status].some(
        (s) => s === 403 || s === 404 || s === 405,
      )
    ) {
      state.value = { kind: 'unsupported' };
      return;
    }
    if (
      [statusRes.status, graphRes.status].some((s) => s === 502 || s === 503)
    ) {
      state.value = { kind: 'unavailable' };
      return;
    }
    if (!statusRes.ok || !graphRes.ok) {
      const body = (await statusRes.json().catch(() => ({}))) as {
        error?: string;
      };
      state.value = {
        kind: 'error',
        message: body.error ?? `HTTP ${statusRes.status}`,
      };
      return;
    }
    const status = (await statusRes.json()) as CheckpointStatus;
    const graph = (await graphRes.json()) as CheckpointGraph;
    state.value = {
      kind: 'ready',
      status,
      graph: {
        nodes: Array.isArray(graph.nodes) ? graph.nodes : [],
        summary: graph.summary ?? {
          total: 0,
          auto: 0,
          snapshots: 0,
          safety: 0,
          heads: 0,
        },
        truncated: graph.truncated,
      },
    };
  } catch (error) {
    state.value = {
      kind: 'error',
      message: error instanceof Error ? error.message : '网络错误',
    };
  }
}

watch(
  () => props.workerName,
  (_next, _prev, onCleanup) => {
    const timer = setTimeout(() => void load(), 0);
    onCleanup(() => clearTimeout(timer));
  },
  { immediate: true },
);
</script>

<template>
  <div
    v-if="state.kind === 'loading'"
    class="flex items-center gap-2 p-2.5 text-xs text-muted-foreground"
  >
    <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
    检查点加载中…
  </div>
  <p
    v-else-if="state.kind === 'unsupported'"
    class="rounded-lg border border-dashed p-2.5 text-xs text-muted-foreground"
  >
    该 Controller 不支持检查点读取（需 QwenPaw ≥ 2.1）。
  </p>
  <p
    v-else-if="state.kind === 'unavailable'"
    class="rounded-lg border border-dashed p-2.5 text-xs text-muted-foreground"
  >
    检查点暂不可用（Worker 未运行或运行时不支持）。
  </p>
  <div
    v-else-if="state.kind === 'error'"
    class="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
  >
    <AlertCircle class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span class="flex-1">检查点读取失败：{{ state.message }}</span>
    <Button variant="ghost" size="sm" class="h-6 px-2 text-xs" @click="load()">
      <RefreshCw class="mr-1 h-3 w-3" aria-hidden="true" />
      重试
    </Button>
  </div>
  <p
    v-else-if="state.graph.nodes.length === 0"
    class="rounded-lg border border-dashed p-2.5 text-xs text-muted-foreground"
  >
    暂无检查点{{
      state.status.auto_enabled
        ? '（自动快照已开启，执行一轮后出现）'
        : '（自动快照未开启）'
    }}。
  </p>
  <div v-else class="space-y-2 text-xs">
    <div class="flex flex-wrap items-center gap-2">
      <Badge variant="outline" class="text-xs">
        共 {{ state.graph.summary.total }}
      </Badge>
      <Badge variant="outline" class="text-xs">
        自动 {{ state.graph.summary.auto }}
      </Badge>
      <Badge variant="outline" class="text-xs">
        快照 {{ state.graph.summary.snapshots }}
      </Badge>
      <span class="text-muted-foreground">
        {{ state.status.auto_enabled ? '自动快照已开启' : '自动快照未开启'
        }}{{ state.graph.truncated ? ' · 已截断' : '' }}
      </span>
    </div>
    <ul class="space-y-1">
      <li
        v-for="node in state.graph.nodes.slice(0, 8)"
        :key="node.ref || `${node.name}-${node.timestamp_ms}`"
        class="flex items-baseline gap-2"
      >
        <span class="shrink-0 font-mono text-muted-foreground">
          {{ fmtTime(node.timestamp_ms) }}
        </span>
        <span class="shrink-0">{{ node.kind || 'auto' }}</span>
        <Badge v-if="node.is_head" variant="secondary" class="text-xs">
          HEAD
        </Badge>
        <span class="min-w-0 truncate" :title="node.subject">
          {{ node.subject || node.name || node.ref }}
        </span>
      </li>
    </ul>
    <p
      v-if="state.status.workspace_dir"
      class="truncate font-mono text-muted-foreground"
      :title="state.status.workspace_dir"
    >
      {{ state.status.workspace_dir }}
    </p>
  </div>
</template>
