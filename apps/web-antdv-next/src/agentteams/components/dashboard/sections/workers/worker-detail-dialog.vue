<script setup lang="ts">
import type { WorkerResponse } from '@/lib/agentteams-api';

import { computed } from 'vue';

import RuntimeBadge from '@/components/dashboard/phase-badge-runtime.vue';
import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useNowTick } from '@/hooks/use-now-tick';
import { RUNTIME_LABELS } from '@/lib/phase-colors';
import { getRuntimeMeta } from '@/lib/runtime-meta';
import { countToolCalls24h } from '@/lib/tool-call-counter';
import { formatAgoZh, formatDurationZh } from '@/lib/worker-activity';

import WorkerHealthBreakdown from './worker-detail-dialog-health-breakdown.vue';

/**
 * 只读详情弹窗。配置项（运行配置 / 技能 / 审批 / 频道 / 工具 / Coding CLI /
 * LLM 调优…）已迁到右侧详情抽屉 WorkerDrawer；这里只回答「这个 Worker 是什么」。
 */
const props = defineProps<{
  worker: null | WorkerResponse;
}>();

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();

const DETAIL_FIELDS: [string, (w: WorkerResponse) => string][] = [
  ['名称', (w) => w.name],
  ['状态', (w) => w.state],
  ['运行时', (w) => RUNTIME_LABELS[w.runtime] || w.runtime],
  ['运行时说明', (w) => getRuntimeMeta(w.runtime)?.description || '-'],
  ['模型', (w) => w.model || '-'],
  ['镜像', (w) => w.image || '-'],
  ['团队', (w) => w.team || '-'],
  ['角色', (w) => w.role || '-'],
  ['关联 Agents', (w) => w.agents || '-'],
  ['Matrix 用户', (w) => w.matrixUserID || '-'],
  ['房间 ID', (w) => w.roomID || '-'],
  ['容器管理', (w) => (w.containerManaged ? '是' : '否')],
  ['容器状态', (w) => w.containerState || '-'],
  ['消息', (w) => w.message || '-'],
  ['最近任务', (w) => w.lastTaskSummary || '-'],
];

const now = useNowTick(30_000);

const rows = computed<[string, string][]>(() => {
  const worker = props.worker;
  if (!worker) return [];
  return [
    ...DETAIL_FIELDS.map(([label, read]): [string, string] => [
      label,
      read(worker),
    ]),
    [
      '持续时长',
      worker.stateStartedAt
        ? formatDurationZh(worker.stateStartedAt, now.value) || '-'
        : '-',
    ],
    [
      '最近活动',
      worker.lastActivityAt
        ? formatAgoZh(worker.lastActivityAt, now.value) || '-'
        : '-',
    ],
    ['工具调用（24 小时）', `${countToolCalls24h(worker.name, now.value)} 次`],
  ];
});
</script>

<template>
  <Dialog :open="!!props.worker" @update:open="emit('update:open', $event)">
    <DialogContent
      class="max-w-[min(100%-2rem,40rem)] sm:max-w-[min(100%-2rem,40rem)] max-h-[85vh] overflow-y-auto overflow-x-hidden"
    >
      <DialogHeader>
        <DialogTitle>Worker 详情 - {{ props.worker?.name }}</DialogTitle>
      </DialogHeader>
      <div v-if="props.worker" class="min-w-0 space-y-3 py-2 text-sm">
        <div class="flex items-center gap-2 mb-3">
          <StatusDot :phase="props.worker.phase" />
          <PhaseBadge kind="worker" :phase="props.worker.phase" />
          <RuntimeBadge :runtime="props.worker.runtime" />
        </div>
        <WorkerHealthBreakdown :worker="props.worker" />
        <div
          v-for="[label, value] in rows"
          :key="label"
          class="flex justify-between py-1 border-b border-border/50"
        >
          <span class="text-muted-foreground">{{ label }}</span>
          <span class="font-mono text-xs max-w-[75%] text-right break-all">
            {{ value }}
          </span>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>
