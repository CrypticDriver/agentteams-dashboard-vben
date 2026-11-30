<script setup lang="ts">
import type { SurfaceField } from '@/lib/runtime-surface';

import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';

import { arrayElemType } from './schema-field';

const props = defineProps<{
  disabled?: boolean;
  field: SurfaceField;
  value?: unknown;
}>();

const emit = defineEmits<{ change: [value: unknown] }>();

const rows = computed<unknown[]>(() =>
  Array.isArray(props.value) ? props.value : [],
);
const elemType = computed(() => arrayElemType(props.field, rows.value));
const name = computed(() => props.field.label || props.field.key);

function setRow(index: number, next: unknown) {
  emit(
    'change',
    rows.value.map((row, i) => (i === index ? next : row)),
  );
}

function addRow() {
  emit('change', [
    ...rows.value,
    elemType.value === 'number'
      ? null
      : elemType.value === 'boolean'
        ? false
        : '',
  ]);
}
</script>

<template>
  <div class="space-y-1">
    <div
      v-for="(row, index) in rows"
      :key="index"
      class="flex items-center gap-1"
    >
      <Input
        v-if="elemType === 'number'"
        type="number"
        class="h-8 text-xs"
        :disabled="props.disabled"
        :aria-label="`${name} 第 ${index + 1} 行`"
        :value="typeof row === 'number' ? String(row) : ''"
        @update:value="
          (text: string) => setRow(index, text === '' ? null : Number(text))
        "
      />
      <Switch
        v-else-if="elemType === 'boolean'"
        :disabled="props.disabled"
        :aria-label="`${name} 第 ${index + 1} 行`"
        :checked="row === true"
        @update:checked="(checked: boolean) => setRow(index, checked)"
      />
      <Input
        v-else
        class="h-8 text-xs"
        :disabled="props.disabled"
        :aria-label="`${name} 第 ${index + 1} 行`"
        :value="row === undefined || row === null ? '' : String(row)"
        @update:value="(text: string) => setRow(index, text)"
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        class="h-8 px-2"
        :disabled="props.disabled"
        :aria-label="`删除 ${name} 第 ${index + 1} 行`"
        @click="
          emit(
            'change',
            rows.filter((_, i) => i !== index),
          )
        "
      >
        ×
      </Button>
    </div>
    <Button
      type="button"
      variant="outline"
      size="sm"
      class="h-8 w-full text-xs"
      :disabled="props.disabled"
      @click="addRow"
    >
      添加一行
    </Button>
  </div>
</template>
