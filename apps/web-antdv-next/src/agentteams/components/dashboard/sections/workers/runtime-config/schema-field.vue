<script setup lang="ts">
import type { SurfaceField } from '@/lib/runtime-surface';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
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
import { isReadOnlyField } from '@/lib/runtime-surface';

import {
  controlKind,
  isMasked,
  MASK,
  objectText,
  readOnlyText,
} from './schema-field';
import AppliesBadge from './schema-field-applies-badge.vue';
import ArrayEditor from './schema-field-array-editor.vue';
import JsonEditor from './schema-field-json-editor.vue';
import RecordEditor from './schema-field-record-editor.vue';

const props = defineProps<{
  disabled?: boolean;
  error?: string;
  field: SurfaceField;
  readOnly?: boolean;
  value?: unknown;
}>();

const emit = defineEmits<{ change: [value: unknown] }>();

const label = computed(() => props.field.label || props.field.key);
const labelText = computed(
  () => `${label.value}${props.field.unit ? `（${props.field.unit}）` : ''}`,
);
const masked = computed(() => isMasked(props.field, props.value));
const placeholder = computed(() => (masked.value ? MASK : undefined));
const locked = computed(() => props.readOnly || isReadOnlyField(props.field));
const kind = computed(() => controlKind(props.field));
const invalid = computed(() => (props.error ? true : undefined));

const plainText = computed(() =>
  masked.value || props.value === undefined || props.value === null
    ? ''
    : String(props.value),
);
const numberText = computed(() =>
  masked.value || typeof props.value !== 'number' ? '' : String(props.value),
);
const listText = computed(() =>
  Array.isArray(props.value) ? props.value.map(String).join(', ') : '',
);

function change(next: unknown) {
  emit('change', next);
}

function changeNumber(text: string) {
  emit('change', text === '' ? null : Number(text));
}

function changeList(text: string) {
  emit(
    'change',
    text
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  );
}
</script>

<template>
  <div v-if="locked" class="space-y-1">
    <div
      class="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
    >
      <span>{{ labelText }}</span>
      <AppliesBadge :applies="props.field.applies" />
      <Badge variant="secondary" class="text-xs">复合结构，暂不支持编辑</Badge>
    </div>
    <pre
      class="max-h-40 overflow-auto rounded-md border bg-muted/20 p-2 text-xs whitespace-pre-wrap break-all"
      v-text="readOnlyText(props.field, props.value)"
    ></pre>
  </div>
  <div v-else class="space-y-1">
    <div
      class="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
    >
      <span>{{ labelText }}</span>
      <AppliesBadge :applies="props.field.applies" />
      <span v-if="props.field.description" class="truncate opacity-70">
        {{ props.field.description }}
      </span>
    </div>
    <Select
      v-if="kind === 'select'"
      :disabled="props.disabled"
      :value="typeof props.value === 'string' ? props.value : undefined"
      @update:value="change"
    >
      <SelectTrigger class="w-full" :aria-label="label">
        <SelectValue :placeholder="placeholder ?? '选择…'" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem
          v-for="option in props.field.enum ?? []"
          :key="option"
          :value="option"
        >
          {{ option }}
        </SelectItem>
      </SelectContent>
    </Select>
    <Input
      v-else-if="kind === 'text'"
      class="h-9 text-sm"
      :disabled="props.disabled"
      :aria-label="label"
      :aria-invalid="invalid"
      :placeholder="placeholder"
      :value="plainText"
      @update:value="change"
    />
    <Input
      v-else-if="kind === 'number'"
      type="number"
      class="h-9 text-sm"
      :disabled="props.disabled"
      :aria-label="label"
      :aria-invalid="invalid"
      :placeholder="placeholder"
      :value="numberText"
      @update:value="changeNumber"
    />
    <Switch
      v-else-if="kind === 'switch'"
      :disabled="props.disabled"
      :aria-label="label"
      :checked="props.value === true"
      @update:checked="change"
    />
    <Input
      v-else-if="kind === 'secret'"
      type="password"
      class="h-9 text-sm"
      :disabled="props.disabled"
      :aria-label="label"
      :aria-invalid="invalid"
      :placeholder="placeholder"
      :value="plainText"
      @update:value="change"
    />
    <ArrayEditor
      v-else-if="kind === 'array'"
      :field="props.field"
      :value="props.value"
      :disabled="props.disabled"
      @change="change"
    />
    <RecordEditor
      v-else-if="kind === 'record'"
      :value="props.value"
      :disabled="props.disabled"
      :label="label"
      @change="change"
    />
    <Textarea
      v-else-if="kind === 'sensitive-object'"
      class="min-h-[64px] font-mono text-xs"
      :disabled="props.disabled"
      :aria-label="label"
      :placeholder="placeholder"
      :value="
        masked || props.value === undefined || props.value === null
          ? ''
          : objectText(props.value)
      "
      @update:value="change"
    />
    <Input
      v-else-if="kind === 'legacy-number'"
      type="number"
      :step="props.field.type === 'float' ? 0.1 : 1"
      class="h-9 text-sm"
      :disabled="props.disabled"
      :aria-label="label"
      :placeholder="placeholder"
      :value="numberText"
      @update:value="changeNumber"
    />
    <Input
      v-else-if="kind === 'string-list'"
      class="h-9 text-sm"
      :disabled="props.disabled"
      :aria-label="label"
      :placeholder="placeholder ?? '逗号分隔'"
      :value="listText"
      @update:value="changeList"
    />
    <JsonEditor
      v-else
      :value="props.value"
      :disabled="props.disabled"
      :error="props.error"
      :masked="masked"
      @change="change"
    />
    <p
      v-if="props.error && props.field.type !== 'object'"
      class="text-xs text-red-600 dark:text-red-400"
    >
      {{ props.error }}
    </p>
  </div>
</template>
