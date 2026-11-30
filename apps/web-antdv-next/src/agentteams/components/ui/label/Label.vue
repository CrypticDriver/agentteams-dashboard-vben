<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    /** 原生 `for`。 */
    for?: string;
    /** 原版（React）属性名，等价于 `for`，方便直接搬运。 */
    htmlFor?: string;
  }>(),
  { class: undefined, for: undefined, htmlFor: undefined },
);

// 与 Radix Label 一致：双击标签不选中文字（点到标签里的表单控件除外）。
function onMousedown(event: MouseEvent) {
  const target = event.target as HTMLElement | null;
  if (target?.closest('button, input, select, textarea')) return;
  if (!event.defaultPrevented && event.detail > 1) event.preventDefault();
}
</script>

<template>
  <label
    data-slot="label"
    :for="props.for ?? props.htmlFor"
    :class="
      cn(
        'flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50',
        props.class,
      )
    "
    @mousedown="onMousedown"
  >
    <slot></slot>
  </label>
</template>
