<script setup lang="ts">
// 知识库左侧文件树行组件（原 tree-rows.tsx 的 GroupLabel）。
const props = defineProps<{ text: string }>();
</script>

<template>
  <p
    class="px-1.5 pt-1.5 pb-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
  >
    {{ props.text }}
  </p>
</template>
