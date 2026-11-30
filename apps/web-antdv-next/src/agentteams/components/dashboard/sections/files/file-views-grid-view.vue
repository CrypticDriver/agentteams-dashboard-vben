<script setup lang="ts">
import type { HumanFileEntry } from '@/lib/human-files-api';

import { computed } from 'vue';

import { entryRowPath, sizeCell } from '@/lib/files-model';
import { cn } from '@/lib/utils';

import { isImageName } from './file-views';
import FileGlyph from './file-views-file-glyph.vue';
import Thumb from './file-views-thumb.vue';

const props = defineProps<{
  dirPath: string;
  entries: HumanFileEntry[];
  focusedPath: null | string;
  humanName: string;
  multiSelect: boolean;
  selected: ReadonlySet<string>;
}>();

const emit = defineEmits<{
  enterDir: [entry: HumanFileEntry];
  rowClick: [entry: HumanFileEntry, event: MouseEvent];
  toggleSelect: [entry: HumanFileEntry, event: MouseEvent];
}>();

const cards = computed(() =>
  props.entries.map((entry) => {
    const path = entryRowPath(entry, props.dirPath);
    return { entry, focused: props.focusedPath === path, path };
  }),
);
</script>

<template>
  <div
    class="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]"
  >
    <div
      v-for="card in cards"
      :key="card.path"
      data-hf-row
      :data-path="card.path"
      role="button"
      tabindex="0"
      :aria-label="card.entry.name"
      :class="
        cn(
          'relative flex min-h-[132px] cursor-pointer flex-col gap-2 rounded-xl border bg-card p-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          card.focused
            ? 'border-primary/60 bg-primary/5'
            : 'hover:bg-accent/30',
        )
      "
      @click="emit('rowClick', card.entry, $event)"
      @dblclick="
        card.entry.type === 'directory' && emit('enterDir', card.entry)
      "
    >
      <label
        v-if="props.multiSelect"
        class="absolute right-0 top-0 z-10 flex size-11 items-center justify-center"
      >
        <input
          type="checkbox"
          :aria-label="`选择 ${card.entry.name}`"
          class="size-4 accent-primary"
          :checked="props.selected.has(card.path)"
          @change="
            emit('toggleSelect', card.entry, $event as unknown as MouseEvent)
          "
          @click="$event.stopPropagation()"
        />
      </label>
      <Thumb
        v-if="isImageName(card.entry.name) && card.entry.type === 'file'"
        :human-name="props.humanName"
        :entry="card.entry"
      />
      <div
        v-else
        class="flex h-20 items-center justify-center rounded-md bg-muted/40"
      >
        <FileGlyph :entry="card.entry" class="size-7" />
      </div>
      <div class="min-w-0">
        <p
          class="line-clamp-2 break-words text-xs leading-4"
          :title="card.entry.name"
        >
          {{ card.entry.name }}
        </p>
        <p class="mt-1 text-xs text-muted-foreground">
          {{ sizeCell(card.entry) }}
        </p>
      </div>
    </div>
  </div>
</template>
