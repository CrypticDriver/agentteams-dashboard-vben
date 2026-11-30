<script setup lang="ts">
import type { TooltipContentProps } from './context';

import { inject } from 'vue';

import { useRegisterContent } from '../_shared/content-registry';
import { TOOLTIP_KEY } from './context';

/**
 * 只登记、不渲染：内容由 TooltipTrigger 所在的 antd Tooltip 弹层渲染
 * （`div[data-slot=tooltip-content]`，`class` 与其余属性都落在这个 div 上）。
 */
defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<TooltipContentProps>(), {
  align: 'center',
  class: undefined,
  side: 'top',
  sideOffset: 0,
});

const context = inject(TOOLTIP_KEY, undefined);
if (!context) {
  throw new Error('<TooltipContent> 必须放在 <Tooltip> 里面');
}
useRegisterContent(context.registry, props);
</script>

<template>
  <span v-if="false"></span>
</template>
