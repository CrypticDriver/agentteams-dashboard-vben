<script setup lang="ts">
import type { ManagerResponse } from '@/lib/agentteams-api';

import RuntimeBadge from '@/components/dashboard/phase-badge-runtime.vue';
import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import TruncatedId from '@/components/dashboard/truncated-id.vue';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { isLegacyCopaw } from '@/lib/runtime-options';
import { CheckCircle2, Crown, Eye, Pencil, Trash2, XCircle } from '@lucide/vue';

const props = defineProps<{
  index: number;
  manager: ManagerResponse;
  onUpgradeToQwenPaw?: (_manager: ManagerResponse) => void;
}>();

const emit = defineEmits<{
  delete: [name: string];
  edit: [manager: ManagerResponse];
  view: [manager: ManagerResponse];
}>();
</script>

<template>
  <div
    class="manager-card-enter"
    :style="{ animationDelay: `${props.index * 0.03}s` }"
  >
    <Card class="glass-card hover-lift">
      <CardContent class="p-4">
        <div class="flex items-start justify-between mb-3">
          <div class="flex items-center gap-2 min-w-0">
            <StatusDot :phase="props.manager.phase" />
            <Crown
              class="w-5 h-5 text-violet-500 shrink-0"
              aria-hidden="true"
            />
            <span class="font-medium truncate">{{ props.manager.name }}</span>
          </div>
          <PhaseBadge kind="manager" :phase="props.manager.phase" />
        </div>

        <div class="space-y-1.5 text-sm">
          <div class="flex items-center justify-between">
            <span class="text-muted-foreground">模型</span>
            <Tooltip>
              <TooltipTrigger>
                <span
                  class="font-mono text-xs font-semibold truncate ml-2 cursor-help text-foreground"
                >
                  {{ props.manager.model || '-' }}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                完整模型名: {{ props.manager.model || '未设置' }}
              </TooltipContent>
            </Tooltip>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-muted-foreground">运行时</span>
            <RuntimeBadge :runtime="props.manager.runtime || ''" />
          </div>
          <div class="flex items-center justify-between">
            <span class="text-muted-foreground">欢迎消息</span>
            <div
              v-if="props.manager.welcomeSent"
              class="flex items-center gap-1"
            >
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
          </div>
          <div
            v-if="props.manager.matrixUserID"
            class="flex items-center justify-between"
          >
            <span class="text-muted-foreground">Matrix ID</span>
            <TruncatedId
              :value="props.manager.matrixUserID"
              label="Matrix 用户 ID"
            />
          </div>
          <div
            v-if="props.manager.roomID"
            class="flex items-center justify-between"
          >
            <span class="text-muted-foreground">房间 ID</span>
            <TruncatedId :value="props.manager.roomID" label="房间 ID" />
          </div>
        </div>

        <div class="flex items-center gap-1.5 mt-3 pt-3 border-t border-border">
          <Button
            variant="ghost"
            size="sm"
            class="h-7 text-xs flex-1"
            @click="emit('view', props.manager)"
          >
            <Eye class="w-3 h-3 mr-1" aria-hidden="true" />
            详情
          </Button>
          <Button
            v-if="
              isLegacyCopaw(props.manager.runtime) && props.onUpgradeToQwenPaw
            "
            variant="outline"
            size="sm"
            class="h-7 text-xs"
            :aria-label="`升级 ${props.manager.name} 到 QwenPaw`"
            title="升级到 QwenPaw"
            @click="props.onUpgradeToQwenPaw?.(props.manager)"
          >
            升级
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="h-7 text-xs"
            :aria-label="`编辑 ${props.manager.name}`"
            title="编辑"
            @click="emit('edit', props.manager)"
          >
            <Pencil class="w-3 h-3" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="h-7 text-xs text-destructive hover:text-destructive"
            :aria-label="`删除 ${props.manager.name}`"
            title="删除"
            @click="emit('delete', props.manager.name)"
          >
            <Trash2 class="w-3 h-3" aria-hidden="true" />
          </Button>
        </div>
      </CardContent>
    </Card>
  </div>
</template>

<style scoped>
.manager-card-enter {
  animation: manager-card-enter 0.3s ease-out both;
}

@keyframes manager-card-enter {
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
