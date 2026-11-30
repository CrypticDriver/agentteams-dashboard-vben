<script setup lang="ts">
import type { RecordRow } from './schema-field';

import { ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { recordOf, recordRows, rowsToRecord } from './schema-field';

const props = defineProps<{
  disabled?: boolean;
  label: string;
  value?: unknown;
}>();

const emit = defineEmits<{ change: [value: unknown] }>();

const rows = ref<RecordRow[]>(recordRows(recordOf(props.value)));

watch(
  () => props.value,
  (value) => {
    const normalized = recordOf(value);
    if (
      JSON.stringify(normalized) !== JSON.stringify(rowsToRecord(rows.value))
    ) {
      rows.value = recordRows(normalized);
    }
  },
);

function commit(next: RecordRow[]) {
  rows.value = next;
  emit('change', rowsToRecord(next));
}

function patchRow(index: number, patch: Partial<RecordRow>) {
  commit(rows.value.map((x, i) => (i === index ? { ...x, ...patch } : x)));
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
        class="h-8 flex-[0_1_45%] text-xs"
        :disabled="props.disabled"
        placeholder="键"
        :aria-label="`${props.label} 键 ${index + 1}`"
        :value="row.key"
        @update:value="(key: string) => patchRow(index, { key })"
      />
      <Input
        class="h-8 flex-1 text-xs"
        :disabled="props.disabled"
        placeholder="值"
        :aria-label="`${props.label} 值 ${index + 1}`"
        :value="row.text"
        @update:value="(text: string) => patchRow(index, { text })"
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        class="h-8 px-2"
        :disabled="props.disabled"
        :aria-label="`删除 ${props.label} 第 ${index + 1} 行`"
        @click="commit(rows.filter((_, i) => i !== index))"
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
      @click="commit([...rows, { key: '', text: '' }])"
    >
      添加一行
    </Button>
  </div>
</template>
