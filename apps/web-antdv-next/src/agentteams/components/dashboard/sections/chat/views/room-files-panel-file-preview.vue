<script setup lang="ts">
import type { RoomFile } from './room-files-panel';

import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { File as FileIcon, FileText, Maximize2, Minimize2 } from '@lucide/vue';

// 原版 room-files-panel.tsx 里的 FilePreview（文件内私有组件）。
// 原版的 onExpandChange 回调改成 expandChange 事件。
const props = defineProps<{ expanded: boolean; file: RoomFile }>();
const emit = defineEmits<{ expandChange: [value: boolean] }>();

const isImage = computed(() => {
  const ext = props.file.filename.split('.').pop()?.toLowerCase();
  return ['gif', 'jpeg', 'jpg', 'png', 'webp'].includes(ext || '');
});
</script>

<template>
  <div v-if="isImage && props.file.downloadUrl" class="p-4">
    <img
      :src="props.file.downloadUrl"
      :alt="props.file.filename"
      :class="`max-w-full rounded border ${props.expanded ? 'max-h-none' : 'max-h-[400px] object-contain'}`"
    />
    <Button
      variant="ghost"
      size="sm"
      class="mt-2 text-xs"
      @click="emit('expandChange', !props.expanded)"
    >
      <Minimize2
        v-if="props.expanded"
        class="mr-1 h-3 w-3"
        aria-hidden="true"
      />
      <Maximize2 v-else class="mr-1 h-3 w-3" aria-hidden="true" />
      {{ props.expanded ? '缩小' : '放大' }}
    </Button>
  </div>

  <div v-else-if="props.file.downloadUrl" class="p-4">
    <a
      :href="props.file.downloadUrl"
      download
      class="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary/90"
    >
      <FileText class="h-4 w-4" aria-hidden="true" />
      下载文件
    </a>
  </div>

  <div v-else class="p-4 text-center text-sm text-muted-foreground">
    <FileIcon class="mx-auto mb-2 h-12 w-12 opacity-30" aria-hidden="true" />
    <p>无法预览此文件类型</p>
  </div>
</template>
