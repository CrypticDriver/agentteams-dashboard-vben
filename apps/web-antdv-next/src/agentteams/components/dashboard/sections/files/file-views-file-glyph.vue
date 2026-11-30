<script setup lang="ts">
import type { ClassProp } from '@/components/ui/_shared/types';
import type { HumanFileEntry } from '@/lib/human-files-api';

import { computed } from 'vue';

import { extOf } from '@/lib/files-model';
import { cn } from '@/lib/utils';
import { FileArchive, FileText, Folder, Image as ImageIcon } from '@lucide/vue';

import { ARCHIVE_EXT, IMAGE_EXT } from './file-views';

const props = defineProps<{
  class?: ClassProp;
  entry: HumanFileEntry;
}>();

const icon = computed(() => {
  const ext = extOf(props.entry.name);
  if (props.entry.type === 'directory') return Folder;
  if (IMAGE_EXT.has(ext)) return ImageIcon;
  if (ARCHIVE_EXT.has(ext)) return FileArchive;
  return FileText;
});
</script>

<template>
  <component
    :is="icon"
    :class="
      cn(
        'size-4 shrink-0',
        props.entry.type === 'directory'
          ? 'text-status-info'
          : 'text-muted-foreground',
        props.class,
      )
    "
    aria-hidden="true"
  />
</template>
