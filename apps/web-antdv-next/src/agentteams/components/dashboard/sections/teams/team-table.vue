<script setup lang="ts">
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import { computed } from 'vue';

import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import ResourceListMenu from '@/components/dashboard/resource-list-menu.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Bot, Eye, UserPlus } from '@lucide/vue';

const props = defineProps<{
  deletingTeamNames: Set<string>;
  getAvailableFor: (
    _teamName: string,
    _currentWorkerNames: string[],
  ) => WorkerResponse[];
  isAddWorkerOpen: (_teamName: string) => boolean;
  teams: TeamResponse[];
}>();

const emit = defineEmits<{
  addWorker: [teamName: string, workerName: string];
  addWorkerPopoverChange: [teamName: string, open: boolean];
  delete: [name: string];
  edit: [team: TeamResponse];
  showTopology: [team: TeamResponse];
  view: [team: TeamResponse];
}>();

const rows = computed(() =>
  props.teams.map((team) => ({
    team,
    isDeleting: props.deletingTeamNames.has(team.name),
    available: props.getAvailableFor(team.name, team.workerNames || []),
  })),
);
</script>

<template>
  <Card class="glass-card overflow-hidden">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>名称</TableHead>
          <TableHead>阶段</TableHead>
          <TableHead>Leader</TableHead>
          <TableHead>成员就绪</TableHead>
          <TableHead class="text-right">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <!-- 整行点击打开团队设置抽屉（右侧 Sheet）；操作列自行阻断冒泡。 -->
        <TableRow
          v-for="{ team, isDeleting, available } in rows"
          :key="team.name"
          class="cursor-pointer"
          :data-testid="`team-row-${team.name}`"
          @click="emit('view', team)"
        >
          <TableCell>
            <div class="flex items-center gap-2">
              <StatusDot :phase="team.phase" />
              <Bot
                class="w-4 h-4 text-emerald-500 shrink-0"
                aria-hidden="true"
              />
              <button
                type="button"
                class="font-medium truncate max-w-[180px] text-left hover:underline"
                @click.stop="emit('view', team)"
              >
                {{ team.name }}
              </button>
            </div>
          </TableCell>
          <TableCell>
            <PhaseBadge kind="team" :phase="team.phase" />
            <span
              v-if="isDeleting"
              role="status"
              class="ml-2 text-xs text-amber-600"
            >
              删除中
            </span>
          </TableCell>
          <TableCell>
            <Tooltip>
              <TooltipTrigger>
                <span class="text-xs truncate max-w-[120px] block cursor-help">
                  {{ team.leaderName || '-' }}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                <p>Leader: {{ team.leaderName || '未指定' }}</p>
                <p>就绪: {{ team.leaderReady ? '是' : '否' }}</p>
              </TooltipContent>
            </Tooltip>
          </TableCell>
          <TableCell>
            <span class="text-xs">
              {{ team.readyWorkers }}/{{ team.totalWorkers }}
            </span>
          </TableCell>
          <TableCell>
            <div class="flex items-center justify-end gap-1" @click.stop>
              <Button
                variant="ghost"
                size="sm"
                class="h-7 w-7 p-0"
                title="查看详情"
                :aria-label="`查看 ${team.name} 详情`"
                @click="emit('view', team)"
              >
                <Eye class="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
              <Popover
                :open="props.isAddWorkerOpen(team.name)"
                @update:open="
                  (open: boolean) =>
                    !isDeleting &&
                    emit('addWorkerPopoverChange', team.name, open)
                "
              >
                <PopoverTrigger>
                  <Button
                    variant="ghost"
                    size="sm"
                    class="h-7 w-7 p-0"
                    title="添加 Worker"
                    :aria-label="`为 ${team.name} 添加 Worker`"
                    :disabled="isDeleting"
                  >
                    <UserPlus class="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent class="w-56 p-2" align="end">
                  <div class="space-y-1">
                    <p
                      class="text-xs font-medium px-2 py-1 text-muted-foreground"
                    >
                      可添加的 Workers
                    </p>
                    <p
                      v-if="available.length === 0"
                      class="text-xs text-muted-foreground px-2 py-2"
                    >
                      没有可添加的 Worker
                    </p>
                    <div v-else class="max-h-40 overflow-y-auto">
                      <button
                        v-for="w in available"
                        :key="w.name"
                        type="button"
                        class="w-full flex items-center gap-2 px-2 py-1.5 text-xs rounded-md hover:bg-muted/50 transition-colors text-left"
                        :disabled="isDeleting"
                        @click="emit('addWorker', team.name, w.name)"
                      >
                        <StatusDot :phase="w.phase" />
                        <Bot
                          class="w-3 h-3 text-emerald-500"
                          aria-hidden="true"
                        />
                        <span class="truncate">{{ w.name }}</span>
                      </button>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
              <ResourceListMenu
                :label="`${team.name} 更多操作`"
                :disabled="isDeleting"
                :items="[
                  {
                    label: '查看拓扑',
                    onSelect: () => emit('showTopology', team),
                  },
                  { label: '编辑', onSelect: () => emit('edit', team) },
                  {
                    label: '删除',
                    onSelect: () => emit('delete', team.name),
                    destructive: true,
                  },
                ]"
              />
            </div>
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </Card>
</template>
