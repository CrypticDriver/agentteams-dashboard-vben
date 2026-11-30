<script setup lang="ts">
import type { DataTransferLike, DroppedFile } from '@/lib/files-drop';

import { ref } from 'vue';

import {
  collectDrop,
  dragHasFiles,
  DROP_MAX_BYTES,
  DROP_MAX_FILES,
  snapshotDrop,
} from '@/lib/files-drop';
import { cn } from '@/lib/utils';
import { UploadCloud } from '@lucide/vue';

/** 拖拽上传覆盖层：列表 / 树 / 网格共用；drop → 收集文件（含目录递归）。 */
const props = defineProps<{
  /** 树视图目录行：该目录为上传目标（高亮时不透传区域遮罩）。 */
  dropDir?: null | string;
}>();

const emit = defineEmits<{
  drop: [files: DroppedFile[], truncated: boolean];
}>();

const active = ref(false);

async function handleDrop(e: DragEvent) {
  e.preventDefault();
  active.value = false;
  const snap = snapshotDrop(e.dataTransfer as unknown as DataTransferLike);
  const result = await collectDrop(snap, {
    maxFiles: DROP_MAX_FILES,
    maxBytes: DROP_MAX_BYTES,
  });
  if (result.files.length > 0) emit('drop', result.files, result.truncated);
}

function onDragEnter(e: DragEvent) {
  if (!dragHasFiles(e.dataTransfer as unknown as DataTransferLike)) return;
  e.preventDefault();
  active.value = true;
}

function onDragOver(e: DragEvent) {
  if (!dragHasFiles(e.dataTransfer as unknown as DataTransferLike)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
}

function onDragLeave(e: DragEvent) {
  const current = e.currentTarget as HTMLElement;
  if (current.contains(e.relatedTarget as Node | null)) return;
  active.value = false;
}
</script>

<template>
  <div
    class="relative min-h-0"
    :data-drop-dir="props.dropDir ?? undefined"
    @dragenter="onDragEnter"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="void handleDrop($event)"
  >
    <slot></slot>
    <div
      v-if="active"
      :class="
        cn(
          'pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary/60 bg-background/80 text-sm',
        )
      "
      role="status"
    >
      <UploadCloud class="size-8 text-primary" aria-hidden="true" />
      松开以上传{{ props.dropDir ? `到 ${props.dropDir}/` : '到当前目录' }}
    </div>
  </div>
</template>
