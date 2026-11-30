<script setup lang="ts">
import { provide, toRef } from 'vue';

import { TOOLTIP_PROVIDER_KEY } from './context';

/**
 * 只负责把 `delayDuration`（毫秒）传给后代 Tooltip，自身不渲染 DOM。
 * `skipDelayDuration` / `disableHoverableContent` 接收但不生效。
 */
defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    delayDuration?: number;
    disableHoverableContent?: boolean;
    skipDelayDuration?: number;
  }>(),
  {
    delayDuration: 0,
    disableHoverableContent: false,
    skipDelayDuration: 300,
  },
);

provide(TOOLTIP_PROVIDER_KEY, {
  delayDuration: toRef(props, 'delayDuration'),
});
</script>

<template>
  <slot></slot>
</template>
