<script setup lang="ts">
// 知识库左侧文件树行组件（原 tree-rows.tsx 的 TreeRow，递归）。
import type { TreeEntry } from './types';

import { computed } from 'vue';

import { FileText, Folder, FolderOpen, Loader2 } from '@lucide/vue';

defineOptions({ name: 'TreeRowsTreeRow' });

const props = defineProps<{
  depth: number;
  entry: TreeEntry;
  expandedMap: Record<string, TreeEntry[]>;
  loading: Record<string, boolean>;
}>();

const emit = defineEmits<{
  /** 原版 `onDir(dir)`。 */
  dir: [dir: string];
  /** 原版 `onFile(path)`。 */
  file: [path: string];
  /** 原版 `setExpanded(updater)`：与 `expandedMap` 组成受控对。 */
  'update:expandedMap': [value: Record<string, TreeEntry[]>];
}>();

const entries = computed(() => props.expandedMap[props.entry.path]);
const open = computed(() => !!entries.value && entries.value.length > 0);

function onClick() {
  if (props.entry.kind === 'file') emit('file', props.entry.path);
  else if (open.value) {
    emit('update:expandedMap', {
      ...props.expandedMap,
      [props.entry.path]: [],
    });
  } else emit('dir', props.entry.path);
}
</script>

<template>
  <div>
    <button
      type="button"
      class="flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-xs hover:bg-accent"
      :style="{ paddingLeft: `${(props.depth + 1) * 10}px` }"
      @click="onClick"
    >
      <template v-if="props.entry.kind === 'directory'">
        <FolderOpen
          v-if="open"
          class="h-3.5 w-3.5 shrink-0"
          aria-hidden="true"
        />
        <Folder v-else class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      </template>
      <FileText v-else class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span class="truncate">{{ props.entry.name }}</span>
      <Loader2
        v-if="
          props.entry.kind === 'directory' && props.loading[props.entry.path]
        "
        class="ml-auto h-3 w-3 shrink-0 animate-spin"
        aria-hidden="true"
      />
    </button>
    <template v-if="open">
      <TreeRowsTreeRow
        v-for="e in entries ?? []"
        :key="e.path"
        :entry="e"
        :depth="props.depth + 1"
        :loading="props.loading"
        :expanded-map="props.expandedMap"
        @file="(p: string) => emit('file', p)"
        @dir="(d: string) => emit('dir', d)"
        @update:expanded-map="
          (m: Record<string, TreeEntry[]>) => emit('update:expandedMap', m)
        "
      />
    </template>
  </div>
</template>
