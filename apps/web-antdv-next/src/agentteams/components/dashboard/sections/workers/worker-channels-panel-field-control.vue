<script setup lang="ts">
import type { ChannelField } from './worker-channels-panel';

import { computed, nextTick } from 'vue';

import { Input } from '@/components/ui/input';

import { localize } from './worker-channels-panel';

const props = defineProps<{
  field: ChannelField;
  value?: unknown;
}>();

const emit = defineEmits<{
  change: [value: unknown];
}>();

const JSON_PLACEHOLDER =
  'JSON 对象，如：{"!room:example.org": {"require_mention": true}}';

// 受控 select 的值不在候选里时，原版落在第一项（空）上，草稿不变。
const selectValue = computed(() => {
  const current = String(props.value ?? '');
  return (props.field.options ?? []).includes(current) ? current : '';
});

const listText = computed(() =>
  Array.isArray(props.value)
    ? props.value.map(String).join(', ')
    : String(props.value ?? ''),
);

const jsonText = computed(() => {
  const { value } = props;
  return value === null ||
    value === undefined ||
    (typeof value === 'object' && Object.keys(value).length === 0)
    ? ''
    : JSON.stringify(value, null, 2);
});

const inputType = computed(() => {
  if (props.field.type === 'number') return 'number';
  if (props.field.type === 'password') return 'password';
  return 'text';
});

function onList(t: string) {
  emit(
    'change',
    t.trim() === ''
      ? []
      : t
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
  );
}

function onJson(event: Event) {
  const target = event.target as HTMLTextAreaElement;
  const t = target.value.trim();
  if (t === '') {
    emit('change', {});
  } else {
    try {
      emit('change', JSON.parse(t));
    } catch {
      // 非法 JSON 不入 draft（输入显示回退到上次有效值）
    }
  }
  void nextTick(() => {
    if (target.value !== jsonText.value) target.value = jsonText.value;
  });
}

function onText(t: string) {
  if (props.field.type === 'number') {
    emit('change', t === '' ? '' : Number(t));
    return;
  }
  emit('change', t);
}
</script>

<template>
  <input
    v-if="props.field.type === 'switch'"
    type="checkbox"
    class="h-4 w-4"
    :checked="props.value === true"
    @change="emit('change', ($event.target as HTMLInputElement).checked)"
  />
  <select
    v-else-if="props.field.type === 'select'"
    class="h-8 w-full rounded-md border bg-transparent px-2 text-xs"
    :value="selectValue"
    @change="emit('change', ($event.target as HTMLSelectElement).value)"
  >
    <option value="">（空）</option>
    <option v-for="o in props.field.options ?? []" :key="o" :value="o">
      {{ o }}
    </option>
  </select>
  <Input
    v-else-if="props.field.type === 'list'"
    type="text"
    class="h-8 text-xs"
    :value="listText"
    :placeholder="
      localize(props.field.placeholder) ||
      '逗号分隔，如：@alice:example.org, @bob:example.org'
    "
    @update:value="onList"
  />
  <textarea
    v-else-if="props.field.type === 'json'"
    class="h-20 w-full rounded-md border bg-transparent px-2 py-1 font-mono text-xs"
    :value="jsonText"
    :placeholder="JSON_PLACEHOLDER"
    @input="onJson"
  ></textarea>
  <Input
    v-else
    :type="inputType"
    class="h-8 text-xs"
    :value="String(props.value ?? '')"
    :placeholder="localize(props.field.placeholder)"
    @update:value="onText"
  />
</template>
