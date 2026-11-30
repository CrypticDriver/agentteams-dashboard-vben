<script setup lang="ts">
import type { PopoverContentProps, PopoverFocusEventName } from './context';

import { inject, onBeforeUnmount } from 'vue';

import { useRegisterContent } from '../_shared/content-registry';
import { POPOVER_KEY } from './context';

/**
 * 只登记、不渲染：内容由 PopoverTrigger / PopoverAnchor 所在的 antd Popover 弹层渲染
 * （`div[data-slot=popover-content]`，`class`、其余属性与事件监听都落在这个 div 上）。
 */
defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<PopoverContentProps>(), {
  align: 'center',
  alignOffset: 0,
  class: undefined,
  collisionPadding: undefined,
  side: 'bottom',
  sideOffset: 4,
});

const emit = defineEmits<{
  /** 关闭后准备把焦点还给触发元素；`preventDefault()` 可阻止。 */
  closeAutoFocus: [event: Event];
  /** 打开后准备把焦点移进面板；`preventDefault()` 可阻止。 */
  openAutoFocus: [event: Event];
}>();

const found = inject(POPOVER_KEY, undefined);
if (!found) {
  throw new Error('<PopoverContent> 必须放在 <Popover> 里面');
}
const context = found;
useRegisterContent(context.registry, props);

function notify(name: PopoverFocusEventName, event: Event): void {
  if (name === 'openAutoFocus') emit('openAutoFocus', event);
  else emit('closeAutoFocus', event);
}
context.notify.value = notify;
onBeforeUnmount(() => {
  if (context.notify.value === notify) context.notify.value = undefined;
});

/** 模板 ref 拿到的是组件实例；面板的 DOM 元素在 `.el`（关闭时为 null）。 */
defineExpose({ el: context.contentEl });
</script>

<template>
  <span v-if="false"></span>
</template>
