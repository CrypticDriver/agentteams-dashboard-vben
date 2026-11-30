<script setup lang="ts">
import type { DropdownMenuContentProps } from './context';

import { inject } from 'vue';

import { useRegisterContent } from '../_shared/content-registry';
import { DROPDOWN_MENU_KEY } from './context';

/**
 * 只登记、不渲染：内容由 DropdownMenuTrigger 所在的 antd Dropdown 弹层渲染
 * （`div[data-slot=dropdown-menu-content]`，`class`、其余属性与事件监听都落在这个 div 上）。
 */
defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<DropdownMenuContentProps>(), {
  align: 'center',
  alignOffset: 0,
  class: undefined,
  side: 'bottom',
  sideOffset: 4,
});

const context = inject(DROPDOWN_MENU_KEY, undefined);
if (!context) {
  throw new Error('<DropdownMenuContent> 必须放在 <DropdownMenu> 里面');
}
useRegisterContent(context.registry, props);
</script>

<template>
  <span v-if="false"></span>
</template>
