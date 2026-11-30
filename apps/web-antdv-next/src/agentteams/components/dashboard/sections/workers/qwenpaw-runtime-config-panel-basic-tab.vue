<script setup lang="ts">
import type {
  EditMap,
  EditValue,
  LoopGates,
  Rc,
} from '@/lib/qwenpaw-runtime-config-model';

import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { num } from '@/lib/qwenpaw-runtime-config-model';

import { asObject, boolOf, valueOf } from './qwenpaw-runtime-config-panel';
import FieldRow from './qwenpaw-runtime-config-panel-field-row.vue';
import SectionCard from './qwenpaw-runtime-config-panel-section-card.vue';

const props = defineProps<{
  config: Rc;
  edits: EditMap;
  extraMemoryBackend: null | string;
  gates: LoopGates;
  noWrite: boolean;
}>();

const emit = defineEmits<{ edit: [key: string, value: EditValue] }>();
</script>

<template>
  <SectionCard>
    <FieldRow
      label="最大迭代"
      hint="单次任务最大 LLM 迭代轮数。唯一编辑入口在 智能体 Loop 设置 → 迭代限制；此处只读展示。"
    >
      <span class="text-sm" data-testid="max-iters">{{
        String(props.gates.iterationMax ?? num(props.config.max_iters) ?? '-')
      }}</span>
    </FieldRow>
    <FieldRow
      label="最大输入长度"
      hint="模型上下文窗口上限（max_input_length，≥1000 词元）。L1-only 键。"
    >
      <Input
        type="number"
        :min="1000"
        aria-label="最大输入长度"
        class="h-9 w-40 font-mono text-sm"
        :disabled="props.noWrite"
        :value="
          valueOf(
            props.edits,
            'max_input_length',
            props.config.max_input_length,
          )
        "
        @update:value="emit('edit', 'max_input_length', $event)"
      />
    </FieldRow>
    <FieldRow label="Shell 超时" hint="单次 shell 命令超时（秒）。L1-only 键。">
      <Input
        type="number"
        :min="1"
        :max="86400"
        aria-label="Shell 超时"
        class="h-9 w-40 font-mono text-sm"
        :disabled="props.noWrite"
        :value="
          valueOf(
            props.edits,
            'shell_command_timeout',
            props.config.shell_command_timeout,
          )
        "
        @update:value="emit('edit', 'shell_command_timeout', $event)"
      />
    </FieldRow>
    <FieldRow
      label="Shell 可执行文件"
      hint="shell_command_executable；留空回退 $SHELL / /bin/sh。"
    >
      <Input
        aria-label="Shell 可执行文件"
        class="h-9 w-56 font-mono text-sm"
        placeholder="默认（/bin/sh）"
        :disabled="props.noWrite"
        :value="
          valueOf(
            props.edits,
            'shell_command_executable',
            props.config.shell_command_executable,
          )
        "
        @update:value="emit('edit', 'shell_command_executable', $event)"
      />
    </FieldRow>
    <FieldRow
      label="自动标题"
      hint="会话自动标题（auto_title_config.enabled）。L1-only 键。"
    >
      <Switch
        aria-label="自动标题"
        :checked="
          boolOf(
            props.edits,
            'auto_title',
            asObject(props.config.auto_title_config).enabled === true,
          )
        "
        :disabled="props.noWrite"
        @update:checked="emit('edit', 'auto_title', $event)"
      />
    </FieldRow>
    <FieldRow
      label="记忆后端"
      hint="memory_manager_backend：remelight=轻量本地记忆，adbpg=AnalyticDB PG。"
    >
      <Select
        :value="
          valueOf(
            props.edits,
            'memory_manager_backend',
            props.config.memory_manager_backend || 'remelight',
          )
        "
        :disabled="props.noWrite"
        @update:value="emit('edit', 'memory_manager_backend', $event)"
      >
        <SelectTrigger aria-label="记忆后端" class="h-9 w-52 text-sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="remelight">remelight（轻量本地）</SelectItem>
          <SelectItem value="adbpg">adbpg（AnalyticDB PG）</SelectItem>
          <SelectItem
            v-if="props.extraMemoryBackend"
            :value="props.extraMemoryBackend"
          >
            {{ props.extraMemoryBackend }}
          </SelectItem>
        </SelectContent>
      </Select>
    </FieldRow>
  </SectionCard>
</template>
