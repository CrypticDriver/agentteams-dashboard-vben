<script setup lang="ts">
// 编码执行记录（#146 缺口 2）：只读查看编码 CLI 的一次性执行记录与原始日志。
//
// 数据面：上游只读端点（agentteams-controller/internal/server/coding_runs.go）——
//   GET /api/v1/coding-runs                     → 列表项（v2 加性字段）
//   GET /api/v1/coding-runs/{taskID}/runs/{run} → 原始日志（text/plain 字节透传）
//   …?format=json                               → 结构化信封 {meta, input, output}
//
// v2 契约 @ agentscope-ai/AgentTeams#1381（2026-10-15 合并）：
//   · 列表新增 cli / worker / status / exit_code / started_at / ended_at /
//     log_bytes，来自每个 task 的 runs.jsonl 索引；旧 run 无记录时上游省略
//     （降级为 v1 task/run/team）。
//   · started_at 仅来自 runs.jsonl（UTC）；上游明确不从文件名推导（本地时间），
//     故无记录时本页时间列为未知，仅用文件名做带标注的降级展示，不声称 UTC。
//   · 详情 ?format=json 提供 meta / input.prompt / output.transcript；
//     prompt 未镜像时 prompt_available=false。旧 Controller 忽略 format 仍返回
//     text/plain，本页降级为原始日志渲染。
//
// 与聊天区的 QwenPaw 会话上下文（WorkerChatsPanel）不是同一数据面：这里是编码
// 执行（编码 CLI）的记录，不是 Agent 上下文。
import type { CodingRun, CodingRunDetail } from '@/lib/agentteams-api';

import { computed, ref, shallowRef } from 'vue';

import SectionEmptyState from '@/components/dashboard/section-empty-state.vue';
import SectionHeader from '@/components/dashboard/section-header.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useCodingRuns } from '@/hooks/use-coding-runs';
import { agentteamsApi } from '@/lib/agentteams-api';
import { ApiError } from '@/lib/api-error';
import {
  CODING_RUN_STATUS_META,
  formatBytes,
  formatCodingRunInstant,
  parseCodingRunTime,
} from '@/lib/coding-runs';
import { AlertCircle, FileText, Loader2 } from '@lucide/vue';

import RunMetaBlock from './coding-runs-section-run-meta-block.vue';

const { data: runs, isLoading, isFetching, error, refetch } = useCodingRuns();
const selected = shallowRef<CodingRun | null>(null);
const detail = shallowRef<CodingRunDetail | null>(null);
const rawLog = ref<null | string>(null);
const detailLoading = ref(false);
const detailError = ref('');

async function openRun(run: CodingRun) {
  selected.value = run;
  detail.value = null;
  rawLog.value = null;
  detailError.value = '';
  detailLoading.value = true;
  try {
    const { detail: d, text } = await agentteamsApi.getCodingRunView(
      run.task_id,
      run.run,
      run.team,
    );
    detail.value = d;
    rawLog.value = text;
  } catch (error_) {
    detailError.value = error_ instanceof Error ? error_.message : '读取失败';
  } finally {
    detailLoading.value = false;
  }
}

const notDeployed = computed(
  () => error.value instanceof ApiError && error.value.status === 404,
);

const errorMessage = computed(() =>
  error.value instanceof Error ? error.value.message : '加载失败',
);

function handleRefresh() {
  void refetch();
}

function onDialogOpenChange(open: boolean) {
  if (!open) selected.value = null;
}

function runTime(run: CodingRun): string {
  if (run.started_at) return formatCodingRunInstant(run.started_at);
  return parseCodingRunTime(run.run);
}
</script>

