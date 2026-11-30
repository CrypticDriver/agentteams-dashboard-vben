<script setup lang="ts">
import type { FilesColumns, FileSort, FileSortKey } from '@/lib/files-model';
import type { HumanFileEntry } from '@/lib/human-files-api';

import type { EntryActions } from './file-views';

import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import {
  entryRowPath,
  fileTypeLabel,
  fmtTs,
  sizeCell,
} from '@/lib/files-model';
import { cn } from '@/lib/utils';
import { ArrowDown, ArrowUp, Download, Info } from '@lucide/vue';

import ActionsMenu from './file-views-actions-menu.vue';
import FileGlyph from './file-views-file-glyph.vue';

const props = defineProps<{
  actions: EntryActions;
  allState: 'all' | 'none' | 'some';
  columns: FilesColumns;
  dirPath: string;
  entries: HumanFileEntry[];
  focusedPath: null | string;
  selected: ReadonlySet<string>;
  sort: FileSort;
}>();

const emit = defineEmits<{
  enterDir: [entry: HumanFileEntry];
  rowClick: [entry: HumanFileEntry, event: MouseEvent];
  selectAll: [];
  sort: [key: FileSortKey];
  toggleSelect: [entry: HumanFileEntry, event: MouseEvent];
}>();

const HEADER_CELL_CLASS =
  'flex min-h-11 cursor-pointer items-center gap-1 text-left text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8';

const headerCells = computed(() => {
  const cells: { column: FileSortKey; label: string }[] = [
    { column: 'name', label: '名称' },
  ];
  if (props.columns.showSize) cells.push({ column: 'size', label: '大小' });
  if (props.columns.showUpdatedAt) {
    cells.push(
      { column: 'type', label: '类型' },
      { column: 'updatedAt', label: '修改时间' },
    );
  }
  return cells;
});

const rows = computed(() =>
  props.entries.map((entry) => {
    const path = entryRowPath(entry, props.dirPath);
    return {
      checked: props.selected.has(path),
      entry,
      focused: props.focusedPath === path,
      isDir: entry.type === 'directory',
      path,
    };
  }),
);

const showSecondary = computed(
  () => !props.columns.showSize || !props.columns.showUpdatedAt,
);

function onRowKeydown(
  event: KeyboardEvent,
  entry: HumanFileEntry,
  isDir: boolean,
) {
  if (event.key === 'Enter') {
    if (isDir) emit('enterDir', entry);
    else emit('rowClick', entry, event as unknown as MouseEvent);
  }
}
</script>

<template>
  <div class="min-w-0">
    <div
      role="row"
      class="grid items-center gap-2 border-b px-2 pb-1"
      :style="{ gridTemplateColumns: props.columns.grid }"
      data-testid="files-list-header"
    >
      <label
        v-if="props.columns.showMultiSelect"
        class="flex size-11 items-center justify-center"
      >
        <input
          type="checkbox"
          aria-label="全选"
          class="size-4 accent-primary"
          :checked="props.allState === 'all'"
          :indeterminate="props.allState === 'some'"
          @change="emit('selectAll')"
        />
      </label>
      <button
        v-for="cell in headerCells"
        :key="cell.column"
        type="button"
        :class="HEADER_CELL_CLASS"
        :aria-label="`按${cell.label}排序`"
        @click="emit('sort', cell.column)"
      >
        {{ cell.label }}
        <template v-if="props.sort.key === cell.column">
          <ArrowUp
            v-if="props.sort.dir === 'asc'"
            class="size-3"
            aria-hidden="true"
          />
          <ArrowDown v-else class="size-3" aria-hidden="true" />
        </template>
      </button>
      <span class="text-right text-xs text-muted-foreground">操作</span>
    </div>

    <ul class="divide-y divide-border/50" role="list">
      <li v-for="row in rows" :key="row.path">
        <div
          data-hf-row
          :data-path="row.path"
          role="button"
          tabindex="0"
          :aria-label="row.entry.name"
          :aria-current="row.focused ? 'true' : undefined"
          :class="
            cn(
              'grid min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
              row.focused ? 'bg-primary/10' : 'hover:bg-accent/40',
            )
          "
          :style="{ gridTemplateColumns: props.columns.grid }"
          @click="emit('rowClick', row.entry, $event)"
          @dblclick="row.isDir && emit('enterDir', row.entry)"
          @keydown="onRowKeydown($event, row.entry, row.isDir)"
        >
          <label
            v-if="props.columns.showMultiSelect"
            class="flex size-11 items-center justify-center"
            @click="$event.stopPropagation()"
          >
            <input
              type="checkbox"
              :aria-label="`选择 ${row.entry.name}`"
              class="size-4 accent-primary"
              :checked="row.checked"
              @change="
                emit('toggleSelect', row.entry, $event as unknown as MouseEvent)
              "
            />
          </label>
          <div class="flex min-w-0 items-center gap-2">
            <FileGlyph :entry="row.entry" />
            <div class="min-w-0">
              <p class="truncate" :title="row.entry.name">
                {{ row.entry.name }}
              </p>
              <p
                v-if="showSecondary"
                class="truncate text-xs text-muted-foreground"
              >
                {{ sizeCell(row.entry)
                }}{{
                  fmtTs(row.entry.updatedAt)
                    ? ` · ${fmtTs(row.entry.updatedAt)}`
                    : ''
                }}
              </p>
            </div>
          </div>
          <span
            v-if="props.columns.showSize"
            class="truncate text-xs text-muted-foreground"
          >
            {{ sizeCell(row.entry) }}
          </span>
          <template v-if="props.columns.showUpdatedAt">
            <span class="truncate text-xs text-muted-foreground">
              {{ fileTypeLabel(row.entry) }}
            </span>
            <span class="truncate text-xs text-muted-foreground">
              {{ fmtTs(row.entry.updatedAt) || '—' }}
            </span>
          </template>
          <div class="flex items-center justify-end gap-2">
            <ActionsMenu
              v-if="props.columns.compactActions"
              :entry="row.entry"
              :actions="props.actions"
            />
            <template v-else>
              <Button
                variant="ghost"
                size="icon"
                class="size-11 sm:size-9"
                :aria-label="`详情 ${row.entry.name}`"
                @click="
                  $event.stopPropagation();
                  props.actions.onDetails(row.entry);
                "
              >
                <Info class="size-4" aria-hidden="true" />
              </Button>
              <Button
                v-if="!row.isDir"
                variant="ghost"
                size="icon"
                class="size-11 sm:size-9"
                :aria-label="`下载 ${row.entry.name}`"
                @click="
                  $event.stopPropagation();
                  props.actions.onDownload(row.entry);
                "
              >
                <Download class="size-4" aria-hidden="true" />
              </Button>
              <ActionsMenu :entry="row.entry" :actions="props.actions" />
            </template>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
