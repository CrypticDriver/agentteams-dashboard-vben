<script setup lang="ts">
/** 原版的传送门包装；这里内容本来就由 antd 弹层传送到 body，直接透传插槽。 */
defineOptions({ inheritAttrs: false });
</script>

<template>
  <slot></slot>
</template>
