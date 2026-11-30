<script setup lang="ts">
import type { ApprovalLevel } from '@/hooks/use-worker-approval';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  APPROVAL_LEVEL_LABELS,
  useWorkerApproval,
} from '@/hooks/use-worker-approval';
import { AlertTriangle, Info, Loader2, RotateCcw } from '@lucide/vue';

import ApprovalLevelIcon from './worker-approval-control-level-icon.vue';

const props = defineProps<{
  workerName: string;
}>();

const APPROVAL_CARD_LABEL: Record<ApprovalLevel, string> = {
  OFF: '关闭模式',
  AUTO: '自动模式',
  SMART: '智能模式',
  STRICT: '严格模式',
};
const APPROVAL_DESC: Record<ApprovalLevel, string> = {
  OFF: '关闭所有工具审批，所有工具自动执行',
  AUTO: '仅被明确标记为需要审批的工具才会要求审批（默认）',
  SMART: '低风险工具自动放行，中高风险工具需要审批',
  STRICT: '所有工具调用都需要审批，最高安全级别',
};
const APPROVAL_COLOR: Record<ApprovalLevel, string> = {
  OFF: '#52c41a',
  AUTO: '#1890ff',
  SMART: '#faad14',
  STRICT: '#ff4d4f',
};
const LEVEL_ORDER = ['STRICT', 'SMART', 'AUTO', 'OFF'] as const;

const {
  off,
  l2Hint,
  l2HintText,
  loading,
  level,
  saving,
  error,
  setLevel,
  reload,
} = useWorkerApproval(() => props.workerName);

const draft = ref<ApprovalLevel | null>(null);
const effective = computed(() => draft.value ?? level.value);
const changed = computed(
  () => draft.value !== null && effective.value !== level.value,
);

function pick(lv: ApprovalLevel) {
  if (!saving.value) draft.value = lv;
}

async function apply() {
  const target = effective.value;
  if (!target) return;
  const ok = await setLevel(target);
  if (ok) draft.value = null;
}
</script>

<template>
  <div v-if="!off" class="rounded-lg border p-2.5 pt-2.5">
    <div class="mb-1.5 flex flex-wrap items-center gap-2">
      <span
        class="flex items-center gap-1.5 text-xs font-semibold"
        title="QwenPaw 原生「工具执行安全」四模式（设置页同款）"
      >
        <ApprovalLevelIcon lv="AUTO" :size="15" :color="APPROVAL_COLOR.AUTO" />
        工具执行安全
      </span>
      <span
        class="flex flex-basis-full items-center gap-1 text-xs text-blue-500"
      >
        <Info class="size-3.5 shrink-0" aria-hidden="true" />
        配置工具调用的审批策略，控制 Agent 执行工具时的安全级别
      </span>
    </div>
    <div
      v-if="loading"
      class="flex items-center gap-2 py-3 text-xs text-muted-foreground"
    >
      <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      加载工具执行安全...
    </div>
    <p v-else-if="l2Hint" class="py-2 text-xs text-amber-600">
      {{
        l2HintText ?? '工具执行安全级别当前不可读（Controller 升级后自动开放）'
      }}
    </p>
    <template v-else-if="level">
      <div class="grid grid-cols-2 gap-1.5">
        <div
          v-for="lv in LEVEL_ORDER"
          :key="lv"
          class="flex cursor-pointer items-start gap-2 rounded-md p-2 transition-all"
          :style="{
            border: `1px solid ${effective === lv ? APPROVAL_COLOR[lv] : 'var(--border)'}`,
            borderWidth: effective === lv ? '2px' : '1px',
            background: effective === lv ? 'var(--muted)' : 'transparent',
            minWidth: '0',
          }"
          @click="pick(lv)"
        >
          <div class="mt-0.5">
            <ApprovalLevelIcon
              :lv="lv"
              :size="17"
              :color="APPROVAL_COLOR[lv]"
            />
          </div>
          <div class="min-w-0 text-xs leading-snug">
            <div class="text-xs font-bold">{{ APPROVAL_CARD_LABEL[lv] }}</div>
            <div class="text-muted-foreground">{{ APPROVAL_DESC[lv] }}</div>
          </div>
        </div>
      </div>
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <Badge
          variant="secondary"
          class="text-xs"
          :style="{ color: APPROVAL_COLOR[level] }"
        >
          当前模式: {{ APPROVAL_LEVEL_LABELS[level] }}（{{ level }}）
        </Badge>
        <Button
          v-if="changed && effective"
          size="sm"
          :disabled="saving"
          @click="apply"
        >
          <Loader2
            v-if="saving"
            class="mr-1 h-3 w-3 animate-spin"
            aria-hidden="true"
          />
          应用: {{ APPROVAL_CARD_LABEL[effective] }}
        </Button>
        <span v-else class="text-xs text-muted-foreground/60">无变更</span>
        <Button size="sm" variant="ghost" class="h-6 px-2" @click="reload">
          <RotateCcw class="h-3 w-3" aria-hidden="true" />
        </Button>
      </div>
    </template>
    <p v-else class="flex items-center gap-1 py-2 text-xs text-destructive">
      <AlertTriangle class="size-3.5 shrink-0" aria-hidden="true" />
      {{ error ?? '该 Worker 未读到工具执行安全级别' }}
    </p>
    <p v-if="error && level" class="mt-1 text-xs text-destructive">
      {{ error }}
    </p>
  </div>
</template>
