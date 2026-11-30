<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { computed, ref } from 'vue';

import { cn } from '@/lib/utils';

import { useControlledSync } from '../_shared/use-text-field';

const props = withDefaults(
  defineProps<{
    /** 仅 checkbox / radio：`v-model:checked`。 */
    checked?: boolean;
    class?: ClassProp;
    /** `v-model:value`。不传则为非受控（配合 `defaultValue` 或原生行为）。 */
    value?: null | number | string;
    /** `v-model:value.number` / `.trim` 由 Vue 注入，无需手传。 */
    valueModifiers?: Record<string, boolean>;
  }>(),
  {
    checked: undefined,
    class: undefined,
    value: undefined,
    valueModifiers: undefined,
  },
);

const emit = defineEmits<{
  'update:checked': [checked: boolean];
  'update:value': [value: string];
}>();

const el = ref<HTMLInputElement | null>(null);

// 只在调用方真的传了 value / checked 时才绑定，否则保持原生非受控行为。
const bound = computed(() => {
  const out: { checked?: boolean; value?: number | string } = {};
  if (props.value !== undefined) out.value = props.value ?? '';
  if (props.checked !== undefined) out.checked = props.checked;
  return out;
});

const syncAfterEmit = useControlledSync(
  el,
  () => props.value,
  () => Object.keys(props.valueModifiers ?? {}).length > 0,
);

function onInput(event: Event) {
  const target = event.target as HTMLInputElement;
  emit('update:value', target.value);
  syncAfterEmit();
}

function onChange(event: Event) {
  const target = event.target as HTMLInputElement;
  if (target.type === 'checkbox' || target.type === 'radio') {
    emit('update:checked', target.checked);
  }
}

defineExpose({
  blur: () => el.value?.blur(),
  /** 原生 input 元素（原版 `ref` 拿到的就是它）。 */
  el,
  focus: (options?: FocusOptions) => el.value?.focus(options),
  select: () => el.value?.select(),
});
</script>

<template>
  <input
    ref="el"
    data-slot="input"
    v-bind="bound"
    :class="
      cn(
        'file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input flex h-9 min-h-11 w-full min-w-0 rounded-md border bg-transparent px-3 py-1 text-base shadow-xs transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm sm:min-h-9',
        'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]',
        'aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive',
        props.class,
      )
    "
    @input="onInput"
    @change="onChange"
  />
</template>
