<script setup lang="ts">
import type { WorkerResponse } from '@/lib/agentteams-api';

import { computed } from 'vue';

import RuntimeBadge from '@/components/dashboard/phase-badge-runtime.vue';
import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import ResourceListMenu from '@/components/dashboard/resource-list-menu.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { CheckSquare, Eye, Square } from '@lucide/vue';

import WorkerSessionName from './worker-session-name.vue';

const props = withDefaults(
  defineProps<{
    index: number;
    isActionPending: boolean;
    isDeleting: boolean;
    isRestarting?: boolean;
    isSelected: boolean;
    worker: WorkerResponse;
  }>(),
  { isRestarting: false },
);

const emit = defineEmits<{
  /** 点击卡片其它区域 → 右侧详情抽屉。 */
  openDrawer: [];
  restart: [];
  sleep: [];
  toggleSelect: [];
  /** 只读详情弹窗。 */
  view: [];
  wake: [];
}>();

function canSleep(worker: WorkerResponse): boolean {
  return worker.phase === 'Running' || worker.phase === 'Ready';
}

function canWake(worker: WorkerResponse): boolean {
  return worker.phase === 'Sleeping' || worker.phase === 'Stopped';
}

const sleeping = computed(() => canWake(props.worker));

function onCardClick() {
  if (!props.isDeleting) emit('openDrawer');
}

function onCardKeydown(event: KeyboardEvent) {
  if (event.target !== event.currentTarget) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  if (!props.isDeleting) emit('openDrawer');
}
</script>

<template>
  <div
    class="worker-card-enter h-full"
    :style="{ animationDelay: `${props.index * 0.03}s` }"
  >
    <Card
      :aria-busy="props.isDeleting || undefined"
      data-testid="worker-card"
      role="group"
      tabindex="0"
      :aria-label="`打开 ${props.worker.name} 详情面板`"
      :class="`relative h-full flex flex-col glass-card cursor-pointer transition-shadow hover:ring-2 hover:ring-ring/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        props.isSelected ? 'ring-2 ring-ring/50' : ''
      } ${props.isDeleting ? 'worker-card-deleting' : ''}`"
      @click="onCardClick"
      @keydown="onCardKeydown"
    >
      <div
        v-if="props.isDeleting"
        class="absolute inset-0 z-10 rounded-[inherit] bg-background/40"
        data-testid="deleting-overlay"
      >
        <div
          role="status"
          class="absolute inset-x-3 top-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5"
        >
          <p class="text-xs font-medium text-amber-600 dark:text-amber-400">
            删除中，等待 Controller 完成任务
          </p>
          <div class="mt-1 h-1 overflow-hidden rounded-full bg-amber-500/20">
            <div
              class="deleting-progress-indicator h-full w-2/5 rounded-full bg-amber-500"
            ></div>
          </div>
        </div>
      </div>
      <CardContent
        :class="`p-4 ${props.isDeleting ? 'pointer-events-none' : ''}`"
      >
        <div class="flex items-start justify-between gap-2 mb-3">
          <div class="flex items-center gap-2 min-w-0">
            <button
              class="shrink-0"
              :title="props.isSelected ? '取消选择' : '选择'"
              :aria-label="props.isSelected ? '取消选择' : '选择'"
              :aria-pressed="props.isSelected"
              :disabled="props.isDeleting"
              @click.stop="emit('toggleSelect')"
            >
              <CheckSquare
                v-if="props.isSelected"
                class="w-4 h-4 text-emerald-500"
                aria-hidden="true"
              />
              <Square
                v-else
                class="w-4 h-4 text-muted-foreground/50 hover:text-muted-foreground"
                aria-hidden="true"
              />
            </button>
            <StatusDot :phase="props.worker.phase" />
            <WorkerSessionName :worker="props.worker" />
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <PhaseBadge kind="worker" :phase="props.worker.phase" />
          </div>
        </div>

        <div
          class="mb-3 flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
        >
          <RuntimeBadge :runtime="props.worker.runtime" />
          <span class="shrink-0">团队</span>
          <span class="truncate" :title="props.worker.team">
            {{ props.worker.team || '未分组' }}
          </span>
        </div>
        <p
          v-if="props.worker.lastTaskSummary"
          class="mb-3 truncate text-xs"
          :title="props.worker.lastTaskSummary"
        >
          {{ props.worker.lastTaskSummary }}
        </p>
        <p
          v-if="props.worker.message"
          class="mb-3 text-xs text-amber-600 dark:text-amber-400"
        >
          有运行提示，查看详情
        </p>

        <div
          class="flex items-center gap-1.5 mt-auto pt-3 border-t border-border"
        >
          <Button
            variant="ghost"
            size="sm"
            class="h-7 text-xs flex-1"
            @click.stop="emit('view')"
          >
            <Eye class="w-3 h-3 mr-1" aria-hidden="true" />
            详情
          </Button>
          <ResourceListMenu
            :label="`${props.worker.name} 更多操作`"
            :disabled="props.isDeleting"
            :items="[
              {
                label: '重启',
                onSelect: () => emit('restart'),
                disabled: props.isActionPending || props.isRestarting,
              },
              {
                label: sleeping ? '唤醒' : '休眠',
                onSelect: () => (sleeping ? emit('wake') : emit('sleep')),
                disabled:
                  props.isActionPending ||
                  (!sleeping && !canSleep(props.worker)),
              },
            ]"
          />
        </div>
      </CardContent>
    </Card>
  </div>
</template>

<style scoped>
.worker-card-enter {
  animation: worker-card-enter 0.3s ease-out both;
}

@keyframes worker-card-enter {
  from {
    opacity: 0;
    transform: translateY(20px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .worker-card-enter {
    animation: none;
  }
}
</style>
