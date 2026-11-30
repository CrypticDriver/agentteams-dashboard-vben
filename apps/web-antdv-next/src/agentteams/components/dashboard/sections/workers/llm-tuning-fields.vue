<script setup lang="ts">
import type {
  LlmTuningGroup,
  LlmTuningKey,
  LlmTuningRecord,
} from '@/lib/llm-tuning';

import { Input } from '@/components/ui/input';
import {
  LLM_TUNING_FIELDS,
  LLM_TUNING_GROUP_LABELS,
  validateLlmTuningValue,
} from '@/lib/llm-tuning';

const props = defineProps<{
  disabled?: boolean;
  idPrefix: string;
  values: LlmTuningRecord;
}>();

const emit = defineEmits<{
  change: [key: LlmTuningKey, value: string];
}>();

const GROUP_ORDER: readonly LlmTuningGroup[] = ['startup', 'stream'];

function fieldsOf(group: LlmTuningGroup) {
  return LLM_TUNING_FIELDS.filter((field) => field.group === group);
}
</script>

<template>
  <div class="space-y-3">
    <div v-for="group in GROUP_ORDER" :key="group" class="space-y-1.5">
      <p class="text-xs font-medium text-muted-foreground">
        {{ LLM_TUNING_GROUP_LABELS[group] }}
      </p>
      <div class="grid grid-cols-2 gap-2">
        <label
          v-for="field in fieldsOf(group)"
          :key="field.key"
          class="space-y-1"
        >
          <span class="text-xs text-muted-foreground">
            {{ field.label }}{{ field.unit ? `（${field.unit}）` : '' }}
          </span>
          <Input
            :id="`${props.idPrefix}-${field.key}`"
            type="number"
            :min="0"
            step="any"
            :disabled="props.disabled"
            :aria-invalid="
              validateLlmTuningValue(props.values[field.key]) !== null
            "
            class="h-8 text-xs font-mono"
            :placeholder="
              field.registryDefault ? `默认 ${field.registryDefault}` : '默认'
            "
            :value="props.values[field.key]"
            @update:value="(value: string) => emit('change', field.key, value)"
          />
        </label>
      </div>
    </div>
  </div>
</template>
