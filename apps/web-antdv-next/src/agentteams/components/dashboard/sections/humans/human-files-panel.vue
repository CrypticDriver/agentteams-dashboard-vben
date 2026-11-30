<script setup lang="ts">
import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/core/toast';
import {
  describeHumanFileError,
  formatFileSize,
  formatHumanFileTime,
  humanBreadcrumbs,
  humanFilesApi,
  joinHumanDir,
} from '@/lib/human-files-api';
import { cn } from '@/lib/utils';
import { ChevronRight, RefreshCw } from '@lucide/vue';
import { useInfiniteQuery, useQuery } from '@tanstack/vue-query';

import EmptyBlock from './human-files-panel-empty-block.vue';
import ErrorBlock from './human-files-panel-error-block.vue';
import FileRow from './human-files-panel-file-row.vue';
import SkeletonRows from './human-files-panel-skeleton-rows.vue';

// Read-only browser for one human's file area: directory listing with
// breadcrumbs, per-file download, and the recycle bin. Uploads, edits, delete
// and restore are deliberately absent — they belong to the plugin/workbench
// surface, not to this admin view.

const props = defineProps<{
  /** False while the dialog shows another tab: keeps every read lazy. */
  active: boolean;
  humanName: string;
}>();

const TAB_ON = 'bg-background text-foreground shadow-sm';
const TAB_OFF = 'text-muted-foreground hover:text-foreground';

function tabClass(on: boolean): string {
  return cn(
    'h-8 rounded-md px-3 text-xs font-medium transition-colors',
    on ? TAB_ON : TAB_OFF,
  );
}

const mode = ref<'browse' | 'trash'>('browse');
const dir = ref('');
const recursive = ref(false);
const downloading = ref<null | string>(null);

const dirQuery = useQuery({
  queryKey: computed(() => ['human-files', props.humanName, dir.value]),
  queryFn: () => humanFilesApi.listDirectory(props.humanName, dir.value),
  enabled: computed(
    () => props.active && mode.value === 'browse' && !recursive.value,
  ),
  retry: false,
});

const recursiveQuery = useInfiniteQuery({
  queryKey: computed(() => ['human-files-recursive', props.humanName]),
  queryFn: ({ pageParam }) =>
    humanFilesApi.listRecursive(props.humanName, {
      cursor: pageParam ?? undefined,
    }),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (lastPage) => lastPage.nextKey ?? undefined,
  enabled: computed(
    () => props.active && mode.value === 'browse' && recursive.value,
  ),
  retry: false,
});

const trashQuery = useQuery({
  queryKey: computed(() => ['human-trash', props.humanName]),
  queryFn: () => humanFilesApi.listTrash(props.humanName),
  enabled: computed(() => props.active && mode.value === 'trash'),
  retry: false,
});

const browsing = computed(() => mode.value === 'browse');
const busy = computed(() => {
  if (!browsing.value) return trashQuery.isFetching.value;
  return recursive.value
    ? recursiveQuery.isFetching.value
    : dirQuery.isFetching.value;
});

function refresh() {
  if (!browsing.value) void trashQuery.refetch();
  else if (recursive.value) void recursiveQuery.refetch();
  else void dirQuery.refetch();
}

async function handleDownload(path: string, filename: string) {
  downloading.value = path;
  try {
    const blob = await humanFilesApi.download(props.humanName, path);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  } catch (error) {
    toast.error('下载失败', {
      description: describeHumanFileError(error).message,
    });
  } finally {
    downloading.value = null;
  }
}

const crumbs = computed(() => humanBreadcrumbs(dir.value));
const recursiveEntries = computed(() =>
  (recursiveQuery.data.value?.pages ?? []).flatMap((page) => page.entries),
);
const dirEntries = computed(() => dirQuery.data.value?.entries ?? []);
const trashEntries = computed(() => trashQuery.data.value ?? []);

const {
  error: recursiveError,
  hasNextPage: recursiveHasNextPage,
  isError: recursiveIsError,
  isFetchingNextPage: recursiveIsFetchingNextPage,
  isPending: recursiveIsPending,
} = recursiveQuery;
const {
  error: dirError,
  isError: dirIsError,
  isPending: dirIsPending,
} = dirQuery;
const {
  error: trashError,
  isError: trashIsError,
  isPending: trashIsPending,
} = trashQuery;
</script>

