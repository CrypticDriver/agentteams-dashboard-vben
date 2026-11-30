<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { computed, ref } from 'vue';

import { cn } from '@/lib/utils';

import { useControlledSync } from '../_shared/use-text-field';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    /** `v-model:value`。不传则为非受控。 */
    value?: null | string;
    valueModifiers?: Record<string, boolean>;
  }>(),
  { class: undefined, value: undefined, valueModifiers: undefined },
);

const emit = defineEmits<{ 'update:value': [value: string] }>();

const el = ref<HTMLTextAreaElement | null>(null);

const bound = computed(() =>
  props.value === undefined ? {} : { value: props.value ?? '' },
);

const syncAfterEmit = useControlledSync(
  el,
  () => props.value,
  () => Object.keys(props.valueModifiers ?? {}).length > 0,
);

function onInput(event: Event) {
  emit('update:value', (event.target as HTMLTextAreaElement).value);
  syncAfterEmit();
}

defineExpose({
  blur: () => el.value?.blur(),
  /** 原生 textarea 元素。 */
  el,
  focus: (options?: FocusOptions) => el.value?.focus(options),
  select: () => el.value?.select(),
});
</script>

<template>
  <textarea
    ref="el"
    data-slot="textarea"
    v-bind="bound"
    :class="
      cn(
        'border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 flex field-sizing-content min-h-16 w-full rounded-md border bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        props.class,
      )
    "
    @input="onInput"
  ></textarea>
</template>
