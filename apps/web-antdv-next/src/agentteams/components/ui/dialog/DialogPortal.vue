<script setup lang="ts">
/** 兼容壳：传送门由 DialogContent 内部的 antd Modal 负责。 */
defineOptions({ inheritAttrs: false });
</script>

<template>
  <slot></slot>
</template>
