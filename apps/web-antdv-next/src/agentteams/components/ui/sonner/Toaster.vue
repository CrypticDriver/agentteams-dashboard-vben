<script setup lang="ts">
// 空壳：原版这里挂的是 sonner 的 <Toaster />。移植后提示统一走宿主的全局消息
// （见 PORTING-GUIDE 的 toast 映射），不需要额外的挂载点；保留导出只是为了让
// `import { Toaster } from '@/components/ui/sonner'` 继续成立。
defineOptions({ inheritAttrs: false });
</script>

<template>
  <span v-if="false"></span>
</template>
