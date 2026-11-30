<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { computed, provide, ref, useId } from 'vue';

import { cn } from '@/lib/utils';

import { TABS_KEY } from './context';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    /** 非受控初值。 */
    defaultValue?: string;
    orientation?: 'horizontal' | 'vertical';
    /** `v-model:value`。 */
    value?: string;
  }>(),
  {
    class: undefined,
    defaultValue: undefined,
    orientation: 'horizontal',
    value: undefined,
  },
);

const emit = defineEmits<{ 'update:value': [value: string] }>();

const inner = ref(props.defaultValue);
const current = computed(() => props.value ?? inner.value);

provide(TABS_KEY, {
  baseId: useId(),
  orientation: computed(() => props.orientation),
  select(value) {
    if (value === current.value) return;
    inner.value = value;
    emit('update:value', value);
  },
  value: current,
});
</script>

<template>
  <div
    data-slot="tabs"
    :data-orientation="props.orientation"
    :class="cn('flex flex-col gap-2', props.class)"
  >
    <slot></slot>
  </div>
</template>
