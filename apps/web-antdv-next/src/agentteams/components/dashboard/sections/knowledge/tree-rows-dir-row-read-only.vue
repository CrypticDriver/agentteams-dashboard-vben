<script setup lang="ts">
// 顶层目录：只列不展开（插件同款——展开仅限 memory/** 与 digest/**）。
// （原 tree-rows.tsx 的 DirRowReadOnly。）
import type { TreeEntry } from './types';

import { Folder } from '@lucide/vue';

const props = defineProps<{ entry: TreeEntry }>();
</script>

<template>
  <div
    class="flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-xs text-muted-foreground"
    style="padding-left: 22px"
    title="顶层目录只列不展开"
  >
    <Folder class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span class="truncate">{{ props.entry.name }}/</span>
  </div>
</template>
