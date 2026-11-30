<script setup lang="ts">
import type { PanelField } from '@/lib/runtime-section-model';

import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { fieldLabel } from '@/lib/runtime-labels';
import { collectConcreteValues } from '@/lib/runtime-surface';
import { RotateCcw } from '@lucide/vue';

import SchemaField from './schema-field.vue';

const props = defineProps<{
  changedSet: ReadonlySet<string>;
  disabled?: boolean;
  draft: Record<string, unknown>;
  errors?: Record<string, string>;
  field: PanelField;
  initialDraft: Record<string, unknown>;
  values?: Record<string, unknown>;
}>();

const emit = defineEmits<{ change: [key: string, value: unknown] }>();

const star = computed(() => props.field.key.includes('*'));
const value = computed(() =>
  star.value
    ? collectConcreteValues(props.field.key, props.values ?? {})
    : props.draft[props.field.key],
);
const canRevert = computed(
  () => !star.value && props.changedSet.has(props.field.key),
);
</script>

<template>
  <div
    class="flex items-start gap-2 border-b border-border/40 py-2 last:border-0"
  >
    <div class="min-w-0 flex-1">
      <SchemaField
        :field="props.field"
        :value="value"
        :disabled="props.disabled"
        :read-only="star"
        :error="props.errors?.[props.field.key]"
        @change="(next: unknown) => emit('change', props.field.key, next)"
      />
    </div>
    <Button
      v-if="canRevert"
      type="button"
      variant="ghost"
      size="sm"
      class="h-8 shrink-0 px-2 text-xs"
      :disabled="props.disabled"
      :aria-label="`还原 ${fieldLabel(props.field.key, props.field.label)}`"
      @click="
        emit('change', props.field.key, props.initialDraft[props.field.key])
      "
    >
      <RotateCcw class="h-3 w-3" aria-hidden="true" />
      还原
    </Button>
  </div>
</template>
