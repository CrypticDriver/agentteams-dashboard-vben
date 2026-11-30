<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { inject } from 'vue';

import { useRegisterContent } from '../_shared/content-registry';
import { DROPDOWN_MENU_SUB_KEY } from './context';

/** 只登记、不渲染：内容由 DropdownMenuSubTrigger 所在的弹层渲染。 */
defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{ class?: ClassProp; sideOffset?: number }>(),
  { class: undefined, sideOffset: 0 },
);

const surface = inject(DROPDOWN_MENU_SUB_KEY, undefined);
if (!surface) {
  throw new Error('<DropdownMenuSubContent> 必须放在 <DropdownMenuSub> 里面');
}
useRegisterContent(surface.registry, props);
</script>

<template>
  <span v-if="false"></span>
</template>
