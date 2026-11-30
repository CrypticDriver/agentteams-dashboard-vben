<script setup lang="ts">
import type {
  DoomStageDraft,
  EditMap,
  EditValue,
  LoopGates,
} from '@/lib/qwenpaw-runtime-config-model';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ChevronDown, ChevronRight, Plus, Trash2 } from '@lucide/vue';

import { boolOf, valueOf } from './qwenpaw-runtime-config-panel';
import FieldRow from './qwenpaw-runtime-config-panel-field-row.vue';
import SectionCard from './qwenpaw-runtime-config-panel-section-card.vue';

const props = defineProps<{
  edits: EditMap;
  gates: LoopGates;
  loopJson: null | string;
  loopJsonOpen: boolean;
  noWrite: boolean;
  stages: DoomStageDraft[];
}>();

const emit = defineEmits<{
  edit: [key: string, value: EditValue];
  stages: [next: DoomStageDraft[]];
  toggleJson: [];
  'update:loopJson': [value: string];
}>();

function patchStage(index: number, patch: Partial<DoomStageDraft>) {
  emit(
    'stages',
    props.stages.map((entry, i) =>
      i === index ? { ...entry, ...patch } : entry,
    ),
  );
}

function removeStage(index: number) {
  emit(
    'stages',
    props.stages.filter((_, i) => i !== index),
  );
}

function addStage() {
  emit('stages', [
    ...props.stages,
    { after: '3', action: 'modify_prompt', prompt: '' },
  ]);
}
</script>

