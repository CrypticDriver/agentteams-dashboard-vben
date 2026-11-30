<script setup lang="ts">
// 示例空间 · 离线全闭环演练（PRD F8.3 / 方案 v3 C-7）：不依赖后端的三张卡演示。
import type { AnswerSendResult } from './chat/confirmation-reply';

import { ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DEMO_INTERVENTION_PAYLOAD,
  DEMO_REVIEW_PAYLOAD,
  DEMO_WORKFLOW_PAYLOAD,
} from '@/lib/demo-space-fixtures';
import { Bot, CheckCircle2, Sparkles, UserCheck } from '@lucide/vue';

import InterventionCard from './chat/intervention-card.vue';
import ReviewReportCard from './chat/review-report-card.vue';
import WorkflowCard from './chat/views/workflow-card.vue';

const props = defineProps<{ open: boolean }>();

const emit = defineEmits<{
  /** 原版 `onCompleteAllSteps?`：点「完成演练并打勾所有步骤」。 */
  completeAllSteps: [];
  /** 原版 `onOpenChange`。 */
  'update:open': [open: boolean];
}>();

const answeredText = ref<null | string>(null);

function handleInterventionAnswer(text: string): AnswerSendResult {
  answeredText.value = text;
  return true;
}

function handleFinish() {
  emit('completeAllSteps');
  emit('update:open', false);
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent
      class="max-w-[95vw] max-h-[85vh] overflow-y-auto sm:max-w-3xl"
    >
      <DialogHeader class="border-b border-border/60 pb-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <Sparkles class="h-5 w-5 text-emerald-500" aria-hidden="true" />
            <div>
              <DialogTitle class="text-base font-semibold">
                示例空间 · 离线全闭环演练
              </DialogTitle>
              <DialogDescription class="text-xs text-muted-foreground mt-0.5">
                房间
                <span class="font-mono text-foreground font-medium">
                  !demo_space:local
                </span>
                · 包含接力卡、审查报告卡与人工干预答复
              </DialogDescription>
            </div>
          </div>
          <div class="flex items-center gap-1.5">
            <Badge
              variant="outline"
              class="text-xs border-emerald-500/40 text-emerald-600 bg-emerald-500/10"
            >
              免后端运行
            </Badge>
            <Badge variant="outline" class="text-xs">已 PII 脱敏</Badge>
          </div>
        </div>
      </DialogHeader>

      <div class="space-y-4 py-2 text-sm">
        <!-- Step 1: Worker 收到任务发出的第一条规划消息 -->
        <div class="flex items-start gap-3">
          <div
            class="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0"
          >
            <Bot class="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <div class="space-y-1.5 max-w-[90%]">
            <div class="flex items-center gap-2">
              <span class="font-medium text-xs">architect_agent</span>
              <span class="text-xs text-muted-foreground">10:00:00</span>
            </div>
            <div
              class="rounded-lg border border-border/60 bg-muted/30 p-3 text-xs leading-relaxed"
            >
              收到用户需求：启动「订单支付回路改造」。已自动分派 3 个专业
              Agent（架构、编码、审查）协同实施。
            </div>
          </div>
        </div>

        <!-- Step 2: 接力卡展示 -->
        <div class="pl-11">
          <p class="text-xs font-semibold text-muted-foreground mb-1.5">
            ① 任务流转（接力卡 Workflow Card）
          </p>
          <WorkflowCard :payload="DEMO_WORKFLOW_PAYLOAD" />
        </div>

        <!-- Step 3: 审查报告卡展示 -->
        <div class="pl-11">
          <p class="text-xs font-semibold text-muted-foreground mb-1.5">
            ② 质量与安全门禁（审查报告卡 Review Report）
          </p>
          <ReviewReportCard :payload="DEMO_REVIEW_PAYLOAD" />
        </div>

        <!-- Step 4: 人工干预确认卡 -->
        <div class="pl-11 space-y-2">
          <p class="text-xs font-semibold text-muted-foreground">
            ③ 人机回路（人工介入确认卡 HITL Intervention）
          </p>
          <InterventionCard
            :payload="DEMO_INTERVENTION_PAYLOAD"
            :on-answer="handleInterventionAnswer"
          />
          <div
            v-if="answeredText"
            class="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-2 text-xs text-emerald-800 dark:text-emerald-300"
          >
            <UserCheck
              class="h-4 w-4 shrink-0 text-emerald-600 mt-0.5"
              aria-hidden="true"
            />
            <div>
              <span class="font-medium">你已答复：</span>
              <span>{{ answeredText }}</span>
              <span class="ml-2 text-muted-foreground">
                （已自动回写至审计日志与消息流）
              </span>
            </div>
          </div>
        </div>
      </div>

      <div
        class="flex items-center justify-between border-t border-border/60 pt-3"
      >
        <span class="text-xs text-muted-foreground">
          已跑完示例空间完整闭环
        </span>
        <div class="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            @click="emit('update:open', false)"
          >
            关闭
          </Button>
          <Button size="sm" class="gap-1.5" @click="handleFinish">
            <CheckCircle2 class="h-4 w-4" aria-hidden="true" />
            完成演练并打勾所有步骤
          </Button>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>
