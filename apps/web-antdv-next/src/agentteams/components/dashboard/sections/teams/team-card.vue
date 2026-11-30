<script setup lang="ts">
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import ResourceListMenu from '@/components/dashboard/resource-list-menu.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Bot, Eye, UserPlus } from '@lucide/vue';

const props = defineProps<{
  availableWorkers: WorkerResponse[];
  index: number;
  isAddWorkerOpen: boolean;
  isDeleting: boolean;
  team: TeamResponse;
}>();

const emit = defineEmits<{
  addWorker: [teamName: string, workerName: string];
  addWorkerPopoverChange: [open: boolean];
  delete: [name: string];
  edit: [team: TeamResponse];
  showTopology: [team: TeamResponse];
  view: [team: TeamResponse];
}>();

function handlePopoverChange(open: boolean) {
  if (!props.isDeleting) emit('addWorkerPopoverChange', open);
}
</script>

<template>
  <div
    class="team-card-enter"
    :style="{ animationDelay: `${props.index * 0.03}s` }"
  >
    <Card class="glass-card hover-lift">
      <CardContent class="p-4">
        <div class="flex items-start justify-between mb-3">
          <div class="flex items-center gap-2 min-w-0">
            <StatusDot :phase="props.team.phase" />
            <Bot class="w-5 h-5 text-emerald-500 shrink-0" aria-hidden="true" />
            <button
              type="button"
              class="font-medium truncate text-left hover:underline"
              title="打开团队设置"
              @click="emit('view', props.team)"
            >
              {{ props.team.name }}
            </button>
          </div>
          <PhaseBadge kind="team" :phase="props.team.phase" />
        </div>

        <p
          v-if="props.isDeleting"
          role="status"
          class="mb-3 text-xs font-medium text-amber-600 dark:text-amber-400"
        >
          删除中，等待 Controller 完成任务
        </p>

        <div class="space-y-1.5 text-sm">
          <p
            v-if="props.team.description"
            class="text-muted-foreground text-xs truncate"
          >
            {{ props.team.description }}
          </p>
          <div class="flex items-center justify-between">
            <span class="text-muted-foreground">Leader</span>
            <Tooltip>
              <TooltipTrigger>
                <span class="text-xs truncate ml-2 cursor-help">
                  {{ props.team.leaderName || '-' }}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                <p>Leader: {{ props.team.leaderName || '未指定' }}</p>
                <p>
                  就绪状态: {{ props.team.leaderReady ? '已就绪' : '未就绪' }}
                </p>
              </TooltipContent>
            </Tooltip>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-muted-foreground">成员就绪</span>
            <span class="text-xs">
              {{ props.team.readyWorkers }}/{{ props.team.totalWorkers }}
            </span>
          </div>
        </div>

        <div class="flex items-center gap-1.5 mt-3 pt-3 border-t border-border">
          <Button
            variant="ghost"
            size="sm"
            class="h-7 text-xs flex-1"
            @click="emit('view', props.team)"
          >
            <Eye class="w-3 h-3 mr-1" aria-hidden="true" />
            详情
          </Button>
          <Popover
            :open="props.isAddWorkerOpen"
            @update:open="handlePopoverChange"
          >
            <PopoverTrigger>
              <Button
                variant="ghost"
                size="sm"
                class="h-7 text-xs"
                title="添加 Worker"
                :aria-label="`为 ${props.team.name} 添加 Worker`"
                :disabled="props.isDeleting"
              >
                <UserPlus class="w-3 h-3" aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent class="w-56 p-2" align="end">
              <div class="space-y-1">
                <p class="text-xs font-medium px-2 py-1 text-muted-foreground">
                  可添加的 Workers
                </p>
                <p
                  v-if="props.availableWorkers.length === 0"
                  class="text-xs text-muted-foreground px-2 py-2"
                >
                  没有可添加的 Worker
                </p>
                <div v-else class="max-h-40 overflow-y-auto">
                  <button
                    v-for="w in props.availableWorkers"
                    :key="w.name"
                    type="button"
                    class="w-full flex items-center gap-2 px-2 py-1.5 text-xs rounded-md hover:bg-muted/50 transition-colors text-left"
                    :disabled="props.isDeleting"
                    @click="emit('addWorker', props.team.name, w.name)"
                  >
                    <StatusDot :phase="w.phase" />
                    <Bot class="w-3 h-3 text-emerald-500" aria-hidden="true" />
                    <span class="truncate">{{ w.name }}</span>
                  </button>
                </div>
              </div>
            </PopoverContent>
          </Popover>
          <ResourceListMenu
            :label="`${props.team.name} 更多操作`"
            :disabled="props.isDeleting"
            :items="[
              {
                label: '查看拓扑',
                onSelect: () => emit('showTopology', props.team),
              },
              { label: '编辑', onSelect: () => emit('edit', props.team) },
              {
                label: '删除',
                onSelect: () => emit('delete', props.team.name),
                destructive: true,
              },
            ]"
          />
        </div>
      </CardContent>
    </Card>
  </div>
</template>

<style scoped>
.team-card-enter {
  animation: team-card-enter 0.3s ease-out both;
}

@keyframes team-card-enter {
  from {
    opacity: 0;
    transform: translateY(20px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>