<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div
        class="inline-flex items-center gap-1 rounded-lg bg-muted p-[3px]"
        role="group"
        aria-label="文件视图"
      >
        <button
          type="button"
          :aria-pressed="browsing"
          :class="tabClass(browsing)"
          @click="mode = 'browse'"
        >
          文件
        </button>
        <button
          type="button"
          :aria-pressed="!browsing"
          :class="tabClass(!browsing)"
          @click="mode = 'trash'"
        >
          回收站
        </button>
      </div>
      <Button
        variant="ghost"
        size="sm"
        :disabled="!props.active || busy"
        @click="refresh"
      >
        <RefreshCw
          :class="cn('mr-1 h-3.5 w-3.5', busy && 'animate-spin')"
          aria-hidden="true"
        />
        刷新
      </Button>
    </div>

    <div v-if="browsing" class="flex flex-wrap items-center gap-1 text-xs">
      <span v-if="recursive" class="px-1.5 py-1 text-muted-foreground">
        全部文件（按路径平铺）
      </span>
      <template v-else>
        <span
          v-for="(crumb, index) in crumbs"
          :key="crumb.path || 'root'"
          class="flex items-center gap-1"
        >
          <ChevronRight
            v-if="index > 0"
            class="h-3 w-3 text-muted-foreground"
            aria-hidden="true"
          />
          <button
            type="button"
            :class="
              cn(
                'rounded px-1.5 py-1 hover:bg-accent',
                index === crumbs.length - 1
                  ? 'font-medium text-foreground'
                  : 'text-muted-foreground',
              )
            "
            @click="dir = crumb.path"
          >
            {{ crumb.label }}
          </button>
        </span>
      </template>
      <label
        class="ml-auto flex min-h-[32px] cursor-pointer items-center gap-1.5 text-muted-foreground"
      >
        <input
          type="checkbox"
          class="h-3.5 w-3.5"
          :checked="recursive"
          @change="
            (event: Event) =>
              (recursive = (event.target as HTMLInputElement).checked)
          "
        />
        全部文件（递归）
      </label>
    </div>

    <template v-if="browsing && recursive">
      <ErrorBlock
        v-if="recursiveIsError"
        :error="recursiveError"
        @retry="void recursiveQuery.refetch()"
      />
      <SkeletonRows v-else-if="recursiveIsPending" />
      <div v-else class="space-y-2">
        <EmptyBlock
          v-if="recursiveEntries.length === 0"
          text="这个文件区还没有文件"
        />
        <ul v-else class="divide-y divide-border/50">
          <FileRow
            v-for="entry in recursiveEntries"
            :key="entry.path"
            :entry="{
              name: entry.path,
              type: 'file',
              size: entry.size,
              updatedAt: entry.updatedAt,
            }"
            :downloading="downloading === entry.path"
            @download="
              void handleDownload(
                entry.path,
                entry.path.split('/').pop() ?? entry.path,
              )
            "
          />
        </ul>
        <div v-if="recursiveHasNextPage" class="flex justify-center pt-1">
          <Button
            variant="outline"
            size="sm"
            :disabled="recursiveIsFetchingNextPage"
            @click="void recursiveQuery.fetchNextPage()"
          >
            {{ recursiveIsFetchingNextPage ? '加载中…' : '加载更多' }}
          </Button>
        </div>
      </div>
    </template>
    <template v-else-if="browsing">
      <ErrorBlock
        v-if="dirIsError"
        :error="dirError"
        @retry="void dirQuery.refetch()"
      />
      <SkeletonRows v-else-if="dirIsPending" />
      <EmptyBlock v-else-if="dirEntries.length === 0" text="这个目录还是空的" />
      <ul v-else class="divide-y divide-border/50">
        <FileRow
          v-for="entry in dirEntries"
          :key="entry.name"
          :entry="entry"
          :downloading="downloading === joinHumanDir(dir, entry.name)"
          @open-dir="dir = joinHumanDir(dir, entry.name)"
          @download="
            void handleDownload(
              joinHumanDir(dir, entry.name),
              entry.name.split('/').pop() ?? entry.name,
            )
          "
        />
      </ul>
    </template>
    <ErrorBlock
      v-else-if="trashIsError"
      :error="trashError"
      @retry="void trashQuery.refetch()"
    />
    <SkeletonRows v-else-if="trashIsPending" />
    <EmptyBlock v-else-if="trashEntries.length === 0" text="回收站是空的" />
    <div v-else class="space-y-2">
      <ul class="divide-y divide-border/50">
        <li
          v-for="entry in trashEntries"
          :key="entry.id"
          class="flex min-h-[44px] flex-col justify-center gap-0.5 py-2"
        >
          <span
            class="truncate font-mono text-xs"
            :title="entry.path || '(未知路径)'"
          >
            {{ entry.path || '(未知路径)' }}
          </span>
          <span
            class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
          >
            <span>{{ formatFileSize(entry.size) }}</span>
            <span>{{ formatHumanFileTime(entry.deletedAt) }}</span>
            <span v-if="entry.caller">删除者 {{ entry.caller }}</span>
          </span>
        </li>
      </ul>
      <p class="flex items-center gap-1 text-xs text-muted-foreground">
        <Badge variant="outline" class="text-xs"> 只读 </Badge>
        恢复与彻底删除由插件执行，这里只做查看。
      </p>
    </div>
  </div>
</template>
