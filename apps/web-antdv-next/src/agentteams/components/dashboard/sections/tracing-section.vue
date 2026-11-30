<script setup lang="ts">
import type {
  TraceDetail,
  TraceList,
  TraceObservation,
  TraceScope,
} from '@/lib/tracing-types';

import { computed, ref } from 'vue';

import CopyButton from '@/components/dashboard/copy-button.vue';
import SectionHeader from '@/components/dashboard/section-header.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { atFetch } from '@/core/request';
import { apiUrl } from '@/lib/api-base';
import { diagnoseTrace, summarizeTrace, traceRows } from '@/lib/tracing-types';
import { Activity, ArrowUpRight, ChevronDown, RefreshCw } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';

import JsonView from './tracing-section-json-view.vue';
import TracingSettingsDialog from './tracing-settings-dialog.vue';

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await atFetch(apiUrl(`/api/agentteams/traces${path}`), {
    signal,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? '读取 Tracing 失败');
  return data as T;
}

const RUNTIMES = [
  'qwenpaw',
  'copaw',
  'hermes',
  'openclaw',
  'deepseek-harness',
  'openhuman',
];

const worker = ref('');
const runtime = ref('');
const task = ref('');
const session = ref('');
const team = ref('');
const room = ref('');
const exporting = ref(false);
const exportError = ref('');
const hours = ref('24');
const page = ref(1);
const selected = ref('');
const observationId = ref('');
const advancedFilters = ref(false);
const filters = ref({
  worker: '',
  runtime: '',
  task: '',
  hours: '24',
  session: '',
  team: '',
  room: '',
});

const {
  data: resourcesData,
  error: resourcesError,
  isLoading: resourcesLoading,
  refetch: refetchResources,
} = useQuery({
  queryKey: ['trace-resources'],
  queryFn: ({ signal }) => read<TraceScope>('?options=resources', signal),
  refetchInterval: 10_000,
  retry: false,
});
const workerOptions = computed(() =>
  (resourcesData.value?.workers ?? []).filter(
    (w) => !team.value || w.team === team.value,
  ),
);
const workerRuntime = computed(
  () =>
    resourcesData.value?.workers.find((w) => w.name === worker.value)?.runtime,
);
const effectiveRuntime = computed(() => workerRuntime.value || runtime.value);
const needsConfiguration = computed(
  () => resourcesData.value?.tracingConfigured === false,
);
const tracingReady = computed(
  () =>
    !needsConfiguration.value && resourcesData.value?.tracingEnabled !== false,
);
const {
  data: listData,
  error: listError,
  isLoading: listLoading,
  refetch: refetchList,
} = useQuery({
  queryKey: ['traces', filters, page],
  queryFn: ({ signal }) =>
    read<TraceList>(
      `?${new URLSearchParams({ ...filters.value, page: String(page.value) }).toString()}`,
      signal,
    ),
  refetchInterval: 10_000,
  retry: false,
  enabled: computed(
    () =>
      Boolean(resourcesData.value) &&
      !resourcesError.value &&
      tracingReady.value,
  ),
});
const {
  data: detailData,
  error: detailError,
  isFetching: detailFetching,
  refetch: refetchDetail,
} = useQuery({
  queryKey: ['trace', selected],
  queryFn: ({ signal }) => read<TraceDetail>(`/${selected.value}`, signal),
  enabled: computed(() => Boolean(selected.value) && tracingReady.value),
  retry: false,
});
const observations = computed(() => detailData.value?.observations ?? []);
const rows = computed(() => traceRows(observations.value));
const observation = computed<TraceObservation | undefined>(() =>
  detailData.value?.observations.find((o) => o.id === observationId.value),
);
const summary = computed(() => summarizeTrace(observations.value));
const usageComplete = computed(
  () =>
    summary.value.calls.length > 0 &&
    summary.value.completeCalls === summary.value.calls.length,
);
const breakdownComplete = computed(
  () =>
    summary.value.calls.length > 0 &&
    summary.value.breakdownCalls === summary.value.calls.length,
);
const costComplete = computed(
  () =>
    summary.value.calls.length > 0 &&
    summary.value.calls.every(
      ({ observation: o }) =>
        o.calculatedTotalCost !== null &&
        o.calculatedTotalCost !== undefined &&
        Object.keys(o.costDetails ?? {}).length > 0,
    ),
);
const diagnosis = computed(() => diagnoseTrace(observations.value));
const upstream = computed(() => {
  const value = detailData.value?.metadata?.['agentteams.upstream.trace_id'];
  return typeof value === 'string' && /^[a-f0-9]{32}$/i.test(value)
    ? value
    : '';
});

