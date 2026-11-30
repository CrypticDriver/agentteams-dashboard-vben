<script setup lang="ts">
import type { FilesColumns, TreeRow } from '@/lib/files-model';

import type { EntryActions } from './file-views';

import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { fileTypeLabel, fmtTs, sizeCell, treeGrid } from '@/lib/files-model';
import { cn } from '@/lib/utils';
import { ChevronRight, Info } from '@lucide/vue';

import ActionsMenu from './file-views-actions-menu.vue';
import FileGlyph from './file-views-file-glyph.vue';

const props = defineProps<{
  actions: EntryActions;
  columns: FilesColumns;
  error?: string;
  focusedPath: null | string;
  rows: TreeRow[];
  selected: ReadonlySet<string>;
}>();

const emit = defineEmits<{
  rowClick: [row: TreeRow, event: MouseEvent];
  toggleExpand: [path: string];
  toggleSelect: [row: TreeRow, event: MouseEvent];
}>();

const grid = computed(() => treeGrid(props.columns.columns));
</script>

<template>
  <div class="min-w-0">
    <div
      class="grid items-center gap-2 border-b px-2 pb-1 text-xs text-muted-foreground"
      :style="{ gridTemplateColumns: grid }"
      data-testid="files-tree-header"
    >
      <span v-if="props.columns.showMultiSelect" class="size-11"></span>
      <span>名称</span>
      <span v-if="props.columns.showSize">大小</span>
      <template v-if="props.columns.showUpdatedAt">
        <span>类型</span>
        <span>修改时间</span>
      </template>
      <span class="text-right">操作</span>
    </div>
    <p v-if="props.error" role="alert" class="p-3 text-xs text-destructive">
      {{ props.error }}
    </p>
    <ul role="tree" aria-label="文件树" class="divide-y divide-border/40">
      <li
        v-for="(row, index) in props.rows"
        :key="row.path"
        role="treeitem"
        :aria-selected="props.selected.has(row.path)"
        :aria-expanded="row.isDir ? row.expanded : undefined"
      >
        <div
          data-hf-row
          :data-tree-index="index"
          :data-path="row.path"
          :class="
            cn(
              'grid min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
              props.focusedPath === row.path
                ? 'bg-primary/10'
                : 'hover:bg-accent/40',
            )
          "
          :style="{ gridTemplateColumns: grid }"
          @click="emit('rowClick', row, $event)"
          @dblclick="row.isDir && emit('toggleExpand', row.path)"
        >
          <label
            v-if="props.columns.showMultiSelect"
            class="flex size-11 items-center justify-center"
            @click="$event.stopPropagation()"
          >
            <input
              type="checkbox"
              :aria-label="`选择 ${row.name}`"
              class="size-4 accent-primary"
              :checked="props.selected.has(row.path)"
              @change="
                emit('toggleSelect', row, $event as unknown as MouseEvent)
              "
            />
          </label>
          <div
            class="flex min-w-0 items-center gap-1"
            :style="{ paddingLeft: `${row.depth * 16}px` }"
          >
            <!-- 24px 视觉 + after 伪元素把命中区扩到 44×44（不撑动树缩进） -->
            <button
              v-if="row.isDir"
              type="button"
              class="relative flex size-6 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-accent after:absolute after:-inset-2.5 after:content-[''] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              :aria-label="
                row.expanded ? `收起 ${row.name}` : `展开 ${row.name}`
              "
              @click="
                $event.stopPropagation();
                emit('toggleExpand', row.path);
              "
            >
              <ChevronRight
                :class="
                  cn(
                    'size-3.5 transition-transform',
                    row.expanded && 'rotate-90',
                  )
                "
                aria-hidden="true"
              />
            </button>
            <span v-else class="size-6 shrink-0"></span>
            <FileGlyph :entry="row.entry" />
            <span class="truncate" :title="row.path">
              {{ row.name }}
            </span>
          </div>
          <span
            v-if="props.columns.showSize"
            class="text-xs text-muted-foreground"
          >
            {{ sizeCell(row.entry) }}
          </span>
          <template v-if="props.columns.showUpdatedAt">
            <span class="text-xs text-muted-foreground">
              {{ fileTypeLabel(row.entry) }}
            </span>
            <span class="text-xs text-muted-foreground">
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
                :aria-label="`详情 ${row.name}`"
                @click="
                  $event.stopPropagation();
                  props.actions.onDetails(row.entry);
                "
              >
                <Info class="size-4" aria-hidden="true" />
              </Button>
              <ActionsMenu :entry="row.entry" :actions="props.actions" />
            </template>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
