<script setup lang="ts">
import type { HumanFileEntry } from '@/lib/human-files-api';

import type { SearchRowActions } from './file-search-results';

import { computed } from 'vue';

import { fmtBytes, fmtTs } from '@/lib/files-model';
import {
  resultParentPath,
  resultRelPath,
  searchEntryName,
} from '@/lib/files-search';
import { cn } from '@/lib/utils';

import RowActions from './file-search-results-row-actions.vue';
import FileGlyph from './file-views-file-glyph.vue';

const props = defineProps<{
  actions: SearchRowActions;
  entry: HumanFileEntry;
  selected: boolean;
}>();

const emit = defineEmits<{
  activate: [entry: HumanFileEntry];
}>();

const path = computed(() => resultRelPath(props.entry));
const name = computed(() => searchEntryName(props.entry));
const isDir = computed(() => props.entry.type === 'directory');
const parent = computed(() => resultParentPath(props.entry));
const meta = computed(() =>
  [isDir.value ? '' : fmtBytes(props.entry.size), fmtTs(props.entry.updatedAt)]
    .filter((s) => s !== '')
    .join(' · '),
);

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    emit('activate', props.entry);
  }
}
</script>

<template>
  <li>
    <div
      data-hf-row
      :data-path="path"
      role="button"
      tabindex="0"
      :aria-label="name"
      :aria-current="props.selected ? 'true' : undefined"
      :title="path"
      :class="
        cn(
          'grid min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          'grid-cols-[minmax(0,1fr)_auto_auto]',
          props.selected ? 'bg-primary/10' : 'hover:bg-accent/40',
        )
      "
      @click="emit('activate', props.entry)"
      @keydown="onKeydown"
    >
      <div class="flex min-w-0 items-center gap-2">
        <FileGlyph :entry="props.entry" />
        <div class="min-w-0">
          <p class="truncate font-medium" :title="name">
            {{ name }}<span v-if="isDir" class="text-muted-foreground"> ›</span>
          </p>
          <p
            class="truncate text-xs text-muted-foreground"
            :title="parent || '根目录'"
          >
            {{ parent === '' ? '根目录' : parent }}
          </p>
        </div>
      </div>
      <span
        class="hidden max-w-[200px] truncate text-xs text-muted-foreground sm:block"
      >
        {{ meta }}
      </span>
      <RowActions :entry="props.entry" :actions="props.actions" />
    </div>
  </li>
</template>
