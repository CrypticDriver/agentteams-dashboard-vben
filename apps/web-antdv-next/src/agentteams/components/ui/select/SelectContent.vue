<script setup lang="ts">
import type { SelectContentProps } from './context';

import { inject, provide } from 'vue';

import { useRegisterContent } from '../_shared/content-registry';
import { SELECT_KEY, SELECT_MODE_KEY } from './context';

/**
 * 不在原地渲染：
 * - 打开时，内容由 SelectTrigger 所在的 antd 弹层渲染（`div[data-slot=select-content]`，
 *   `class`、其余属性与事件监听都落在这个 div 上）；
 * - 同时把插槽在"只登记"模式下渲染到一个不挂进文档的节点里，让条目把自己的 value /
 *   内容登记给 Select——这样没打开时 SelectValue 也能显示选中项（Radix 也是这么做的）。
 */
defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<SelectContentProps>(), {
  align: 'start',
  class: undefined,
  position: 'popper',
  side: 'bottom',
  sideOffset: 0,
});

const context = inject(SELECT_KEY, undefined);
if (!context) {
  throw new Error('<SelectContent> 必须放在 <Select> 里面');
}
useRegisterContent(context.registry, props);
provide(SELECT_MODE_KEY, 'collect');

const sink = document.createElement('div');
</script>

<template>
  <Teleport :to="sink">
    <slot></slot>
  </Teleport>
</template>
