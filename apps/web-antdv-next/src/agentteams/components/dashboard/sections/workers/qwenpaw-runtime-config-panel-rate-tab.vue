<script setup lang="ts">
import type {
  EditMap,
  EditValue,
  Rc,
} from '@/lib/qwenpaw-runtime-config-model';

import { Input } from '@/components/ui/input';

import { valueOf } from './qwenpaw-runtime-config-panel';
import FieldRow from './qwenpaw-runtime-config-panel-field-row.vue';
import SectionCard from './qwenpaw-runtime-config-panel-section-card.vue';

const props = defineProps<{
  canWrite: boolean;
  config: Rc;
  edits: EditMap;
  noWrite: boolean;
}>();

const emit = defineEmits<{ edit: [key: string, value: EditValue] }>();

const ROWS = [
  {
    key: 'llm_max_concurrent',
    label: 'LLM 并发上限',
    hint: 'llm_max_concurrent · 1..10000',
    aria: 'LLM 并发上限',
    min: 1,
    max: 10_000,
  },
  {
    key: 'llm_max_qpm',
    label: 'LLM QPM',
    hint: '每分钟请求上限，0=不限制',
    aria: 'LLM QPM',
    min: 0,
    max: 1_000_000,
  },
  {
    key: 'llm_rate_limit_pause',
    label: '限速等待（秒）',
    hint: '触发限速时等待秒数',
    aria: '限速等待',
    min: 0,
    max: 3600,
  },
  {
    key: 'llm_rate_limit_jitter',
    label: '限速抖动（秒）',
    hint: '限速等待的随机抖动',
    aria: '限速抖动',
    min: 0,
    max: 3600,
  },
  {
    key: 'llm_acquire_timeout',
    label: '槽位获取超时（秒）',
    hint: 'llm_acquire_timeout',
    aria: '槽位获取超时',
    min: 1,
    max: 3600,
  },
] as const;
</script>

<template>
  <SectionCard>
    <p v-if="!props.canWrite" class="mb-2 text-xs text-muted-foreground">
      L1-only 字段——需要 Controller 管理 token。
    </p>
    <FieldRow
      v-for="row in ROWS"
      :key="row.key"
      :label="row.label"
      :hint="row.hint"
    >
      <Input
        type="number"
        :min="row.min"
        :max="row.max"
        :aria-label="row.aria"
        class="h-9 w-36 font-mono text-sm"
        :disabled="props.noWrite"
        :value="valueOf(props.edits, row.key, props.config[row.key])"
        @update:value="emit('edit', row.key, $event)"
      />
    </FieldRow>
  </SectionCard>
</template>
