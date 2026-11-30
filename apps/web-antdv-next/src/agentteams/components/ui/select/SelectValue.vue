<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { computed, inject, useSlots } from 'vue';

import { cn } from '@/lib/utils';

import { flattenSlot, SlotOutlet } from '../_shared/slot';
import { isEmptyValue, SELECT_KEY } from './context';

/**
 * 显示当前选中项（与 Radix 一致）：
 * 1. 没有选中值（`undefined` / `''`）且传了 `placeholder` → 显示 placeholder；
 * 2. 否则自己的默认插槽有内容 → 显示默认插槽；
 * 3. 否则显示选中条目的完整内容（SelectItem 默认插槽里的一切，含图标）。
 */
const props = withDefaults(
  defineProps<{ class?: ClassProp; placeholder?: string }>(),
  { class: undefined, placeholder: undefined },
);

const found = inject(SELECT_KEY, undefined);
if (!found) {
  throw new Error('<SelectValue> 必须放在 <Select> 里面');
}
const context = found;
const slots = useSlots();

const empty = computed(() => isEmptyValue(context.value.value));
const selectedItem = computed(() => {
  void context.itemsVersion.value;
  const current = context.value.value;
  if (isEmptyValue(current)) return undefined;
  for (const record of context.items.values()) {
    if (record.value === current) return record;
  }
  return undefined;
});

function hasOwnContent(): boolean {
  return flattenSlot(slots.default?.()).length > 0;
}
</script>

<template>
  <span
    data-slot="select-value"
    :class="cn('', props.class)"
    style="pointer-events: none"
  >
    <template v-if="empty && placeholder !== undefined">
      {{ placeholder }}
    </template>
    <slot v-else-if="hasOwnContent()"></slot>
    <SlotOutlet
      v-else-if="selectedItem"
      :slots="selectedItem.slots"
      :version="context.itemsVersion.value"
    />
  </span>
</template>
