<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { ref } from 'vue';

import { cn } from '@/lib/utils';

defineOptions({ inheritAttrs: false });

const props = defineProps<{ class?: ClassProp }>();

const viewport = ref<HTMLElement | null>(null);

defineExpose({
  /** 真正滚动的元素（需要 scrollTop / scrollTo 时用它）。 */
  viewport,
});
</script>

<template>
  <!--
    原生滚动实现：根是 flex 纵向容器，视口 `min-h-0 flex-1 overflow-auto`，所以
    `h-*` / `max-h-*` 写在根上都能真的滚起来（Radix 版 max-h 需要额外处理）。
  -->
  <div
    data-slot="scroll-area"
    v-bind="$attrs"
    :class="cn('relative flex flex-col overflow-hidden', props.class)"
  >
    <div
      ref="viewport"
      data-slot="scroll-area-viewport"
      class="at-ui-scroll-viewport focus-visible:ring-ring/50 min-h-0 w-full flex-1 overflow-auto rounded-[inherit] transition-[color,box-shadow] outline-none focus-visible:ring-[3px] focus-visible:outline-1"
    >
      <slot></slot>
    </div>
  </div>
</template>

<style>
.at-ui-scroll-viewport {
  scrollbar-color: hsl(var(--border)) transparent;
  scrollbar-width: thin;
}
</style>