<template>
  <div class="space-y-4">
    <SectionHeader
      title="编码执行记录"
      description="编码 CLI 的一次性执行记录与原始日志（只读）。与聊天区的 QwenPaw 会话上下文不是同一数据源。"
      :on-refresh="handleRefresh"
      :is-refreshing="isFetching"
    />

    <div
      v-if="isLoading"
      class="flex items-center gap-2 text-sm text-muted-foreground"
    >
      <Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
      加载编码执行记录…
    </div>
    <div
      v-else-if="notDeployed"
      class="flex items-center gap-2 rounded-md border border-border/60 p-4 text-sm text-muted-foreground"
    >
      <AlertCircle class="h-4 w-4 shrink-0" aria-hidden="true" />
      当前 Controller 版本未提供编码执行记录（升级后自动开放）。
    </div>
    <div
      v-else-if="error"
      class="flex items-center gap-2 rounded-md border border-red-200 p-4 text-sm text-red-600 dark:border-red-900 dark:text-red-400"
    >
      <AlertCircle class="h-4 w-4 shrink-0" aria-hidden="true" />
      {{ errorMessage }}
    </div>
    <SectionEmptyState
      v-else-if="!runs || runs.length === 0"
      :icon="FileText"
      title="暂无编码执行记录。"
    />
    <div v-else class="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>时间</TableHead>
            <TableHead>任务</TableHead>
            <TableHead>团队</TableHead>
            <TableHead>CLI</TableHead>
            <TableHead>Worker</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>退出码</TableHead>
            <TableHead>大小</TableHead>
            <TableHead>执行记录</TableHead>
            <TableHead class="text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-for="run in runs" :key="`${run.task_id}/${run.run}`">
            <TableCell
              class="font-mono text-xs"
              :title="
                run.started_at
                  ? undefined
                  : '由 run 文件名推导（容器本地时间，非 UTC）'
              "
            >
              {{ runTime(run) }}
            </TableCell>
            <TableCell class="font-mono text-xs">{{ run.task_id }}</TableCell>
            <TableCell>
              <Badge v-if="run.team" variant="secondary">{{ run.team }}</Badge>
              <span v-else class="text-muted-foreground">-</span>
            </TableCell>
            <TableCell class="font-mono text-xs">
              {{ run.cli ?? '-' }}
            </TableCell>
            <TableCell class="font-mono text-xs">
              {{ run.worker ?? '-' }}
            </TableCell>
            <TableCell>
              <Badge
                v-if="run.status"
                variant="outline"
                :class="CODING_RUN_STATUS_META[run.status].className"
              >
                {{ CODING_RUN_STATUS_META[run.status].label }}
              </Badge>
              <span v-else class="text-muted-foreground">-</span>
            </TableCell>
            <TableCell class="font-mono text-xs">
              {{ run.exit_code === undefined ? '-' : run.exit_code }}
            </TableCell>
            <TableCell class="font-mono text-xs">
              {{
                run.log_bytes === undefined ? '-' : formatBytes(run.log_bytes)
              }}
            </TableCell>
            <TableCell class="font-mono text-xs">{{ run.run }}</TableCell>
            <TableCell class="text-right">
              <Button
                size="sm"
                variant="ghost"
                class="h-7 text-xs"
                @click="void openRun(run)"
              >
                <FileText class="mr-1 h-3 w-3" aria-hidden="true" />
                查看日志
              </Button>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>

    <Dialog :open="!!selected" @update:open="onDialogOpenChange">
      <DialogContent
        class="w-full max-w-[min(100%-2rem,56rem)] max-h-[85vh] overflow-hidden"
      >
        <DialogHeader>
          <DialogTitle class="font-mono text-sm">
            {{ selected?.run }}
          </DialogTitle>
          <DialogDescription class="font-mono text-xs">
            {{ selected?.task_id
            }}{{ selected?.team ? ` · ${selected.team}` : '' }}
          </DialogDescription>
        </DialogHeader>
        <div class="max-h-[65vh] space-y-4 overflow-auto">
          <div
            v-if="detailLoading"
            class="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
            读取详情…
          </div>
          <p
            v-else-if="detailError"
            class="text-sm text-red-600 dark:text-red-400"
          >
            {{ detailError }}
          </p>
          <template v-else>
            <RunMetaBlock v-if="detail" :detail="detail" />
            <section
              v-if="detail?.input.prompt_available && detail.input.prompt"
              class="space-y-1"
            >
              <h3 class="text-xs font-medium text-muted-foreground">
                输入（Prompt）
              </h3>
              <pre
                class="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-md border bg-muted/20 p-3 font-mono text-xs"
                v-text="detail.input.prompt"
              ></pre>
            </section>
            <section class="space-y-1">
              <h3 class="text-xs font-medium text-muted-foreground">
                {{ detail ? '输出（原始日志）' : '原始日志' }}
              </h3>
              <pre
                class="whitespace-pre-wrap break-all rounded-md border bg-muted/20 p-3 font-mono text-xs"
                v-text="rawLog ?? ''"
              ></pre>
            </section>
          </template>
        </div>
      </DialogContent>
    </Dialog>
  </div>
</template>
