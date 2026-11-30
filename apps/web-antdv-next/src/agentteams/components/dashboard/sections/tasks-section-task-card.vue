<script setup lang="ts">
import type { BoardTask } from '@/hooks/use-task-board';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  handleActivate,
  INTERACTIVE_CARD_CLASS,
} from '@/lib/interaction-states';
import { openChatRoom } from '@/lib/open-chat-room';
import {
  Clock,
  Crown,
  Layers,
  Loader2,
  MessageSquare,
  User,
} from '@lucide/vue';

import { displayTime, shortId } from './tasks-section';
import OutcomeBadge from './tasks-section-outcome-badge.vue';
import StatusBadge from './tasks-section-status-badge.vue';

// `onClick` 保留为函数 prop：原版以「有没有传回调」决定卡片是否可点
// （role/tabindex/aria-pressed 与键盘激活），emit 无法判断父级是否监听。
// `selected` 默认值必须显式为 undefined：否则 Vue 把缺省的布尔 prop 归一成
// false，`selected ?? …` 的回退就不成立了。
const props = withDefaults(
  defineProps<{
    highlightProjectId?: string;
    managerName?: string;
    onClick?: () => void;
    selected?: boolean;
    showStatus?: boolean;
    task: BoardTask;
    workerTeam?: string;
  }>(),
  {
    highlightProjectId: undefined,
    managerName: undefined,
    onClick: undefined,
    selected: undefined,
    showStatus: true,
    workerTeam: undefined,
  },
);

const expanded = computed(
  () => props.selected ?? props.highlightProjectId === props.task.projectId,
);

const interactiveAttrs = computed(() => {
  const onClick = props.onClick;
  if (!onClick) return {};
  return {
    role: 'button',
    tabindex: 0,
    'aria-pressed': expanded.value,
    onClick: () => onClick(),
    onKeydown: handleActivate(onClick),
  };
});
</script>

<template>
  <Card
    v-bind="interactiveAttrs"
    :class="`gap-0 rounded-lg border bg-card py-0 shadow-none ${onClick ? INTERACTIVE_CARD_CLASS : 'transition-colors hover:border-foreground/20'} ${expanded ? 'border-primary/35' : 'border-border'}`"
  >
    <CardContent class="space-y-3 p-4">
      <div
        v-if="showStatus || task.outcome || task.dependsOn.length > 0"
        class="flex items-start gap-2"
      >
        <StatusBadge v-if="showStatus" :status="task.status" />
        <OutcomeBadge v-if="task.outcome" :outcome="task.outcome" />
        <Badge
          v-if="task.dependsOn.length > 0"
          variant="outline"
          class="text-xs gap-1 border-amber-500/40 text-amber-600 dark:text-amber-400"
          :title="`依赖 ${task.dependsOn.length} 个前置任务`"
        >
          <Layers class="h-2.5 w-2.5" aria-hidden="true" />
          ×{{ task.dependsOn.length }}
        </Badge>
      </div>
      <div>
        <div class="flex items-start gap-2">
          <p class="min-w-0 flex-1 text-sm font-medium leading-6">
            {{ task.title }}
          </p>
          <Loader2
            v-if="!showStatus && task.status === 'in_progress'"
            aria-label="任务正在执行"
            class="mt-1 size-3.5 shrink-0 text-status-running motion-safe:animate-spin"
          />
        </div>
        <p class="text-xs text-muted-foreground font-mono mt-1">
          {{ shortId(task.runId, 22) }}
        </p>
      </div>
      <div
        class="flex items-center gap-2 text-xs text-muted-foreground flex-wrap"
      >
        <span v-if="task.assignedTo" class="flex items-center gap-1">
          <template v-if="managerName">
            <Crown class="h-3 w-3" aria-hidden="true" />
            <span>{{ managerName }}</span>
          </template>
          <template v-else>
            <User class="h-3 w-3" aria-hidden="true" />
            {{ task.assignedTo }}
          </template>
          <span v-if="workerTeam" class="text-muted-foreground/60">
            · {{ workerTeam }}
          </span>
        </span>
        <span class="flex items-center gap-1">
          <Clock class="h-3 w-3" aria-hidden="true" />
          {{ displayTime(task.createdAt) }}
        </span>
      </div>
      <!-- 会话维度（F4.1）：来源空间可点直达，且不触发卡片自身的点击 -->
      <button
        v-if="task.roomId"
        type="button"
        title="打开来源空间会话"
        class="flex items-center gap-1 text-xs text-muted-foreground/70 hover:text-foreground transition-colors"
        @click.stop="openChatRoom(task.roomId)"
      >
        <MessageSquare class="h-2.5 w-2.5" aria-hidden="true" />
        <span class="font-mono truncate">{{ shortId(task.roomId, 24) }}</span>
      </button>
    </CardContent>
  </Card>
</template>
