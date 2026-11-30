<script setup lang="ts">
import type { HumanResponse } from '@/lib/agentteams-api';

import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import ResourceListMenu from '@/components/dashboard/resource-list-menu.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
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
import { Eye, UserCheck } from '@lucide/vue';

import { PERMISSION_BADGE_CLASSES, PERMISSION_LABELS } from './human-types';

const props = defineProps<{
  humans: HumanResponse[];
}>();

const emit = defineEmits<{
  delete: [name: string];
  edit: [human: HumanResponse];
  view: [human: HumanResponse];
}>();

function permissionLabel(level: number): string {
  return PERMISSION_LABELS[level] || `L${level}`;
}

// CR 标尺缺省按 2（团队成员）显示，与 controller/插件默认一致
function levelOf(human: HumanResponse): number {
  return human.permissionLevel ?? 2;
}

const ACTION_BUTTON = 'h-8 w-8 p-0 max-sm:h-11 max-sm:w-11';
</script>

<template>
  <Card class="glass-card overflow-hidden">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>用户</TableHead>
          <TableHead>状态</TableHead>
          <TableHead>角色</TableHead>
          <TableHead class="text-right">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow
          v-for="human in props.humans"
          :key="human.name"
          class="cursor-pointer"
          @click="emit('view', human)"
        >
          <TableCell>
            <div class="flex items-center gap-2">
              <StatusDot :phase="human.phase" />
              <UserCheck
                class="w-4 h-4 text-teal-500 shrink-0"
                aria-hidden="true"
              />
              <button
                type="button"
                class="max-w-[180px] truncate text-left font-medium hover:underline"
                @click.stop="emit('view', human)"
              >
                {{ human.displayName || human.name }}
              </button>
              <span
                v-if="human.displayName && human.displayName !== human.name"
                class="text-xs text-muted-foreground truncate max-w-[180px]"
                :title="human.name"
              >
                {{ human.name }}
              </span>
            </div>
          </TableCell>
          <TableCell>
            <PhaseBadge kind="human" :phase="human.phase" />
          </TableCell>
          <TableCell>
            <Badge
              variant="outline"
              :class="`text-xs ${PERMISSION_BADGE_CLASSES[levelOf(human)] || ''}`"
            >
              {{ permissionLabel(levelOf(human)) }}
            </Badge>
          </TableCell>
          <TableCell @click.stop>
            <div class="flex items-center justify-end gap-1">
              <Button
                variant="ghost"
                size="sm"
                :class="ACTION_BUTTON"
                title="查看详情"
                :aria-label="`查看 ${human.name} 详情`"
                @click="emit('view', human)"
              >
                <Eye class="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
              <ResourceListMenu
                :label="`${human.name} 更多操作`"
                :items="[
                  { label: '编辑', onSelect: () => emit('edit', human) },
                  {
                    label: '删除',
                    onSelect: () => emit('delete', human.name),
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
