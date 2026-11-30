<script setup lang="ts">
import type { HumanFileEntry } from '@/lib/human-files-api';

import { formatFileSize } from '@/lib/human-files-api';
import { ChevronRight, Download, FileText, Folder } from '@lucide/vue';

const props = defineProps<{
  downloading: boolean;
  entry: HumanFileEntry;
}>();

const emit = defineEmits<{
  download: [];
  openDir: [];
}>();
</script>

<template>
  <li
    v-if="props.entry.type === 'directory'"
    class="flex min-h-[44px] items-center"
  >
    <button
      type="button"
      class="flex min-h-[44px] w-full items-center gap-2 rounded px-1 py-2 text-left hover:bg-accent/50"
      @click="emit('openDir')"
    >
      <Folder class="h-4 w-4 shrink-0 text-status-info" aria-hidden="true" />
      <span class="min-w-0 flex-1 truncate text-sm">{{
        props.entry.name
      }}</span>
      <ChevronRight
        class="h-3.5 w-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
    </button>
  </li>
  <li v-else class="flex min-h-[44px] items-center gap-2 px-1 py-2">
    <FileText
      class="h-4 w-4 shrink-0 text-muted-foreground"
      aria-hidden="true"
    />
    <span class="min-w-0 flex-1 truncate text-sm" :title="props.entry.name">
      {{ props.entry.name }}
    </span>
    <span class="hidden shrink-0 text-xs text-muted-foreground sm:inline">
      {{ formatFileSize(props.entry.size) }}
    </span>
    <button
      type="button"
      :disabled="props.downloading"
      :aria-label="`下载 ${props.entry.name}`"
      class="flex h-8 w-8 shrink-0 items-center justify-center rounded hover:bg-accent disabled:opacity-50"
      @click="emit('download')"
    >
      <Download class="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  </li>
</template>