<template>
  <SectionCard title="Default 模式 · gate 管道">
    <div class="space-y-3">
      <div class="rounded-md border p-2">
        <div class="mb-1.5 flex items-center justify-between">
          <span class="text-xs font-medium">迭代限制</span>
          <Switch
            aria-label="启用迭代限制"
            :checked="
              boolOf(
                props.edits,
                'iteration_enabled',
                props.gates.iterationEnabled,
              )
            "
            :disabled="props.noWrite"
            @update:checked="emit('edit', 'iteration_enabled', $event)"
          />
        </div>
        <FieldRow label="最大迭代" hint="1..500；保存时同步 legacy max_iters。">
          <Input
            type="number"
            :min="1"
            :max="500"
            aria-label="迭代上限"
            class="h-9 w-36 font-mono text-sm"
            :disabled="props.noWrite"
            :value="
              valueOf(
                props.edits,
                'iteration_max',
                props.gates.iterationMax ?? 40,
              )
            "
            @update:value="emit('edit', 'iteration_max', $event)"
          />
        </FieldRow>
        <p
          v-if="props.gates.iterationMax === null"
          class="text-xs text-muted-foreground"
        >
          未显式配置——显示运行时默认 40，保存后落库
        </p>
      </div>

      <div class="rounded-md border p-2">
        <div class="mb-1.5 flex items-center justify-between">
          <span class="text-xs font-medium">重复保护</span>
          <Switch
            aria-label="启用重复保护"
            :checked="
              boolOf(props.edits, 'doom_enabled', props.gates.doomEnabled)
            "
            :disabled="props.noWrite"
            @update:checked="emit('edit', 'doom_enabled', $event)"
          />
        </div>
        <div class="grid gap-2 sm:grid-cols-2">
          <FieldRow label="检测窗口" hint="≥2">
            <Input
              type="number"
              :min="2"
              aria-label="重复检测窗口"
              class="h-9 w-28 font-mono text-sm"
              :disabled="props.noWrite"
              :value="
                valueOf(
                  props.edits,
                  'doom_window',
                  props.gates.doomWindow ?? '',
                )
              "
              @update:value="emit('edit', 'doom_window', $event)"
            />
          </FieldRow>
          <FieldRow label="相似度阈值" hint="0..1">
            <Input
              type="number"
              :min="0"
              :max="1"
              :step="0.05"
              aria-label="相似度阈值"
              class="h-9 w-28 font-mono text-sm"
              :disabled="props.noWrite"
              :value="
                valueOf(
                  props.edits,
                  'doom_threshold',
                  props.gates.doomThreshold ?? '',
                )
              "
              @update:value="emit('edit', 'doom_threshold', $event)"
            />
          </FieldRow>
        </div>
        <div class="space-y-1.5">
          <p class="text-xs text-muted-foreground">干预规则</p>
          <div
            v-for="(stage, index) in props.stages"
            :key="index"
            class="flex flex-wrap items-center gap-1.5"
          >
            <Input
              type="number"
              :min="1"
              :aria-label="`重复规则 ${index + 1} 重复次数`"
              class="h-8 w-20 font-mono text-xs"
              :disabled="props.noWrite"
              :value="stage.after"
              @update:value="patchStage(index, { after: $event })"
            />
            <Select
              :value="stage.action"
              :disabled="props.noWrite"
              @update:value="
                patchStage(index, {
                  action: $event as DoomStageDraft['action'],
                })
              "
            >
              <SelectTrigger
                :aria-label="`重复规则 ${index + 1} 动作`"
                class="h-8 w-32 text-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="modify_prompt">注入提醒</SelectItem>
                <SelectItem value="stop">终止任务</SelectItem>
              </SelectContent>
            </Select>
            <Input
              :aria-label="`重复规则 ${index + 1} 提示词`"
              class="h-8 min-w-40 flex-1 text-xs"
              placeholder="提示词（注入提醒必填）"
              :disabled="props.noWrite"
              :value="stage.prompt"
              @update:value="patchStage(index, { prompt: $event })"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="h-8 px-2 text-xs text-red-600"
              :aria-label="`移除重复规则 ${index + 1}`"
              :disabled="props.noWrite"
              @click="removeStage(index)"
            >
              <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            class="h-9 w-full text-xs"
            :disabled="props.noWrite"
            @click="addStage()"
          >
            <Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            添加规则
          </Button>
        </div>
      </div>

      <div class="rounded-md border p-2">
        <div class="mb-1.5 flex items-center justify-between">
          <span class="text-xs font-medium">完成质量检查</span>
          <Switch
            aria-label="启用完成质量检查"
            :checked="
              boolOf(props.edits, 'rubric_enabled', props.gates.rubricEnabled)
            "
            :disabled="props.noWrite"
            @update:checked="emit('edit', 'rubric_enabled', $event)"
          />
        </div>
        <FieldRow label="Rubric 提示词">
          <Textarea
            aria-label="Rubric 提示词"
            :rows="2"
            class="min-h-16 w-full min-w-56 text-xs"
            :disabled="props.noWrite"
            :value="
              valueOf(props.edits, 'rubric_prompt', props.gates.rubricPrompt)
            "
            @update:value="emit('edit', 'rubric_prompt', $event)"
          />
        </FieldRow>
        <FieldRow label="最大干预次数" hint="1..10">
          <Input
            type="number"
            :min="1"
            :max="10"
            aria-label="Rubric 最大干预次数"
            class="h-9 w-28 font-mono text-sm"
            :disabled="props.noWrite"
            :value="
              valueOf(
                props.edits,
                'rubric_interventions',
                props.gates.rubricInterventions ?? '',
              )
            "
            @update:value="emit('edit', 'rubric_interventions', $event)"
          />
        </FieldRow>
      </div>

      <div class="rounded-md border p-2">
        <p class="mb-1 text-xs font-medium">Goal 模式 · 内置参数</p>
        <div class="grid gap-2 sm:grid-cols-2">
          <FieldRow label="最大迭代" hint="1..500">
            <Input
              type="number"
              :min="1"
              :max="500"
              aria-label="Goal 最大迭代"
              class="h-9 w-28 font-mono text-sm"
              :disabled="props.noWrite"
              :value="
                valueOf(
                  props.edits,
                  'goal_max_iterations',
                  props.gates.goalMaxIters ?? '',
                )
              "
              @update:value="emit('edit', 'goal_max_iterations', $event)"
            />
          </FieldRow>
          <FieldRow label="词元预算">
            <Input
              type="number"
              :min="1"
              aria-label="Goal 词元预算"
              class="h-9 w-32 font-mono text-sm"
              :disabled="props.noWrite"
              :value="
                valueOf(
                  props.edits,
                  'goal_max_tokens',
                  props.gates.goalMaxTokens ?? '',
                )
              "
              @update:value="emit('edit', 'goal_max_tokens', $event)"
            />
          </FieldRow>
        </div>
      </div>

      <div class="rounded-md border p-2">
        <p class="mb-1 text-xs font-medium">Mission 模式 · 内置参数</p>
        <div class="grid gap-2 sm:grid-cols-2">
          <FieldRow label="最大迭代" hint="1..100">
            <Input
              type="number"
              :min="1"
              :max="100"
              aria-label="Mission 最大迭代"
              class="h-9 w-28 font-mono text-sm"
              :disabled="props.noWrite"
              :value="
                valueOf(
                  props.edits,
                  'mission_max_iterations',
                  props.gates.missionMaxIters ?? '',
                )
              "
              @update:value="emit('edit', 'mission_max_iterations', $event)"
            />
          </FieldRow>
          <FieldRow label="每个 Story 最大重试次数" hint="0..10">
            <Input
              type="number"
              :min="0"
              :max="10"
              aria-label="Mission 每个 Story 最大重试次数"
              class="h-9 w-28 font-mono text-sm"
              :disabled="props.noWrite"
              :value="
                valueOf(
                  props.edits,
                  'mission_max_retries_per_story',
                  props.gates.missionMaxRetries ?? '',
                )
              "
              @update:value="
                emit('edit', 'mission_max_retries_per_story', $event)
              "
            />
          </FieldRow>
        </div>
        <FieldRow label="验证说明">
          <Input
            aria-label="Mission 验证说明"
            class="h-9 w-full min-w-56 text-sm"
            :disabled="props.noWrite"
            :value="
              valueOf(
                props.edits,
                'mission_verify_instructions',
                props.gates.missionVerifyInstructions,
              )
            "
            @update:value="emit('edit', 'mission_verify_instructions', $event)"
          />
        </FieldRow>
        <FieldRow label="验证命令">
          <Input
            aria-label="Mission 验证命令"
            class="h-9 w-full min-w-56 font-mono text-sm"
            :disabled="props.noWrite"
            :value="
              valueOf(
                props.edits,
                'mission_verify_command',
                props.gates.missionVerifyCommand,
              )
            "
            @update:value="emit('edit', 'mission_verify_command', $event)"
          />
        </FieldRow>
      </div>

      <div class="rounded-md border border-dashed p-2">
        <Button
          type="button"
          variant="link"
          size="sm"
          class="h-auto p-0 text-xs"
          @click="emit('toggleJson')"
        >
          <ChevronDown
            v-if="props.loopJsonOpen"
            class="mr-1 h-3 w-3"
            aria-hidden="true"
          />
          <ChevronRight v-else class="mr-1 h-3 w-3" aria-hidden="true" />
          高级：编辑整块 JSON
        </Button>
        <div v-if="props.loopJsonOpen" class="mt-2">
          <Textarea
            aria-label="loop JSON"
            :rows="10"
            class="min-h-40 w-full font-mono text-xs"
            :disabled="props.noWrite"
            :value="props.loopJson ?? ''"
            @update:value="emit('update:loopJson', $event)"
          />
          <p class="mt-1 text-xs text-muted-foreground">
            loop 为整块替换语义——保存后整个 loop 对象以此 JSON 为准（覆盖上方
            gate 编辑）；loop 变更将通知团队 Leader。
          </p>
        </div>
      </div>
    </div>
  </SectionCard>
</template>
