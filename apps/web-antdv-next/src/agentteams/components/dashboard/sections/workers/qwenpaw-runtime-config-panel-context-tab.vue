<script setup lang="ts">
import type {
  EditMap,
  EditValue,
  Rc,
} from '@/lib/qwenpaw-runtime-config-model';

import { computed } from 'vue';

import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

import {
  asObject,
  boolOf,
  joinList,
  valueOf,
} from './qwenpaw-runtime-config-panel';
import FieldRow from './qwenpaw-runtime-config-panel-field-row.vue';
import SectionCard from './qwenpaw-runtime-config-panel-section-card.vue';

const props = defineProps<{
  canWrite: boolean;
  config: Rc;
  edits: EditMap;
  extraContextBackend: null | string;
  noWrite: boolean;
}>();

const emit = defineEmits<{ edit: [key: string, value: EditValue] }>();

const light = computed(() => asObject(props.config.light_context_config));
const compact = computed(() => asObject(light.value.context_compact_config));
const pruning = computed(() =>
  asObject(light.value.tool_result_pruning_config),
);
</script>

<template>
  <SectionCard>
    <p v-if="!props.canWrite" class="mb-2 text-xs text-muted-foreground">
      L1-only 字段——需要 Controller 管理 token。
    </p>
    <FieldRow label="上下文后端" hint="context_manager_backend">
      <Select
        :value="
          valueOf(
            props.edits,
            'context_manager_backend',
            props.config.context_manager_backend || 'light',
          )
        "
        :disabled="props.noWrite"
        @update:value="emit('edit', 'context_manager_backend', $event)"
      >
        <SelectTrigger aria-label="上下文后端" class="h-9 w-48 text-sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="light">light（滚动上下文）</SelectItem>
          <SelectItem
            v-if="props.extraContextBackend"
            :value="props.extraContextBackend"
          >
            {{ props.extraContextBackend }}
          </SelectItem>
        </SelectContent>
      </Select>
    </FieldRow>
    <FieldRow label="词元估算除数" hint="词元数 = 字符数 ÷ 该值">
      <Input
        type="number"
        :min="0.5"
        :max="10000"
        :step="0.5"
        aria-label="词元估算除数"
        class="h-9 w-32 font-mono text-sm"
        :disabled="props.noWrite"
        :value="
          valueOf(
            props.edits,
            'token_count_estimate_divisor',
            light.token_count_estimate_divisor,
          )
        "
        @update:value="emit('edit', 'token_count_estimate_divisor', $event)"
      />
    </FieldRow>
    <FieldRow label="压缩启用" hint="context_compact_config.enabled">
      <Switch
        aria-label="压缩启用"
        :checked="
          boolOf(
            props.edits,
            'context_compact_enabled',
            compact.enabled === true,
          )
        "
        :disabled="props.noWrite"
        @update:checked="emit('edit', 'context_compact_enabled', $event)"
      />
    </FieldRow>
    <FieldRow label="压缩阈值比例" hint="(0,1)">
      <Input
        type="number"
        :min="0.05"
        :max="0.99"
        :step="0.05"
        aria-label="压缩阈值比例"
        class="h-9 w-32 font-mono text-sm"
        :disabled="props.noWrite"
        :value="
          valueOf(
            props.edits,
            'compact_threshold_ratio',
            compact.compact_threshold_ratio,
          )
        "
        @update:value="emit('edit', 'compact_threshold_ratio', $event)"
      />
    </FieldRow>
    <FieldRow label="保留阈值比例" hint="(0,1)">
      <Input
        type="number"
        :min="0.05"
        :max="0.99"
        :step="0.05"
        aria-label="保留阈值比例"
        class="h-9 w-32 font-mono text-sm"
        :disabled="props.noWrite"
        :value="
          valueOf(
            props.edits,
            'reserve_threshold_ratio',
            compact.reserve_threshold_ratio,
          )
        "
        @update:value="emit('edit', 'reserve_threshold_ratio', $event)"
      />
    </FieldRow>
    <FieldRow label="工具结果裁剪" hint="tool_result_pruning_config.enabled">
      <Switch
        aria-label="工具结果裁剪"
        :checked="
          boolOf(props.edits, 'pruning_enabled', pruning.enabled === true)
        "
        :disabled="props.noWrite"
        @update:checked="emit('edit', 'pruning_enabled', $event)"
      />
    </FieldRow>
    <FieldRow label="近期保留条数" hint="pruning_recent_n">
      <Input
        type="number"
        :min="0"
        :max="100000"
        aria-label="近期保留条数"
        class="h-9 w-32 font-mono text-sm"
        :disabled="props.noWrite"
        :value="
          valueOf(props.edits, 'pruning_recent_n', pruning.pruning_recent_n)
        "
        @update:value="emit('edit', 'pruning_recent_n', $event)"
      />
    </FieldRow>
    <FieldRow label="旧消息上限（字节）" hint="pruning_old_msg_max_bytes">
      <Input
        type="number"
        :min="0"
        :max="1000000000"
        aria-label="旧消息上限"
        class="h-9 w-36 font-mono text-sm"
        :disabled="props.noWrite"
        :value="
          valueOf(
            props.edits,
            'pruning_old_msg_max_bytes',
            pruning.pruning_old_msg_max_bytes,
          )
        "
        @update:value="emit('edit', 'pruning_old_msg_max_bytes', $event)"
      />
    </FieldRow>
    <FieldRow label="近期消息上限（字节）" hint="pruning_recent_msg_max_bytes">
      <Input
        type="number"
        :min="0"
        :max="1000000000"
        aria-label="近期消息上限"
        class="h-9 w-36 font-mono text-sm"
        :disabled="props.noWrite"
        :value="
          valueOf(
            props.edits,
            'pruning_recent_msg_max_bytes',
            pruning.pruning_recent_msg_max_bytes,
          )
        "
        @update:value="emit('edit', 'pruning_recent_msg_max_bytes', $event)"
      />
    </FieldRow>
    <FieldRow label="offload 保留天数" hint="offload_retention_days">
      <Input
        type="number"
        :min="1"
        :max="3650"
        aria-label="offload 保留天数"
        class="h-9 w-32 font-mono text-sm"
        :disabled="props.noWrite"
        :value="
          valueOf(
            props.edits,
            'offload_retention_days',
            pruning.offload_retention_days,
          )
        "
        @update:value="emit('edit', 'offload_retention_days', $event)"
      />
    </FieldRow>
    <FieldRow label="裁剪豁免扩展名" hint="逗号分隔，如 .md, .json">
      <Input
        aria-label="裁剪豁免扩展名"
        class="h-9 w-56 font-mono text-sm"
        :disabled="props.noWrite"
        :value="
          valueOf(
            props.edits,
            'exempt_file_extensions',
            joinList(pruning.exempt_file_extensions),
          )
        "
        @update:value="emit('edit', 'exempt_file_extensions', $event)"
      />
    </FieldRow>
    <FieldRow label="裁剪豁免工具" hint="逗号分隔">
      <Input
        aria-label="裁剪豁免工具"
        class="h-9 w-56 font-mono text-sm"
        :disabled="props.noWrite"
        :value="
          valueOf(
            props.edits,
            'exempt_tool_names',
            joinList(pruning.exempt_tool_names),
          )
        "
        @update:value="emit('edit', 'exempt_tool_names', $event)"
      />
    </FieldRow>
  </SectionCard>
</template>
