<script setup lang="ts">
/**
 * 循环预演仿真对话框（方案 v3 F-3）。
 *
 * 解决问题：
 * 循环作者在画布中绘制完成节点与退回条件边后，发布前无法直接感知流转过程与潜在断点。
 * 本组件从 start 出发，基于拓扑连线推导演练执行步骤（Agent/人工/审查/终点），
 * 并动态识别孤立节点或死循环，提供“步骤仿真”逐节点推演动画。
 */
import type { LoopDefinition } from '@/lib/loop-definition';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { simulateLoopDryRun } from '@/lib/loop-definition';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Play,
  RotateCcw,
  Sparkles,
} from '@lucide/vue';

const props = defineProps<{
  definition: LoopDefinition | null;
  open: boolean;
}>();

const emit = defineEmits<{
  /** 原版 `onOpenChange`。 */
  'update:open': [open: boolean];
}>();

const activeStepIndex = ref(0);
const isPlaying = ref(false);

const dryRun = computed(() => {
  if (!props.definition) return null;
  return simulateLoopDryRun(props.definition);
});

function handlePlaySimulation() {
  const run = dryRun.value;
  if (!run || run.steps.length === 0) return;
  isPlaying.value = true;
  activeStepIndex.value = 0;

  let current = 0;
  // 与原版一致：定时器只在走完序列时清除（关闭弹窗不打断）。
  const timer = setInterval(() => {
    current++;
    if (current >= run.steps.length) {
      clearInterval(timer);
      isPlaying.value = false;
    } else {
      activeStepIndex.value = current;
    }
  }, 600);
}
</script>

<template>
  <Dialog
    v-if="props.definition && dryRun"
    :open="props.open"
    @update:open="emit('update:open', $event)"
  >
    <DialogContent
      class="max-w-[95vw] max-h-[85vh] overflow-y-auto sm:max-w-2xl"
    >
      <DialogHeader class="border-b border-border/60 pb-3">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <Sparkles class="h-4 w-4 text-primary" aria-hidden="true" />
            <DialogTitle class="text-base font-semibold">
              循环预演仿真 (Dry Run)
            </DialogTitle>
          </div>
          <Badge
            variant="outline"
            :class="
              dryRun.reachable
                ? 'border-emerald-500/40 text-emerald-600 bg-emerald-500/10'
                : 'border-red-500/40 text-red-600 bg-red-500/10'
            "
          >
            {{ dryRun.reachable ? '拓扑可达 (Reachable)' : '终点不可达' }}
          </Badge>
        </div>
        <DialogDescription class="text-xs text-muted-foreground mt-0.5">
          循环：<span class="font-medium text-foreground">{{
            props.definition.name
          }}</span>
          (v{{ props.definition.version }}) · 推演执行步骤与条件分支
        </DialogDescription>
      </DialogHeader>

      <div class="space-y-4 py-2 text-sm">
        <div
          v-if="dryRun.warnings.length > 0"
          class="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-1 text-xs text-amber-800 dark:text-amber-300"
        >
          <div class="flex items-center gap-1.5 font-medium">
            <AlertTriangle
              class="h-3.5 w-3.5 text-amber-600 shrink-0"
              aria-hidden="true"
            />
            <span>分支与拓扑提示：</span>
          </div>
          <ul class="list-disc pl-5 space-y-0.5">
            <li v-for="w in dryRun.warnings" :key="w">{{ w }}</li>
          </ul>
        </div>

        <div class="flex items-center justify-between">
          <p class="text-xs font-semibold text-muted-foreground">
            推演执行序列（共 {{ dryRun.steps.length }} 步）
          </p>
          <div class="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              class="h-7 text-xs gap-1"
              :disabled="isPlaying"
              @click="handlePlaySimulation"
            >
              <Play class="h-3 w-3" aria-hidden="true" />
              {{ isPlaying ? '仿真推演中...' : '开始步骤仿真' }}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              class="h-7 text-xs gap-1"
              @click="activeStepIndex = 0"
            >
              <RotateCcw class="h-3 w-3" aria-hidden="true" />
              重置
            </Button>
          </div>
        </div>

        <div class="space-y-2">
          <div
            v-for="(step, idx) in dryRun.steps"
            :key="step.nodeId + idx"
            :class="`flex items-center justify-between p-2.5 rounded-md border transition-all text-xs ${
              idx === activeStepIndex
                ? 'border-primary bg-primary/10 ring-1 ring-primary/40 font-medium'
                : idx < activeStepIndex
                  ? 'border-border/60 bg-muted/20 opacity-80'
                  : 'border-border/40 bg-background/50'
            }`"
          >
            <div class="flex items-center gap-2">
              <span class="font-mono text-muted-foreground w-5 text-right">
                {{ step.stepNumber }}.
              </span>
              <span class="font-medium text-foreground">
                {{ step.nodeLabel }}
              </span>
              <Badge variant="outline" class="text-xs px-1.5 py-0">
                {{ step.nodeType }}
              </Badge>
            </div>
            <div class="flex items-center gap-2">
              <span
                v-if="step.assignee"
                class="flex items-center gap-1 text-muted-foreground text-xs"
              >
                <Bot class="h-3 w-3" aria-hidden="true" />
                @{{ step.assignee }}
              </span>
              <CheckCircle2
                v-if="idx < activeStepIndex"
                class="h-3.5 w-3.5 text-status-done shrink-0"
                aria-hidden="true"
              />
              <span
                v-if="idx === activeStepIndex"
                class="text-xs text-primary animate-pulse font-medium"
              >
                执行中
              </span>
            </div>
          </div>
        </div>
      </div>

      <div
        class="flex items-center justify-between border-t border-border/60 pt-3"
      >
        <span class="text-xs text-muted-foreground">
          仿真基于静态拓扑连线推导
        </span>
        <Button variant="outline" size="sm" @click="emit('update:open', false)">
          完成查看
        </Button>
      </div>
    </DialogContent>
  </Dialog>
</template>
