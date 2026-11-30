<script setup lang="ts">
import type {
  EditMap,
  EditValue,
  Rc,
} from '@/lib/qwenpaw-runtime-config-model';

import { computed } from 'vue';

import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';

import { boolOf, valueOf } from './qwenpaw-runtime-config-panel';
import FieldRow from './qwenpaw-runtime-config-panel-field-row.vue';
import SectionCard from './qwenpaw-runtime-config-panel-section-card.vue';

const props = defineProps<{
  config: Rc;
  edits: EditMap;
  noWrite: boolean;
}>();

const emit = defineEmits<{ edit: [key: string, value: EditValue] }>();

const retryEnabled = computed(() =>
  boolOf(
    props.edits,
    'llm_retry_enabled',
    props.config.llm_retry_enabled === true,
  ),
);
</script>

<template>
  <SectionCard>
    <FieldRow
      label="启用自动重试"
      hint="LLM 调用失败（限流/超时/5xx）时自动重试。"
    >
      <Switch
        aria-label="启用自动重试"
        :checked="retryEnabled"
        :disabled="props.noWrite"
        @update:checked="emit('edit', 'llm_retry_enabled', $event)"
      />
    </FieldRow>
    <FieldRow label="最大重试次数" hint="llm_max_retries">
      <Input
        type="number"
        :min="1"
        aria-label="最大重试次数"
        class="h-9 w-36 font-mono text-sm"
        :disabled="props.noWrite || retryEnabled === false"
        :value="
          valueOf(props.edits, 'llm_max_retries', props.config.llm_max_retries)
        "
        @update:value="emit('edit', 'llm_max_retries', $event)"
      />
    </FieldRow>
    <FieldRow label="退避基数（秒）" hint="第 n 次重试前等待 ≈ 基数 × 2^(n-1)">
      <Input
        type="number"
        :min="0"
        :step="0.5"
        aria-label="退避基数"
        class="h-9 w-36 font-mono text-sm"
        :disabled="props.noWrite || retryEnabled === false"
        :value="
          valueOf(
            props.edits,
            'llm_backoff_base',
            props.config.llm_backoff_base,
          )
        "
        @update:value="emit('edit', 'llm_backoff_base', $event)"
      />
    </FieldRow>
    <FieldRow label="退避上限（秒）" hint="须 ≥ 退避基数">
      <Input
        type="number"
        :min="0"
        :step="0.5"
        aria-label="退避上限"
        class="h-9 w-36 font-mono text-sm"
        :disabled="props.noWrite || retryEnabled === false"
        :value="
          valueOf(props.edits, 'llm_backoff_cap', props.config.llm_backoff_cap)
        "
        @update:value="emit('edit', 'llm_backoff_cap', $event)"
      />
    </FieldRow>
  </SectionCard>
</template>
