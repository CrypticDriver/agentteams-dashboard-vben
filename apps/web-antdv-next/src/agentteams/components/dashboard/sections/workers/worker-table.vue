<script setup lang="ts">
import type { WorkerResponse } from '@/lib/agentteams-api';

import RuntimeBadge from '@/components/dashboard/phase-badge-runtime.vue';
import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import ResourceListMenu from '@/components/dashboard/resource-list-menu.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { isLegacyCopaw } from '@/lib/runtime-options';
import { Bot, CheckSquare, Eye, MessageSquare, Square } from '@lucide/vue';

import WorkerSessionName from './worker-session-name.vue';

const props = withDefaults(
  defineProps<{
    /** Compact mode omits the team column. */
    compact?: boolean;
    deletingWorkerNames: Set<string>;
    isActionPending: boolean;
    onOpenChat?: (worker: WorkerResponse) => void;
    onUpgradeToQwenPaw?: (worker: WorkerResponse) => void;
    selectedWorkers: Set<string>;
    workers: WorkerResponse[];
  }>(),
  { compact: false, onOpenChat: undefined, onUpgradeToQwenPaw: undefined },
);

const emit = defineEmits<{
  delete: [name: string];
  edit: [worker: WorkerResponse];
  ensureReady: [name: string];
  sleep: [name: string];
  toggleSelect: [name: string];
  view: [worker: WorkerResponse];
  wake: [name: string];
}>();

interface MenuItem {
  destructive?: boolean;
  disabled?: boolean;
  label: string;
  onSelect: () => void;
}

function menuItems(worker: WorkerResponse): MenuItem[] {
  const upgrade = props.onUpgradeToQwenPaw;
  return [
    { label: '编辑', onSelect: () => emit('edit', worker) },
    ...(worker.state === 'Sleeping'
      ? [
          {
            label: '唤醒',
            onSelect: () => emit('wake', worker.name),
            disabled: props.isActionPending,
          },
        ]
      : []),
    ...(worker.state === 'Running'
      ? [
          {
            label: '休眠',
            onSelect: () => emit('sleep', worker.name),
            disabled: props.isActionPending,
          },
        ]
      : []),
    ...(['Pending', 'Stopped'].includes(worker.phase)
      ? [
          {
            label: 'Ensure Ready',
            onSelect: () => emit('ensureReady', worker.name),
            disabled: props.isActionPending,
          },
        ]
      : []),
    ...(isLegacyCopaw(worker.runtime) && upgrade
      ? [
          {
            label: '升级到 QwenPaw',
            onSelect: () => upgrade(worker),
            disabled: props.isActionPending,
          },
        ]
      : []),
    {
      label: '删除',
      onSelect: () => emit('delete', worker.name),
      disabled: props.isActionPending,
      destructive: true,
    },
  ];
}
</script>

<template>
  <Card class="glass-card overflow-hidden">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead class="w-10" />
          <TableHead>名称</TableHead>
          <TableHead>阶段</TableHead>
          <TableHead>运行时</TableHead>
          <TableHead v-if="!props.compact">团队</TableHead>
          <TableHead class="text-right">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow
          v-for="worker in props.workers"
          :key="worker.name"
          :class="props.selectedWorkers.has(worker.name) ? 'bg-accent' : ''"
        >
          <TableCell>
            <button
              :title="
                props.selectedWorkers.has(worker.name) ? '取消选择' : '选择'
              "
              :aria-label="
                props.selectedWorkers.has(worker.name) ? '取消选择' : '选择'
              "
              :aria-pressed="props.selectedWorkers.has(worker.name)"
              :disabled="props.deletingWorkerNames.has(worker.name)"
              @click="emit('toggleSelect', worker.name)"
            >
              <CheckSquare
                v-if="props.selectedWorkers.has(worker.name)"
                class="w-4 h-4 text-emerald-500"
                aria-hidden="true"
              />
              <Square
                v-else
                class="w-4 h-4 text-muted-foreground/50 hover:text-muted-foreground"
                aria-hidden="true"
              />
            </button>
          </TableCell>
          <TableCell>
            <div class="flex items-center gap-2">
              <StatusDot :phase="worker.phase" />
              <Bot
                class="w-4 h-4 text-emerald-500 shrink-0"
                aria-hidden="true"
              />
              <WorkerSessionName :worker="worker" class="max-w-[180px]" />
            </div>
          </TableCell>
          <TableCell>
            <PhaseBadge kind="worker" :phase="worker.phase" />
            <span
              v-if="props.deletingWorkerNames.has(worker.name)"
              role="status"
              class="ml-2 text-xs text-amber-600"
            >
              删除中
            </span>
          </TableCell>
          <TableCell>
            <RuntimeBadge :runtime="worker.runtime" with-tooltip />
          </TableCell>
          <TableCell v-if="!props.compact">
            <span class="text-xs truncate max-w-[100px] block">
              {{ worker.team || '-' }}
            </span>
          </TableCell>
          <TableCell>
            <div class="flex items-center justify-end gap-1">
              <Button
                variant="ghost"
                size="sm"
                class="h-7 w-7 p-0"
                title="查看详情"
                :aria-label="`查看 ${worker.name} 详情`"
                @click="emit('view', worker)"
              >
                <Eye class="w-3.5 h-3.5" aria-hidden="true" />
              </Button>

              <Button
                variant="ghost"
                size="sm"
                class="h-7 w-7 p-0"
                title="打开聊天"
                :aria-label="`打开 ${worker.name} 聊天`"
                :disabled="
                  props.deletingWorkerNames.has(worker.name) ||
                  !worker.roomID ||
                  !props.onOpenChat
                "
                @click="props.onOpenChat?.(worker)"
              >
                <MessageSquare class="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
              <ResourceListMenu
                :label="`${worker.name} 更多操作`"
                :disabled="props.deletingWorkerNames.has(worker.name)"
                :items="menuItems(worker)"
              />
            </div>
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </Card>
</template>
