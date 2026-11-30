<script setup lang="ts">
import type { HumanTrashEntry } from '@/lib/human-files-api';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { filesErrorText, fmtBytes, fmtTs } from '@/lib/files-model';
import { cn } from '@/lib/utils';
import {
  ArchiveRestore,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
} from '@lucide/vue';

type SortKey = 'deletedAt' | 'name' | 'size';

const props = defineProps<{
  canAdmin: boolean;
  entries: HumanTrashEntry[];
  error: string;
  onPurge: (_entry: HumanTrashEntry) => Promise<void>;
  onRestore: (_entry: HumanTrashEntry, _overwrite: boolean) => Promise<void>;
  open: boolean;
  status: '' | 'err';
}>();

const emit = defineEmits<{
  reload: [];
  'update:open': [open: boolean];
}>();

const query = ref('');
const sort = ref<SortKey>('deletedAt');
const busyId = ref<null | string>(null);
const confirmPurge = ref<null | string>(null);
const confirmRestoreAll = ref(false);
const conflict = ref<null | { entry: HumanTrashEntry; message: string }>(null);
const notice = ref('');

const rows = computed(() => {
  const q = query.value.trim().toLowerCase();
  const filtered = q
    ? props.entries.filter(
        (e) =>
          e.path.toLowerCase().includes(q) ||
          (e.caller ?? '').toLowerCase().includes(q),
      )
    : props.entries;
  const key = sort.value;
  return [...filtered].toSorted((a, b) => {
    if (key === 'size') return b.size - a.size;
    if (key === 'name') {
      return a.path.localeCompare(b.path, 'zh-Hans-CN', { numeric: true });
    }
    return (b.deletedAt || b.id).localeCompare(a.deletedAt || a.id);
  });
});

async function restoreOne(entry: HumanTrashEntry, overwrite: boolean) {
  busyId.value = entry.id;
  notice.value = '';
  try {
    await props.onRestore(entry, overwrite);
    conflict.value = null;
  } catch (error) {
    const statusOf =
      error && typeof error === 'object' && 'status' in error
        ? Number((error as { status?: unknown }).status)
        : 0;
    if (statusOf === 409) {
      conflict.value = { entry, message: '目标路径已存在' };
    } else {
      notice.value = filesErrorText(error);
    }
  } finally {
    busyId.value = null;
  }
}

async function restoreAll() {
  confirmRestoreAll.value = false;
  busyId.value = '*';
  let ok = 0;
  let failed = 0;
  for (const e of rows.value) {
    try {
      await props.onRestore(e, false);
      ok += 1;
    } catch {
      failed += 1;
    }
  }
  busyId.value = null;
  notice.value = `恢复完成：成功 ${ok} 项${failed > 0 ? `，失败 ${failed} 项` : ''}`;
}

async function purgeOne(entry: HumanTrashEntry) {
  confirmPurge.value = null;
  busyId.value = entry.id;
  try {
    await props.onPurge(entry);
  } catch (error) {
    notice.value = filesErrorText(error);
  } finally {
    busyId.value = null;
  }
}

function onSortChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  if (value === 'size') sort.value = 'size';
  else if (value === 'name') sort.value = 'name';
  else sort.value = 'deletedAt';
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent class="flex max-h-[85vh] flex-col sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>回收站</DialogTitle>
        <DialogDescription>
          共 {{ props.entries.length }} 项 · 恢复后回到原路径{{
            props.canAdmin ? '' : ' · 彻底删除仅管理员可用'
          }}
        </DialogDescription>
      </DialogHeader>

      <div class="flex flex-wrap items-center gap-2">
        <div class="relative min-w-[180px] flex-1">
          <Search
            class="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            v-model:value="query"
            aria-label="搜索回收站"
            placeholder="按原路径 / 操作人搜索"
            class="h-9 pl-8"
          />
        </div>
        <select
          aria-label="回收站排序"
          :value="sort"
          class="min-h-11 rounded-md border bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-9 sm:min-h-9"
          @change="onSortChange"
        >
          <option value="deletedAt">删除时间</option>
          <option value="size">大小</option>
          <option value="name">名称</option>
        </select>
        <Button
          variant="ghost"
          size="sm"
          class="h-9"
          :disabled="busyId !== null"
          @click="emit('reload')"
        >
          <RefreshCw
            :class="cn('size-3.5', busyId === '*' && 'animate-spin')"
            aria-hidden="true"
          />
          刷新
        </Button>
        <Button
          v-if="rows.length > 1"
          variant="outline"
          size="sm"
          class="h-9"
          :disabled="busyId !== null"
          @click="confirmRestoreAll = true"
        >
          <ArchiveRestore class="size-3.5" aria-hidden="true" />
          全部恢复
        </Button>
      </div>

      <div
        v-if="confirmRestoreAll"
        class="flex flex-wrap items-center gap-2 rounded-md border border-status-waiting/40 bg-status-waiting/10 p-2 text-xs"
      >
        <span class="min-w-0 flex-1">
          确认恢复全部 {{ rows.length }} 项？同名冲突会逐条失败。
        </span>
        <Button size="sm" variant="outline" @click="confirmRestoreAll = false">
          取消
        </Button>
        <Button size="sm" @click="void restoreAll()">确认恢复</Button>
      </div>

      <div
        v-if="conflict"
        role="alert"
        class="flex flex-wrap items-center gap-2 rounded-md border border-status-waiting/40 bg-status-waiting/10 p-2 text-xs"
      >
        <span class="min-w-0 flex-1">
          {{ conflict.entry.path }}：{{ conflict.message }}
        </span>
        <template v-if="props.canAdmin">
          <Button size="sm" variant="outline" @click="conflict = null">
            取消
          </Button>
          <Button
            size="sm"
            @click="conflict && void restoreOne(conflict.entry, true)"
          >
            覆盖恢复
          </Button>
        </template>
        <Button v-else size="sm" variant="outline" @click="conflict = null">
          知道了
        </Button>
      </div>

      <p
        v-if="notice"
        role="status"
        class="rounded-md border bg-muted/40 p-2 text-xs"
      >
        {{ notice }}
      </p>

      <div class="min-h-0 flex-1 overflow-y-auto rounded-lg border">
        <div
          v-if="props.status === 'err'"
          role="alert"
          class="flex items-center gap-2 p-3 text-xs text-destructive"
        >
          <span class="min-w-0 flex-1">{{ props.error }}</span>
          <Button variant="ghost" size="sm" @click="emit('reload')">
            重试
          </Button>
        </div>
        <p
          v-else-if="rows.length === 0"
          class="p-8 text-center text-xs text-muted-foreground"
          role="status"
        >
          {{ query ? '没有匹配的回收站条目' : '回收站是空的' }}
        </p>
        <ul v-else class="divide-y">
          <li
            v-for="entry in rows"
            :key="entry.id"
            class="flex min-h-[56px] flex-wrap items-center gap-2 px-3 py-2"
          >
            <div class="min-w-0 flex-1">
              <p
                class="truncate font-mono text-xs"
                :title="entry.path || '(未知路径)'"
              >
                {{ entry.path || '(未知路径)' }}
              </p>
              <p
                class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
              >
                <span>{{ fmtBytes(entry.size) }}</span>
                <span>{{ fmtTs(entry.deletedAt) || '—' }}</span>
                <span v-if="entry.caller">删除者 {{ entry.caller }}</span>
                <Badge v-if="entry.role" variant="outline" class="text-xs">
                  {{ entry.role }}
                </Badge>
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              class="h-9"
              :disabled="busyId !== null"
              :aria-label="`恢复 ${entry.path}`"
              @click="void restoreOne(entry, false)"
            >
              <Loader2
                v-if="busyId === entry.id"
                class="size-3.5 animate-spin"
                aria-hidden="true"
              />
              <ArchiveRestore v-else class="size-3.5" aria-hidden="true" />
              恢复
            </Button>
            <template v-if="confirmPurge === entry.id">
              <Button
                size="sm"
                variant="ghost"
                class="h-9"
                @click="confirmPurge = null"
              >
                取消
              </Button>
              <Button
                size="sm"
                variant="destructive"
                class="h-9"
                @click="void purgeOne(entry)"
              >
                彻底删除
              </Button>
            </template>
            <Button
              v-else
              variant="ghost"
              size="sm"
              class="h-9 text-destructive"
              :disabled="!props.canAdmin || busyId !== null"
              :title="props.canAdmin ? '彻底删除（不可恢复）' : '仅管理员'"
              :aria-label="`彻底删除 ${entry.path}`"
              @click="confirmPurge = entry.id"
            >
              <Trash2 class="size-3.5" aria-hidden="true" />
            </Button>
          </li>
        </ul>
      </div>
    </DialogContent>
  </Dialog>
</template>
