<script setup lang="ts">
// 空壳：ScrollArea 用原生滚动条（细滚动条样式内置），不需要单独的滚动条元素。
// 保留导出只是为了让原有 import 继续成立。
defineOptions({ inheritAttrs: false });

defineProps<{ orientation?: 'horizontal' | 'vertical' }>();
</script>

<template>
  <span v-if="false"></span>
</template>
