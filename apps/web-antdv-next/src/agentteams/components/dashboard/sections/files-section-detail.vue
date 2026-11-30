<script setup lang="ts">
import type { HumanFileEntry } from '@/lib/human-files-api';

import FileDetailCard from './files/file-detail.vue';

const props = defineProps<{
  canAdmin: boolean;
  childCount: number;
  dirPath: string;
  entry: HumanFileEntry;
  humanName: string;
  path: string;
}>();

const emit = defineEmits<{
  close: [];
  delete: [entry: HumanFileEntry];
  download: [entry: HumanFileEntry];
  edit: [entry: HumanFileEntry];
  move: [entry: HumanFileEntry];
  openDir: [entry: HumanFileEntry];
  rename: [entry: HumanFileEntry];
}>();
</script>

<template>
  <aside class="min-h-0 w-full shrink-0 md:w-[380px]" aria-label="文件详情">
    <FileDetailCard
      :human-name="props.humanName"
      :entry="props.entry"
      :path="props.path"
      :dir-path="props.dirPath"
      :child-count="props.childCount"
      :can-admin="props.canAdmin"
      @close="emit('close')"
      @download="emit('download', $event)"
      @rename="emit('rename', $event)"
      @move="emit('move', $event)"
      @edit="emit('edit', $event)"
      @delete="emit('delete', $event)"
      @open-dir="emit('openDir', $event)"
    />
  </aside>
</template>
