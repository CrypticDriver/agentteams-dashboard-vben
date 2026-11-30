<script setup lang="ts">
import PopoverHost from './PopoverHost.vue';

/**
 * 默认插槽里的那个元素就是触发元素（等价于原版的 `asChild`），点击切换开关。
 * 插槽不是单个元素（纯文本 / 多个节点）时才包一层 `span.inline-flex`。
 */
defineOptions({ inheritAttrs: false });
</script>

<template>
  <PopoverHost mode="trigger" v-bind="$attrs">
    <slot></slot>
  </PopoverHost>
</template>