const inactive = computed(
  () => Boolean(resourcesData.value) && !tracingReady.value,
);
const advancedCount = computed(
  () => [task.value, session.value, room.value].filter(Boolean).length,
);
const sessionId = computed(() => detailData.value?.sessionId ?? '');
const backendHref = computed(
  () => detailData.value?.backendUrl || detailData.value?.langfuseUrl || '',
);
const overview = computed<[string, number | string][]>(() => {
  const s = summary.value;
  const totalCost = detailData.value?.totalCost;
  return [
    [
      '总 Token',
      s.reportedCalls
        ? `${s.tokens.toLocaleString()}${usageComplete.value ? '' : '（部分）'}`
        : '未上报',
    ],
    [
      '总耗时',
      s.durationMs === null
        ? '未上报'
        : `${s.durationMs >= 1000 ? `${(s.durationMs / 1000).toFixed(2)} s` : `${s.durationMs.toFixed(0)} ms`}${s.durationComplete ? '' : '（部分）'}`,
    ],
    ['调用节点', rows.value.length],
    [
      '费用',
      costComplete.value && totalCost !== null && totalCost !== undefined
        ? `$${totalCost.toFixed(6)}`
        : '未计价',
    ],
  ];
});
const topCalls = computed(() =>
  summary.value.calls.filter((call) => call.reported).slice(0, 3),
);

function share(tokens: number): string {
  return summary.value.tokens
    ? ((100 * tokens) / summary.value.tokens).toFixed(1)
    : '0.0';
}

function formatTraceTime(timestamp: string): string {
  return new Date(timestamp).toLocaleString(undefined, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function visibleTags(tags: string[]): string[] {
  return tags
    .filter(
      (tag) =>
        !tag.includes(':') && !['agentteams', 'worker-turn'].includes(tag),
    )
    .slice(0, 2);
}

function openSession(id: string) {
  worker.value = '';
  team.value = '';
  runtime.value = '';
  task.value = '';
  room.value = '';
  session.value = id;
  filters.value = {
    worker: '',
    runtime: '',
    task: '',
    hours: hours.value,
    session: id,
    team: '',
    room: '',
  };
  page.value = 1;
}

async function exportSession(id: string) {
  exporting.value = true;
  exportError.value = '';
  try {
    const traces: TraceDetail[] = [];
    let current = 1;
    let pages = 1;
    do {
      const result = await read<TraceList>(
        `?${new URLSearchParams({ session: id, page: String(current) }).toString()}`,
        new AbortController().signal,
      );
      // Bound request concurrency while retaining every page of the session.
      for (let offset = 0; offset < result.data.length; offset += 4) {
        traces.push(
          ...(await Promise.all(
            result.data
              .slice(offset, offset + 4)
              .map((t) =>
                read<TraceDetail>(`/${t.id}`, new AbortController().signal),
              ),
          )),
        );
      }
      pages = result.meta.totalPages;
      current++;
    } while (current <= pages);
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              schemaVersion: 1,
              sessionId: id,
              exportedAt: new Date().toISOString(),
              traces: traces.toSorted((a, b) =>
                a.timestamp.localeCompare(b.timestamp),
              ),
            },
            null,
            2,
          ),
        ],
        { type: 'application/json' },
      ),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'worker-session-traces.json';
    anchor.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    exportError.value = error instanceof Error ? error.message : '导出失败';
  } finally {
    exporting.value = false;
  }
}

function onRefresh() {
  void refetchResources();
  if (tracingReady.value) {
    void refetchList();
    if (selected.value) void refetchDetail();
  }
}

function onSubmit() {
  filters.value = {
    worker: worker.value,
    runtime: effectiveRuntime.value,
    task: task.value,
    hours: hours.value,
    session: session.value,
    team: team.value,
    room: room.value,
  };
  page.value = 1;
  selected.value = '';
  observationId.value = '';
}

