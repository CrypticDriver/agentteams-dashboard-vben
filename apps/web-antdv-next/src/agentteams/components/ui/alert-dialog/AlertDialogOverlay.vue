<script setup lang="ts">
/** 兼容壳：遮罩由 AlertDialogContent 内部的 antd Modal 负责，这里不渲染任何东西。 */
defineOptions({ inheritAttrs: false });
</script>

<template>
  <span v-if="false"></span>
</template>
