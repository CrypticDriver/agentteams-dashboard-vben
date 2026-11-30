<script setup lang="ts">
import { inject, onBeforeUnmount } from 'vue';

import { POPOVER_KEY } from './context';
import PopoverHost from './PopoverHost.vue';

/**
 * 弹层的定位基准（不带开关行为）。默认插槽里的那个元素就是锚点（等价于原版的
 * `asChild`）；插槽不是单个元素时包一层 `div`。
 */
defineOptions({ inheritAttrs: false });

const context = inject(POPOVER_KEY, undefined);
if (!context) {
  throw new Error('<PopoverAnchor> 必须放在 <Popover> 里面');
}
context.anchorCount.value += 1;
onBeforeUnmount(() => {
  context.anchorCount.value -= 1;
});
</script>

<template>
  <PopoverHost mode="anchor" v-bind="$attrs">
    <slot></slot>
  </PopoverHost>
</template>
