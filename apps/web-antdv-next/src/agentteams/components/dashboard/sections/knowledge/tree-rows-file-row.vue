<script setup lang="ts">
// 知识库左侧文件树行组件（原 tree-rows.tsx 的 FileRow）。
import type { TreeEntry } from './types';

import { FileText } from '@lucide/vue';

const props = defineProps<{ entry: TreeEntry }>();

const emit = defineEmits<{
  /** 原版 `onFile(path)`。 */
  file: [path: string];
}>();
</script>

<template>
  <button
    type="button"
    class="flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-xs hover:bg-accent"
    style="padding-left: 22px"
    @click="emit('file', props.entry.path)"
  >
    <FileText class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span class="truncate">{{ props.entry.name }}</span>
  </button>
</template>
