<script lang="ts">
const STEPS_KEY = 'agentteams-welcome-steps-done';
const COMPLETED_STEPS_KEY = `${STEPS_KEY}_progress`;

function readDone(): boolean {
  try {
    return localStorage.getItem(STEPS_KEY) === '1';
  } catch {
    return false;
  }
}

function markDone(): void {
  try {
    localStorage.setItem(STEPS_KEY, '1');
  } catch {
    /* localStorage unavailable */
  }
}

function readCompletedSteps(): Record<number, boolean> {
  try {
    const raw = localStorage.getItem(COMPLETED_STEPS_KEY);
    return raw ? (JSON.parse(raw) as Record<number, boolean>) : {};
  } catch {
    return {};
  }
}

function saveCompletedSteps(completed: Record<number, boolean>): void {
  try {
    localStorage.setItem(COMPLETED_STEPS_KEY, JSON.stringify(completed));
  } catch {
    /* localStorage unavailable */
  }
}
</script>

<script setup lang="ts">
/**
 * 三步引导（PRD F8.2 / F8.3 / 方案 v3 C-7）：
 * ① 加入/打开协作空间 → ② 挑一个模板循环 → ③ 发第一条任务消息。
 * 每步支持完成态勾选并持久化（localStorage）；内置示例空间提供不依赖
 * 外部资源的离线全闭环演练（接力卡、审查报告卡、人工干预卡）。
 */
import type { Component } from 'vue';

import { computed, ref } from 'vue';

import { Button } from '@/components/ui/button';
import { useSectionStore } from '@/lib/section-store';
import {
  Check,
  CheckCircle2,
  MessageSquare,
  PlayCircle,
  RefreshCcw,
  Send,
  Sparkles,
} from '@lucide/vue';

import DemoSpaceDialog from './demo-space-dialog.vue';

const props = defineProps<{ visible: boolean }>();

const dismissed = ref(readDone());
const completedSteps = ref<Record<number, boolean>>(readCompletedSteps());
const demoOpen = ref(false);

function setActive(sectionId: string) {
  useSectionStore.getState().setActiveSection(sectionId);
}

function finish() {
  markDone();
  dismissed.value = true;
}

function toggleStep(index: number) {
  const prev = completedSteps.value;
  const next = { ...prev, [index]: !prev[index] };
  saveCompletedSteps(next);
  completedSteps.value = next;
}

function handleCompleteAll() {
  const next = { 0: true, 1: true, 2: true };
  completedSteps.value = next;
  saveCompletedSteps(next);
}

const steps: Array<{
  go: string;
  goLabel: string;
  hint: string;
  icon: Component;
  title: string;
}> = [
  {
    icon: MessageSquare,
    title: '① 打开协作空间',
    hint: '空间 = 和 Agent 一起干活的房间',
    go: 'chat',
    goLabel: '进入空间',
  },
  {
    icon: RefreshCcw,
    title: '② 挑一个模板循环',
    hint: '流程画一次，复用无数次（可选）',
    go: 'loops',
    goLabel: '浏览模板',
  },
  {
    icon: Send,
    title: '③ 发第一条任务消息',
    hint: '@Agent 说清做什么，接力开始',
    go: 'chat',
    goLabel: '去发消息',
  },
];

const allCompleted = computed(() =>
  [0, 1, 2].every((i) => completedSteps.value[i]),
);

function isDone(idx: number): boolean {
  return Boolean(completedSteps.value[idx]);
}

function goStep(idx: number, go: string) {
  toggleStep(idx);
  setActive(go);
}
</script>

<template>
  <template v-if="props.visible && !dismissed">
    <div
      class="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-3"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <Sparkles class="h-4 w-4 text-emerald-500" aria-hidden="true" />
          <p class="text-sm font-semibold">
            三步跑通第一个闭环
            <span
              v-if="allCompleted"
              class="ml-2 text-xs font-normal text-emerald-600 dark:text-emerald-400"
            >
              （已全部完成，棒！）
            </span>
          </p>
        </div>
        <div class="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            class="h-6 px-2 text-xs gap-1"
            @click="demoOpen = true"
          >
            <PlayCircle class="h-3.5 w-3.5" aria-hidden="true" />
            离线体验示例闭环 (免后端)
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="h-6 px-2 text-xs"
            @click="finish"
          >
            跳过（不再显示）
          </Button>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-2">
        <div
          v-for="(step, idx) in steps"
          :key="step.title"
          :class="`rounded-md border p-3 space-y-2 transition-colors ${
            isDone(idx)
              ? 'border-emerald-500/40 bg-emerald-500/10'
              : 'border-border/60 bg-background/40'
          }`"
        >
          <div class="flex items-start justify-between gap-1">
            <p class="text-xs font-medium flex items-center gap-1.5">
              <component
                :is="step.icon"
                class="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                aria-hidden="true"
              />
              <span
                :class="isDone(idx) ? 'line-through text-muted-foreground' : ''"
              >
                {{ step.title }}
              </span>
            </p>
            <!-- 原版未写 type（不在表单内，行为与 type="button" 相同）。 -->
            <button
              type="button"
              :class="`h-4 w-4 rounded border flex items-center justify-center transition-colors shrink-0 ${
                isDone(idx)
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-muted-foreground/40 hover:border-foreground'
              }`"
              :title="isDone(idx) ? '取消已完成' : '标记为此步骤已完成'"
              :aria-label="`标记第 ${idx + 1} 步为${isDone(idx) ? '未完成' : '已完成'}`"
              @click="toggleStep(idx)"
            >
              <Check
                v-if="isDone(idx)"
                class="h-3 w-3 stroke-[3]"
                aria-hidden="true"
              />
            </button>
          </div>

          <p class="text-xs text-muted-foreground">{{ step.hint }}</p>

          <div class="flex items-center gap-2 pt-1">
            <Button
              :variant="isDone(idx) ? 'secondary' : 'outline'"
              size="sm"
              class="h-6 px-2 text-xs"
              @click="goStep(idx, step.go)"
            >
              {{ isDone(idx) ? '再次前往' : step.goLabel }}
            </Button>
            <span
              v-if="isDone(idx)"
              class="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-medium"
            >
              <CheckCircle2 class="h-3 w-3" aria-hidden="true" />
              已完成
            </span>
          </div>
        </div>
      </div>
    </div>

    <DemoSpaceDialog
      v-model:open="demoOpen"
      @complete-all-steps="handleCompleteAll"
    />
  </template>
</template>
