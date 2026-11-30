<script setup lang="ts">
import type { DirMap } from './directory-picker-dialog';

import { computed, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { humanFilesApi, joinHumanDir } from '@/lib/human-files-api';
import { cn } from '@/lib/utils';
import { ChevronRight, Folder, FolderOpen, Loader2 } from '@lucide/vue';

import { dirRulePath, pickerRows, ROOT } from './directory-picker-dialog';

const props = defineProps<{
  humanName: string;
  open: boolean;
}>();

const emit = defineEmits<{
  pick: [path: string];
  'update:open': [open: boolean];
}>();

const dirs = ref<DirMap>({});
const expanded = ref<string[]>([ROOT]);
const unavailable = ref(false);
const focusIdx = ref(0);
// 打开代号：切换人员 / 重新打开时丢弃在途响应。
let gen = 0;
let nodeRefs: Array<HTMLDivElement | null> = [];

async function load(rel: string) {
  const current = gen;
  dirs.value = { ...dirs.value, [rel]: { status: 'loading', dirs: [] } };
  try {
    const res = await humanFilesApi.listDirectory(props.humanName, rel);
    if (current !== gen) return;
    const subdirs = res.entries
      .filter((entry) => entry.type === 'directory')
      .map((entry) => joinHumanDir(rel, entry.name))
      .toSorted((a, b) => a.localeCompare(b));
    dirs.value = { ...dirs.value, [rel]: { status: 'loaded', dirs: subdirs } };
  } catch {
    if (current !== gen) return;
    dirs.value = { ...dirs.value, [rel]: { status: 'error', dirs: [] } };
    if (rel === ROOT) unavailable.value = true;
  }
}

watch(
  [() => props.open, () => props.humanName],
  () => {
    if (!props.open) return;
    gen += 1;
    dirs.value = {};
    expanded.value = [ROOT];
    unavailable.value = false;
    focusIdx.value = 0;
    nodeRefs = [];
    void load(ROOT);
  },
  { immediate: true },
);

const rows = computed(() => pickerRows(dirs.value, expanded.value));
const idx = computed(() =>
  rows.value.length === 0 ? 0 : Math.min(focusIdx.value, rows.value.length - 1),
);

function toggle(rel: string) {
  if (expanded.value.includes(rel)) {
    expanded.value = expanded.value.filter((item) => item !== rel);
    return;
  }
  if (dirs.value[rel] === undefined) void load(rel);
  expanded.value = [...expanded.value, rel];
}

function pick(rel: string) {
  emit('pick', dirRulePath(rel));
  emit('update:open', false);
}

function onRowKeyDown(i: number, event: KeyboardEvent) {
  const row = rows.value[i];
  if (!row) return;
  switch (event.key) {
    case ' ':
    case 'Enter': {
      event.preventDefault();
      pick(row.path);
      return;
    }
    case 'ArrowDown':
    case 'ArrowUp': {
      event.preventDefault();
      const next =
        event.key === 'ArrowDown'
          ? Math.min(i + 1, rows.value.length - 1)
          : Math.max(i - 1, 0);
      focusIdx.value = next;
      nodeRefs[next]?.focus();
      return;
    }
    case 'ArrowLeft': {
      event.preventDefault();
      if (row.expanded) {
        toggle(row.path);
        return;
      }
      if (row.path) {
        const parent = row.path.split('/').slice(0, -1).join('/');
        const parentIdx = rows.value.findIndex((item) => item.path === parent);
        if (parentIdx !== -1) {
          focusIdx.value = parentIdx;
          nodeRefs[parentIdx]?.focus();
        }
      }
      return;
    }
    case 'ArrowRight': {
      event.preventDefault();
      if (!row.expanded) toggle(row.path);
      break;
    }
    default:
  }
}

function label(rel: string) {
  return rel ? rel.split('/').pop() || rel : '根目录';
}

function ariaExpanded(rel: string, isExpanded: boolean) {
  const state = dirs.value[rel];
  const loaded = state?.status === 'loaded';
  const hasChildren = loaded && state.dirs.length > 0;
  return hasChildren || !loaded ? isExpanded : undefined;
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent class="max-w-[95vw] sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>选择目录</DialogTitle>
        <DialogDescription>
          工作区 files/ 下的目录树；点目录即填入当前路径行（根目录 =
          files/**，可在输入框继续手改）。
        </DialogDescription>
      </DialogHeader>

      <div v-if="unavailable" class="space-y-2 py-2">
        <p
          role="alert"
          class="rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting"
        >
          目录列表不可用
        </p>
        <p class="text-xs text-muted-foreground">
          请手动输入路径（例如 files/docs/**）；浏览不可用不影响保存。
        </p>
      </div>
      <div
        v-else
        role="tree"
        aria-label="工作区目录"
        class="max-h-[52vh] space-y-0.5 overflow-y-auto py-1"
      >
        <div
          v-for="(row, i) in rows"
          :key="row.path || '/'"
          :ref="
            (el) => {
              nodeRefs[i] = el as HTMLDivElement | null;
            }
          "
          role="treeitem"
          :aria-label="label(row.path)"
          :aria-level="row.depth + 1"
          :aria-expanded="ariaExpanded(row.path, row.expanded)"
          :tabindex="i === idx ? 0 : -1"
          :data-dir-rel="row.path"
          class="flex min-h-11 cursor-pointer items-center gap-1.5 rounded px-1.5 text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          :style="{ paddingLeft: `${6 + row.depth * 16}px` }"
          @click="pick(row.path)"
          @keydown="onRowKeyDown(i, $event)"
          @focus="focusIdx = i"
        >
          <button
            type="button"
            class="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            :aria-label="`${row.expanded ? '收起' : '展开'} ${label(row.path)}`"
            @click.stop="toggle(row.path)"
          >
            <Loader2
              v-if="dirs[row.path]?.status === 'loading'"
              class="h-3.5 w-3.5 animate-spin"
              aria-hidden="true"
            />
            <ChevronRight
              v-else
              :class="
                cn(
                  'h-3.5 w-3.5 transition-transform',
                  row.expanded && 'rotate-90',
                )
              "
              aria-hidden="true"
            />
          </button>
          <FolderOpen
            v-if="row.expanded"
            class="h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <Folder
            v-else
            class="h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span class="min-w-0 truncate">{{ label(row.path) }}</span>
          <span
            v-if="row.path === ROOT"
            class="shrink-0 font-mono text-xs text-muted-foreground"
          >
            files/
          </span>
          <span
            v-if="dirs[row.path]?.status === 'error'"
            class="ml-auto shrink-0 text-xs text-muted-foreground"
          >
            不可访问
          </span>
          <span
            v-if="
              dirs[row.path]?.status === 'loaded' &&
              dirs[row.path]?.dirs.length === 0
            "
            class="ml-auto shrink-0 text-xs text-muted-foreground"
          >
            无子目录
          </span>
        </div>
      </div>

      <DialogFooter>
        <Button
          variant="outline"
          class="min-h-11"
          @click="emit('update:open', false)"
        >
          {{ unavailable ? '关闭' : '取消' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
