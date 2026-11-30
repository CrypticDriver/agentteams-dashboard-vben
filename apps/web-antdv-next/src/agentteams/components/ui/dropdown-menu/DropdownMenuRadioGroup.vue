<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { provide, toRef } from 'vue';

import { cn } from '@/lib/utils';

import { DROPDOWN_MENU_RADIO_KEY } from './context';

const props = withDefaults(
  defineProps<{ class?: ClassProp; value?: string }>(),
  { class: undefined, value: undefined },
);

const emit = defineEmits<{ 'update:value': [value: string] }>();

provide(DROPDOWN_MENU_RADIO_KEY, {
  // 与 Radix 的 onValueChange 一致：再次点击已选中的项也会通知。
  select: (value) => emit('update:value', value),
  value: toRef(props, 'value'),
});
</script>

<template>
  <div
    role="group"
    data-slot="dropdown-menu-radio-group"
    :class="cn('', props.class)"
  >
    <slot></slot>
  </div>
</template>