function onTeamChange(value: string) {
  const next = value === '__all__' ? '' : value;
  team.value = next;
  if (
    worker.value &&
    !resourcesData.value?.workers.some(
      (w) => w.name === worker.value && (!next || w.team === next),
    )
  ) {
    worker.value = '';
    runtime.value = '';
  }
}

function onWorkerChange(value: string) {
  worker.value = value === '__all__' ? '' : value;
  runtime.value = '';
}

function onRuntimeChange(value: string) {
  runtime.value = value === '__all__' ? '' : value;
}

function selectTrace(id: string) {
  selected.value = id;
  observationId.value = '';
}
</script>

<template>
  <div :class="inactive ? 'space-y-5' : 'space-y-4'">
    <SectionHeader
      title="Tracing"
      description="查看 Worker 执行链路、模型调用和工具耗时"
    >
      <template #actions>
        <div class="flex flex-wrap items-center gap-2">
          <span
            v-if="tracingReady"
            class="hidden text-xs text-muted-foreground sm:inline"
          >
            每 10 秒自动刷新
          </span>
          <TracingSettingsDialog
            v-if="resourcesData?.canConfigure"
            :scope="resourcesData"
            :trigger-label="
              needsConfiguration
                ? '配置 Tracing'
                : tracingReady
                  ? '可观测配置'
                  : '启用 Tracing'
            "
          />
          <Button variant="outline" size="sm" @click="onRefresh">
            <RefreshCw class="mr-2 h-4 w-4" aria-hidden="true" />
            刷新
          </Button>
        </div>
      </template>
    </SectionHeader>

    <section
      v-if="inactive"
      class="flex flex-col items-center gap-4 rounded-xl border bg-card px-6 py-12 text-center"
    >
      <Activity class="size-8 text-muted-foreground" aria-hidden="true" />
      <h2 class="text-lg font-medium">
        {{ needsConfiguration ? 'Tracing 未配置' : 'Tracing 未启用' }}
      </h2>
      <p class="max-w-lg text-sm text-muted-foreground">
        配置可观测后端并启用采集后，即可查看 Worker
        的执行链路、模型调用和工具耗时。
      </p>
      <p
        v-if="resourcesData?.canConfigure"
        class="text-sm text-muted-foreground"
      >
        {{
          `点击右上方“${needsConfiguration ? '配置 Tracing' : '启用 Tracing'}”，保存连接配置并应用到所选 Worker。`
        }}
      </p>
      <p v-else class="text-sm text-muted-foreground">请联系管理员完成配置。</p>
    </section>

    <template v-else>
      <form
        class="space-y-3 rounded-lg border bg-card p-3"
        @submit.prevent="onSubmit"
      >
        <div
          class="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-[minmax(120px,1fr)_minmax(140px,1.2fr)_minmax(120px,1fr)_minmax(130px,1fr)_auto_auto]"
        >
          <label class="flex min-w-0 flex-col gap-1 text-xs">
            团队
            <Select :value="team || '__all__'" @update:value="onTeamChange">
              <SelectTrigger
                aria-label="团队"
                class="w-full min-w-0 bg-background"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent class="rounded-xl p-1 shadow-lg" :side-offset="6">
                <SelectItem
                  class="cursor-pointer rounded-lg py-2"
                  value="__all__"
                >
                  {{ '全部团队' }}
                </SelectItem>
                <SelectItem
                  v-for="t in resourcesData?.teams"
                  :key="t.name"
                  class="cursor-pointer rounded-lg py-2"
                  :value="t.name"
                >
                  {{ t.label === t.name ? t.name : `${t.label} (${t.name})` }}
                </SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label class="flex min-w-0 flex-col gap-1 text-xs">
            Agent
            <Select :value="worker || '__all__'" @update:value="onWorkerChange">
              <SelectTrigger
                aria-label="Agent"
                class="w-full min-w-0 bg-background"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent class="rounded-xl p-1 shadow-lg" :side-offset="6">
                <SelectItem
                  class="cursor-pointer rounded-lg py-2"
                  value="__all__"
                >
                  {{ '全部 Agent' }}
                </SelectItem>
                <SelectItem
                  v-for="w in workerOptions"
                  :key="w.name"
                  class="cursor-pointer rounded-lg py-2"
                  :value="w.name"
                >
                  {{ w.name }}
                </SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label class="flex min-w-0 flex-col gap-1 text-xs">
            {{ `运行时${workerRuntime ? '（自动）' : ''}` }}
            <Select
              :value="effectiveRuntime || '__all__'"
              :disabled="Boolean(workerRuntime)"
              @update:value="onRuntimeChange"
            >
              <SelectTrigger
                aria-label="运行时"
                class="w-full min-w-0 bg-background"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent class="rounded-xl p-1 shadow-lg" :side-offset="6">
                <SelectItem
                  class="cursor-pointer rounded-lg py-2"
                  value="__all__"
                >
                  {{ '全部运行时' }}
                </SelectItem>
                <SelectItem
                  v-for="r in RUNTIMES"
                  :key="r"
                  class="cursor-pointer rounded-lg py-2"
                  :value="r"
                >
                  {{ r }}
                </SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label class="flex min-w-0 flex-col gap-1 text-xs">
            时间
            <Select v-model:value="hours">
              <SelectTrigger
                aria-label="时间"
                class="w-full min-w-0 bg-background"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent class="rounded-xl p-1 shadow-lg" :side-offset="6">
                <SelectItem class="cursor-pointer rounded-lg py-2" value="1">
                  {{ '最近 1 小时' }}
                </SelectItem>
                <SelectItem class="cursor-pointer rounded-lg py-2" value="24">
                  {{ '最近 24 小时' }}
                </SelectItem>
                <SelectItem class="cursor-pointer rounded-lg py-2" value="168">
                  {{ '最近 7 天' }}
                </SelectItem>
              </SelectContent>
            </Select>
          </label>
          <Button type="submit" size="sm" class="h-9 min-h-11 sm:min-h-9">
            查询
          </Button>
          <Button
            type="button"
            size="sm"
            class="h-9 min-h-11 sm:min-h-9"
            variant="ghost"
            :aria-expanded="advancedFilters"
            aria-controls="trace-advanced-filters"
            @click="advancedFilters = !advancedFilters"
          >
            {{ `高级筛选${advancedCount ? ` (${advancedCount})` : ''}` }}
            <ChevronDown
              :class="`ml-1 size-4 transition-transform ${advancedFilters ? 'rotate-180' : ''}`"
              aria-hidden="true"
            />
          </Button>
        </div>
        <div
          v-if="advancedFilters"
          id="trace-advanced-filters"
          class="grid gap-3 border-t pt-3 sm:grid-cols-3"
        >
          <label class="min-w-0 space-y-1 text-xs">
            Task ID
            <Input
              v-model:value="task"
              aria-label="Task ID"
              placeholder="全部任务"
            />
          </label>
          <label class="min-w-0 space-y-1 text-xs">
            Session ID
            <Input
              v-model:value="session"
              aria-label="Session ID"
              placeholder="查询会话的全部轮次"
            />
          </label>
          <label class="min-w-0 space-y-1 text-xs">
            Room ID
            <Input
              v-model:value="room"
              aria-label="Room ID"
              placeholder="全部会话房间"
            />
          </label>
        </div>
      </form>
      <p v-if="resourcesLoading" class="text-xs text-muted-foreground">
        正在读取当前账号的资源访问范围…
      </p>
      <p v-if="resourcesError" role="alert" class="text-sm text-destructive">
        {{ resourcesError.message }}
      </p>
      <p
        v-if="resourcesData && !resourcesData.workers.length"
        class="text-xs text-muted-foreground"
      >
        当前账号暂无可访问的 Worker。
      </p>
      <p v-if="filters.session" class="break-all text-xs text-muted-foreground">
        {{ `会话：${filters.session} · 展示全部时间范围内的执行轮次` }}
      </p>
      <p
        v-if="listError"
        role="alert"
        class="rounded-lg border border-destructive/30 p-4 text-sm text-destructive"
      >
        {{ listError.message }}
      </p>
      <div class="grid items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div class="min-w-0 overflow-hidden rounded-lg border bg-card">
          <div class="border-b px-4 py-3 text-sm font-medium">
            执行记录
            <span class="text-muted-foreground">{{
              listData?.meta.totalItems ?? 0
            }}</span>
          </div>
          <p v-if="listLoading" class="p-6 text-sm text-muted-foreground">
            正在读取 Tracing…
          </p>
          <p
            v-if="!listLoading && !listError && !listData?.data.length"
            class="p-6 text-sm text-muted-foreground"
          >
            暂无 Trace。运行 Worker 后刷新查看，入库可能需要数秒。
          </p>
          <div class="max-h-[650px] overflow-y-auto">
            <button
              v-for="trace in listData?.data"
              :key="trace.id"
              type="button"
              :aria-label="`${trace.name ?? trace.id} ${trace.timestamp}`"
              :title="`${trace.id}\n${trace.tags.join(' · ')}`"
              :class="`block w-full border-b px-3 py-3 text-left transition-colors hover:bg-muted/60 ${selected === trace.id ? 'border-l-2 border-l-primary bg-muted' : 'border-l-2 border-l-transparent'}`"
              @click="selectTrace(trace.id)"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="truncate text-sm font-medium">{{
                  trace.userId || trace.name || trace.id
                }}</span>
                <span class="shrink-0 font-mono text-xs text-muted-foreground">
                  {{
                    trace.latency == null
                      ? '—'
                      : `${trace.latency.toFixed(2)} s`
                  }}
                </span>
              </div>
              <div class="mt-1.5 flex items-center justify-between gap-2">
                <span class="text-xs text-muted-foreground">{{
                  formatTraceTime(trace.timestamp)
                }}</span>
                <span class="flex gap-1">
                  <Badge
                    v-for="tag in visibleTags(trace.tags)"
                    :key="tag"
                    variant="outline"
                    class="text-xs"
                  >
                    {{ tag }}
                  </Badge>
                </span>
              </div>
            </button>
          </div>
          <div class="flex items-center justify-between p-3">
            <Button
              size="sm"
              variant="ghost"
              :disabled="page <= 1"
              @click="page = page - 1"
            >
              上一页
            </Button>
            <span class="text-xs text-muted-foreground">{{
              `${page} / ${Math.max(1, listData?.meta.totalPages ?? 1)}`
            }}</span>
            <Button
              size="sm"
              variant="ghost"
              :disabled="page >= (listData?.meta.totalPages ?? 1)"
              @click="page = page + 1"
            >
              下一页
            </Button>
          </div>
        </div>
        <div class="min-w-0 space-y-3 rounded-lg border bg-card p-4">
          <div
            v-if="!selected"
            class="flex min-h-80 flex-col items-center justify-center gap-3 text-muted-foreground"
          >
            <Activity class="h-8 w-8" aria-hidden="true" />
            <p class="text-sm">选择一条 Trace 查看执行瀑布</p>
          </div>
          <p v-if="detailFetching" class="text-sm text-muted-foreground">
            正在读取 Trace…
          </p>
          <p v-if="detailError" role="alert" class="text-sm text-destructive">
            {{ detailError.message }}
          </p>
          <template v-if="detailData">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex min-w-0 items-center gap-2">
                <h2 class="truncate font-medium">{{ detailData.name }}</h2>
                <span
                  class="font-mono text-xs text-muted-foreground"
                  :title="selected"
                >
                  {{ selected.slice(0, 8) }}
                </span>
                <CopyButton :text="selected" label="复制 Trace ID" />
              </div>
              <a
                v-if="backendHref"
                class="flex shrink-0 items-center gap-1 text-xs text-primary"
                :href="backendHref"
                target="_blank"
                rel="noreferrer"
              >
                {{
                  detailData.backend === 'agentloop' ? 'AgentLoop' : 'Langfuse'
                }}
                <ArrowUpRight class="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
            <div
              v-if="sessionId"
              class="flex flex-wrap items-center gap-2 text-xs"
            >
              <Button
                size="sm"
                variant="outline"
                @click="openSession(sessionId)"
              >
                查看整个会话
              </Button>
              <Button
                size="sm"
                variant="ghost"
                :disabled="exporting"
                @click="exportSession(sessionId)"
              >
                {{ exporting ? '正在导出…' : '导出会话 JSON' }}
              </Button>
            </div>
            <p v-if="exportError" role="alert" class="text-xs text-destructive">
              {{ exportError }}
            </p>
            <Button
              v-if="upstream"
              size="sm"
              variant="outline"
              @click="selectTrace(upstream)"
            >
              查看上游 Worker Trace
            </Button>
            <p
              class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
            >
              <span :class="diagnosis.errors ? 'text-destructive' : ''">{{
                `错误 ${diagnosis.errors}`
              }}</span>
              <span>{{ `工具调用 ${diagnosis.tools}` }}</span>
              <span>{{ `HTTP 失败 ${diagnosis.failedRequests}` }}</span>
              <span
                v-if="diagnosis.repeatedTools"
                title="重复调用仅为排查线索，需结合输入输出判断"
              >
                {{ `重复工具参数 ${diagnosis.repeatedTools}` }}
              </span>
              <span v-if="diagnosis.slowest">{{
                `最慢步骤：${diagnosis.slowest}`
              }}</span>
            </p>
            <div
              aria-label="Trace 概览"
              class="grid grid-cols-2 gap-3 rounded-lg bg-muted/40 p-3 sm:grid-cols-4"
            >
              <div v-for="[label, value] in overview" :key="label">
                <div class="text-xs text-muted-foreground">{{ label }}</div>
                <div class="mt-1 break-words font-mono text-base">
                  {{ value }}
                </div>
              </div>
            </div>
            <details
              v-if="summary.calls.length"
              class="rounded-lg border p-3 text-xs"
            >
              <summary class="cursor-pointer font-medium">
                Token 消耗分布
              </summary>
              <div class="mt-3 space-y-3">
                <p class="text-muted-foreground">
                  {{
                    `模型调用 ${summary.calls.length} 次 · 完整用量 ${summary.completeCalls}/${summary.calls.length} 次`
                  }}
                </p>
                <p>
                  {{
                    `${breakdownComplete ? '输入' : '已知输入'} ${summary.input.toLocaleString()} · ${breakdownComplete ? '输出' : '已知输出'} ${summary.output.toLocaleString()}${breakdownComplete && summary.tokens > 0 ? ` · 输入占 ${((100 * summary.input) / summary.tokens).toFixed(1)}%` : ''}${breakdownComplete ? '' : '（输入/输出明细不完整）'}`
                  }}
                </p>
                <template v-if="summary.reportedCalls">
                  <p class="text-muted-foreground">
                    {{
                      `按模型汇总 · ${usageComplete ? '总' : '已上报'} Token 占比`
                    }}
                  </p>
                  <div
                    v-for="model in summary.models"
                    :key="model.model"
                    class="space-y-1"
                  >
                    <div class="flex flex-wrap justify-between gap-2">
                      <span>{{ `${model.model} · ${model.calls} 次` }}</span>
                      <span class="font-mono">{{
                        `${model.tokens.toLocaleString()} Token${model.complete ? '' : '（部分）'} · ${share(model.tokens)}%`
                      }}</span>
                    </div>
                    <div class="h-1.5 rounded bg-muted">
                      <div
                        class="h-full rounded bg-violet-500"
                        :style="{
                          width: `${summary.tokens ? (100 * model.tokens) / summary.tokens : 0}%`,
                        }"
                      ></div>
                    </div>
                  </div>
                  <p class="pt-1 text-muted-foreground">
                    消耗最高的模型调用 · Top 3 · 点击查看输入输出
                  </p>
                  <button
                    v-for="call in topCalls"
                    :key="call.observation.id"
                    type="button"
                    :aria-label="`定位第 ${call.index} 次模型调用`"
                    :class="`block w-full space-y-1 rounded border p-2 text-left hover:bg-muted/40 ${observationId === call.observation.id ? 'bg-muted/60' : ''}`"
                    @click="observationId = call.observation.id"
                  >
                    <div class="flex flex-wrap justify-between gap-2">
                      <span>{{
                        `第 ${call.index} 次 · ${call.observation.model ?? call.observation.name ?? '未知模型'}`
                      }}</span>
                      <span class="font-mono">{{
                        `${call.tokens.toLocaleString()} Token${call.complete ? '' : '（部分）'} · ${share(call.tokens)}%`
                      }}</span>
                    </div>
                    <p class="text-muted-foreground">
                      {{
                        `输入 ${call.input?.toLocaleString() ?? '未上报'} · 输出 ${call.output?.toLocaleString() ?? '未上报'}`
                      }}
                    </p>
                  </button>
                </template>
                <p v-else class="text-muted-foreground">
                  模型未上报 Token 用量。
                </p>
                <p class="text-muted-foreground">
                  仅汇总模型调用上报的用量；Token
                  大头可定位到调用，具体原因需结合输入输出判断。
                </p>
              </div>
            </details>
            <div class="overflow-x-auto">
              <div class="min-w-[460px]">
                <div
                  class="grid grid-cols-[minmax(200px,1fr)_1fr_65px] border-b pb-2 text-xs text-muted-foreground"
                >
                  <span>Span / 父子关系</span>
                  <span>时间线</span>
                  <span class="text-right">耗时</span>
                </div>
                <button
                  v-for="{
                    observation: o,
                    depth,
                    duration,
                    left,
                    width,
                  } in rows"
                  :key="o.id"
                  type="button"
                  :class="`grid w-full grid-cols-[minmax(200px,1fr)_1fr_65px] items-center gap-2 border-b py-2 text-left hover:bg-muted/40 ${observationId === o.id ? 'bg-muted/60' : ''}`"
                  @click="observationId = o.id"
                >
                  <div
                    class="min-w-0"
                    :style="{ paddingLeft: `${Math.min(depth, 6) * 12}px` }"
                  >
                    <p class="truncate text-xs font-medium">
                      {{ `${depth ? '↳ ' : ''}${o.name ?? ''}` }}
                    </p>
                    <span
                      :class="`text-xs ${o.level === 'ERROR' ? 'text-destructive' : 'text-muted-foreground'}`"
                    >
                      {{
                        `${o.type}${o.level === 'ERROR' ? ' · ERROR' : ''}${o.model ? ` · ${o.model}` : ''}`
                      }}
                    </span>
                  </div>
                  <div class="relative h-5 rounded bg-muted/30">
                    <div
                      :class="`absolute top-1 h-3 min-w-1 rounded ${o.level === 'ERROR' ? 'bg-destructive' : o.type === 'GENERATION' ? 'bg-violet-500' : 'bg-sky-500'}`"
                      :style="{
                        left: `${left}%`,
                        width: `${Math.max(0.5, Math.min(width, 100 - left))}%`,
                      }"
                    ></div>
                  </div>
                  <span
                    class="text-right font-mono text-xs text-muted-foreground"
                  >
                    {{ `${duration.toFixed(0)} ms` }}
                  </span>
                </button>
              </div>
            </div>
            <div v-if="observation" class="space-y-3 border-t pt-4">
              <h3 class="text-sm font-medium">{{ observation.name }}</h3>
              <p
                v-if="observation.statusMessage"
                class="text-xs text-destructive"
              >
                {{ observation.statusMessage }}
              </p>
              <div class="grid gap-3 md:grid-cols-2">
                <div>
                  <p class="mb-2 text-xs text-muted-foreground">Input</p>
                  <JsonView :value="observation.input" />
                </div>
                <div>
                  <p class="mb-2 text-xs text-muted-foreground">Output</p>
                  <JsonView :value="observation.output" />
                </div>
              </div>
              <details>
                <summary class="cursor-pointer text-xs text-muted-foreground">
                  属性与用量
                </summary>
                <JsonView
                  :value="{
                    metadata: observation.metadata,
                    usage: observation.usageDetails ?? observation.usage,
                  }"
                />
              </details>
            </div>
            <p v-else class="text-xs text-muted-foreground">
              点击 Span 查看输入、输出和属性；内容采集由 Worker 配置控制。
            </p>
            <details>
              <summary class="cursor-pointer text-xs text-muted-foreground">
                标识、会话与采集信息
              </summary>
              <div class="mt-2 flex flex-wrap items-center gap-1 text-xs">
                <span class="break-all">{{ `Trace: ${selected}` }}</span>
                <CopyButton :text="selected" label="复制完整 Trace ID" />
                <template v-if="sessionId">
                  <span class="break-all">{{ `Session: ${sessionId}` }}</span>
                  <CopyButton :text="sessionId" label="复制 Session ID" />
                </template>
              </div>
              <JsonView
                :value="{
                  tags: detailData.tags,
                  metadata: detailData.metadata,
                }"
              />
            </details>
          </template>
        </div>
      </div>
    </template>
  </div>
</template>
