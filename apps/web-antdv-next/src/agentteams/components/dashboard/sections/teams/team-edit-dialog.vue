<script setup lang="ts">
import type { WorkerResponse } from '@/lib/agentteams-api';
import type { LlmTuningKey } from '@/lib/llm-tuning';

import type { TeamEditForm } from './team-edit-dialog';

import { computed } from 'vue';

import { workerPickerLabel } from '@/components/dashboard/sections/shared/member-picker';
import LlmTuningFields from '@/components/dashboard/sections/workers/llm-tuning-fields.vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { findLlmTuningError, pickLlmTuning } from '@/lib/llm-tuning';

/**
 * 编辑团队（对齐插件配置团队：成员从已有 Worker 选择替换/移除/添加——
 * 编辑没有自动建站语义，界面上选不出的名字 = 不会产生悬空引用）。
 *
 * 接口（对原版）：`open` + `onOpenChange` → `v-model:open`；`value` +
 * `onChange` → `v-model:value`；`onSubmit` → `@submit`。
 */
const props = defineProps<{
  isPending: boolean;
  open: boolean;
  teamName: null | string;
  value: TeamEditForm;
  workers: WorkerResponse[];
}>();

const emit = defineEmits<{
  submit: [];
  'update:open': [open: boolean];
  'update:value': [next: TeamEditForm];
}>();

const workerNames = computed(() => props.value.workerNames ?? []);
// 兜底守卫：从服务端载入的存量成员可能已失效（被删的 Worker）——
// 界面上选不出的幽灵名仍然红标 + 拦提交（防服务端 400 裸奔）。
const missingWorkerNames = computed(() =>
  workerNames.value.filter(
    (name) => !props.workers.some((worker) => worker.name === name),
  ),
);
const workerOptions = computed(() =>
  props.workers
    .filter((worker) => !workerNames.value.includes(worker.name))
    .map((worker) => ({
      value: worker.name,
      label: workerPickerLabel(worker.name, worker.model),
    })),
);

// 团队级 LLM 默认（#146 缺口 3）：成员 Worker 未显式设置时继承。
const llmValues = computed(() => pickLlmTuning(props.value));
const llmError = computed(() => findLlmTuningError(llmValues.value));

function patch(next: Partial<TeamEditForm>) {
  emit('update:value', { ...props.value, ...next });
}

function handleLlmChange(key: LlmTuningKey, next: string) {
  emit('update:value', { ...props.value, [key]: next });
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-lg max-w-[95vw]">
      <DialogHeader>
        <DialogTitle>编辑团队 - {{ props.teamName }}</DialogTitle>
      </DialogHeader>
      <div class="space-y-4 py-4">
        <div class="space-y-2">
          <Label>团队名称</Label>
          <Input
            :value="props.value.teamName || ''"
            placeholder="显示名称"
            @update:value="(next: string) => patch({ teamName: next })"
          />
        </div>
        <div class="space-y-2">
          <Label>描述</Label>
          <Textarea
            :value="props.value.description || ''"
            placeholder="团队描述"
            :rows="3"
            @update:value="(next: string) => patch({ description: next })"
          />
        </div>
        <div class="space-y-1.5">
          <Label>LLM 调优默认（成员 Worker 未设置时继承）</Label>
          <LlmTuningFields
            :values="llmValues"
            :disabled="props.isPending"
            :id-prefix="`team-llm-${props.teamName ?? 'new'}`"
            @change="handleLlmChange"
          />
          <p v-if="llmError" class="text-xs text-red-600 dark:text-red-400">
            {{ llmError.label }}：{{ llmError.message }}
          </p>
        </div>
        <div class="space-y-2">
          <Label>Workers（从已有 Worker 选择）</Label>
          <div v-if="workerNames.length > 0" class="flex flex-wrap gap-1.5">
            <span
              v-for="name in workerNames"
              :key="name"
              :class="`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs ${
                missingWorkerNames.includes(name)
                  ? 'border-red-400 bg-red-500/10 text-red-600 dark:text-red-400'
                  : 'border-border bg-muted/50'
              }`"
            >
              {{ name }}
              <button
                type="button"
                :aria-label="`移除 ${name}`"
                class="text-muted-foreground hover:text-foreground"
                @click="
                  patch({ workerNames: workerNames.filter((w) => w !== name) })
                "
              >
                ×
              </button>
            </span>
          </div>
          <Select
            v-if="workerOptions.length > 0"
            @update:value="
              (name: string) => patch({ workerNames: [...workerNames, name] })
            "
          >
            <SelectTrigger class="w-full">
              <SelectValue placeholder="选择 Worker 添加…" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="option in workerOptions"
                :key="option.value"
                :value="option.value"
              >
                {{ option.label }}
              </SelectItem>
            </SelectContent>
          </Select>
          <p
            v-else-if="workerNames.length > 0"
            class="text-xs text-muted-foreground"
          >
            已无其他可添加的 Worker
          </p>
          <p
            v-if="missingWorkerNames.length > 0"
            class="text-xs text-red-600 dark:text-red-400"
          >
            以下 Worker 不存在：{{
              missingWorkerNames.join('、')
            }}——团队编辑不能引用不存在的 Worker（移除后保存）
          </p>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="emit('update:open', false)">
          取消
        </Button>
        <Button
          :disabled="
            missingWorkerNames.length > 0 || props.isPending || !!llmError
          "
          @click="emit('submit')"
        >
          {{ props.isPending ? '更新中...' : '更新' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
