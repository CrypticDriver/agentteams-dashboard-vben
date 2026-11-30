<script setup lang="ts">
import type { ManagerResponse } from '@/lib/agentteams-api';

import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import TruncatedId from '@/components/dashboard/truncated-id.vue';
import { Badge } from '@/components/ui/badge';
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { RUNTIME_LABELS } from '@/lib/phase-colors';
import { isLegacyCopaw } from '@/lib/runtime-options';
import { CheckCircle2, Crown, Eye, Pencil, Trash2, XCircle } from '@lucide/vue';

const props = defineProps<{
  managers: ManagerResponse[];
  onUpgradeToQwenPaw?: (_manager: ManagerResponse) => void;
}>();

const emit = defineEmits<{
  delete: [name: string];
  edit: [manager: ManagerResponse];
  view: [manager: ManagerResponse];
}>();
</script>

<template>
  <Card class="glass-card overflow-hidden">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>名称</TableHead>
          <TableHead>阶段</TableHead>
          <TableHead>模型</TableHead>
          <TableHead>运行时</TableHead>
          <TableHead>欢迎消息</TableHead>
          <TableHead>Matrix ID</TableHead>
          <TableHead class="text-right">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <!-- 整行点击打开 Manager 详情抽屉（右侧 Sheet）；操作列自行阻断冒泡。 -->
        <TableRow
          v-for="manager in props.managers"
          :key="manager.name"
          class="cursor-pointer"
          :data-testid="`manager-row-${manager.name}`"
          @click="emit('view', manager)"
        >
          <TableCell>
            <div class="flex items-center gap-2">
              <StatusDot :phase="manager.phase" />
              <Crown
                class="w-4 h-4 text-violet-500 shrink-0"
                aria-hidden="true"
              />
              <button
                type="button"
                class="font-medium truncate max-w-[180px] text-left hover:underline"
                @click.stop="emit('view', manager)"
              >
                {{ manager.name }}
              </button>
            </div>
          </TableCell>
          <TableCell>
            <PhaseBadge kind="manager" :phase="manager.phase" />
          </TableCell>
          <TableCell>
            <Tooltip>
              <TooltipTrigger>
                <span
                  class="font-mono text-xs truncate max-w-[150px] block cursor-help"
                >
                  {{ manager.model || '-' }}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                完整模型名: {{ manager.model || '未设置' }}
              </TooltipContent>
            </Tooltip>
          </TableCell>
          <TableCell>
            <Badge variant="outline" class="text-xs">
              {{ RUNTIME_LABELS[manager.runtime] || manager.runtime || '-' }}
            </Badge>
          </TableCell>
          <TableCell>
            <div v-if="manager.welcomeSent" class="flex items-center gap-1">
              <CheckCircle2
                class="w-3.5 h-3.5 text-green-500"
                aria-hidden="true"
              />
              <span class="text-xs text-green-600 dark:text-green-400">
                已发送
              </span>
            </div>
            <div v-else class="flex items-center gap-1">
              <XCircle
                class="w-3.5 h-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <span class="text-xs text-muted-foreground">未发送</span>
            </div>
          </TableCell>
          <TableCell>
            <TruncatedId
              v-if="manager.matrixUserID"
              :value="manager.matrixUserID"
              label="Matrix 用户 ID"
            />
            <span v-else class="text-xs text-muted-foreground">-</span>
          </TableCell>
          <TableCell>
            <div class="flex items-center justify-end gap-1" @click.stop>
              <Button
                variant="ghost"
                size="sm"
                class="h-7 w-7 p-0"
                title="查看详情"
                :aria-label="`查看 ${manager.name} 详情`"
                @click="emit('view', manager)"
              >
                <Eye class="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
              <Button
                v-if="
                  isLegacyCopaw(manager.runtime) && props.onUpgradeToQwenPaw
                "
                variant="ghost"
                size="sm"
                class="h-7 px-2 text-xs"
                title="升级到 QwenPaw"
                :aria-label="`升级 ${manager.name} 到 QwenPaw`"
                @click="props.onUpgradeToQwenPaw?.(manager)"
              >
                升级
              </Button>
              <Button
                variant="ghost"
                size="sm"
                class="h-7 w-7 p-0"
                title="编辑"
                :aria-label="`编辑 ${manager.name}`"
                @click="emit('edit', manager)"
              >
                <Pencil class="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                class="h-7 w-7 p-0 text-destructive hover:text-destructive"
                title="删除"
                :aria-label="`删除 ${manager.name}`"
                @click="emit('delete', manager.name)"
              >
                <Trash2 class="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            </div>
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </Card>
</template>
