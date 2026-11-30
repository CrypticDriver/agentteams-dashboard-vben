<script setup lang="ts">
import type { DroppedFile } from '@/lib/files-drop';
import type {
  FileSort,
  FilesView,
  SelectionSet,
  TreeRow,
  UploadItem,
} from '@/lib/files-model';
import type { FilesWriteKind } from '@/lib/files-refresh';
import type {
  HumanFileEntry,
  HumanFileListResponse,
  HumanTrashEntry,
} from '@/lib/human-files-api';

import type { FilesSectionProps } from './files-section';
import type { SearchRowActions } from './files/file-search-results';
import type { EntryActions } from './files/file-views';
import type { FileOpTarget } from './files/files-dialogs';

import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/core/toast';
import { useHumans } from '@/hooks/use-agentteams-humans';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { ApiError } from '@/lib/api-error';
import {
  clearSelection,
  clickSelection,
  collectTreeEntries,
  columnsFor,
  effectiveLayoutMode,
  entryRowPath,
  FILE_SORT_STORAGE_KEY,
  FILES_VIEW_STORAGE_KEY,
  filesErrorText,
  flattenTree,
  fmtBytes,
  formatQuotaValue,
  isEditableText,
  isPageBlankClickTarget,
  isTreeNavKey,
  loadedChildCount,
  makeUploadItems,
  markUploadStatus,
  nextFileSort,
  panesFor,
  parentDir,
  parseFileSort,
  parseFilesView,
  quotaPercent,
  resolveTargetDir,
  retryUpload,
  rowClickIntent,
  selectAllState,
  selectedSummary,
  serializeFileSort,
  sortFileEntries,
  sortTreeLevels,
  startableIds,
  treeKeyNav,
  uploadProgress,
  withDirPaths,
} from '@/lib/files-model';
import {
  FILES_GC_MS,
  FILES_STALE_MS,
  filesQueryKeys,
  mergeOptimisticRename,
  MIN_REFETCH_GAP_MS,
  pruneSelection,
  queryKeysForWrite,
  SEARCH_STALE_MS,
  shouldBackgroundRefresh,
  TRASH_STALE_MS,
  VISIBLE_REFRESH_AFTER_MS,
} from '@/lib/files-refresh';
import {
  parseSearchQuery,
  rankSearchResults,
  resultRelPath,
  SEARCH_DEBOUNCE_MS,
  SEARCH_FETCH_LIMIT,
  searchEntriesFromRecursive,
  searchEntryName,
  searchPageState,
} from '@/lib/files-search';
import { humanFilesApi, saveBlob } from '@/lib/human-files-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { cn } from '@/lib/utils';
import {
  ChevronRight,
  Download,
  FolderOpen,
  FolderPlus,
  Grid2X2,
  List,
  Loader2,
  RefreshCw,
  Search,
  Trash,
  Upload,
  Users,
  X,
} from '@lucide/vue';
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/vue-query';

import {
  entryToTarget,
  humanNameFromSession,
  readStorage,
  ROOT_LABEL,
  statusOf,
  writeStorage,
} from './files-section';
import FilesSectionDetail from './files-section-detail.vue';
import DetailPlaceholder from './files/file-detail-placeholder.vue';
import FileDropTarget from './files/file-drop-target.vue';
import FileSearchResults from './files/file-search-results.vue';
import GridView from './files/file-views-grid-view.vue';
import ListView from './files/file-views-list-view.vue';
import TreeView from './files/file-views-tree-view.vue';
import DeleteConfirmDialog from './files/files-dialogs-delete-confirm.vue';
import MoveDialog from './files/files-dialogs-move.vue';
import NewFolderDialog from './files/files-dialogs-new-folder.vue';
import QuotaDialog from './files/files-dialogs-quota.vue';
import RenameDialog from './files/files-dialogs-rename.vue';
import TextEditorDialog from './files/files-dialogs-text-editor.vue';
import TrashDialog from './files/trash-dialog.vue';
import UploadQueuePanel from './files/upload-panel.vue';

const props = defineProps<FilesSectionProps>();

const queryClient = useQueryClient();
const userLevel = useAgentTeamsStore((s) => s.userLevel);
const sessionUser = useAgentTeamsStore((s) => s.sessionUser);
const matrixUserId = useMatrixStore((s) => s.userId);
const { data: humans } = useHumans();
const canAdmin = computed(() => userLevel.value >= 3);

const humanName = ref(props.initialHuman ?? '');
watch(
  [
    canAdmin,
    humans,
    humanName,
    () => props.initialHuman,
    sessionUser,
    matrixUserId,
  ],
  () => {
    if (props.initialHuman) return;
    if (canAdmin.value) {
      const list = humans.value;
      const first = list?.[0];
      if (list && first && !list.some((h) => h.name === humanName.value)) {
        humanName.value =
          list.find(
            (h) => matrixUserId.value && h.matrixUserID === matrixUserId.value,
          )?.name ??
          list.find((h) => h.name === humanNameFromSession(sessionUser.value))
            ?.name ??
          first.name;
      }
      return;
    }
    const fallback = humanNameFromSession(sessionUser.value);
    if (fallback && fallback !== humanName.value) humanName.value = fallback;
  },
  { immediate: true },
);

const dirPath = ref('');
// 全局搜索：输入（原始）→ 250ms 去抖后的 term → 递归平铺客户端过滤。
const searchRaw = ref('');
const searchTerm = ref('');
const searchQuery = computed(() => parseSearchQuery(searchRaw.value));
const view = ref<FilesView>(
  parseFilesView(readStorage(FILES_VIEW_STORAGE_KEY)),
);
const sort = ref<FileSort>(parseFileSort(readStorage(FILE_SORT_STORAGE_KEY)));
const recursive = ref(false);
const focusedPath = ref<null | string>(null);
const selected = shallowRef<SelectionSet>(new Set());
const anchor = ref<null | string>(null);
const multiSelect = ref(false);
const uploadDir = ref('');
const expanded = shallowRef<Set<string>>(new Set());
const children = shallowRef<Map<string, HumanFileEntry[]>>(new Map());
const treeLoading = shallowRef<Set<string>>(new Set());
const treeErrors = ref<Record<string, string>>({});

const trashOpen = ref(false);
const quotaOpen = ref(false);
const newFolderOpen = ref(false);
const renameTarget = ref<FileOpTarget | null>(null);
const moveTarget = ref<FileOpTarget | null>(null);
const editTarget = ref<FileOpTarget | null>(null);
const deleteTarget = ref<FileOpTarget | null>(null);
const batchDeleteOpen = ref(false);
const uploadItems = ref<UploadItem[]>([]);
const showUploads = ref(true);

const fileInputRef = ref<HTMLInputElement | null>(null);
const uploadFiles = new Map<string, File>();
const uploadAborts = new Map<string, AbortController>();

// 清空搜索 = 回到当前目录：输入 / 去抖 term / 搜索态焦点一起归零
// （命中的文件可能不在当前目录，焦点留着会让详情槽悬空）。
function clearSearch() {
  searchRaw.value = '';
  searchTerm.value = '';
  focusedPath.value = null;
}

// 输入去抖 250ms；<2 字符 / 清空 → term 归空（不触发请求）。
watch(
  [() => searchQuery.value.term, () => searchQuery.value.active],
  (_next, _prev, onCleanup) => {
    const id = setTimeout(() => {
      searchTerm.value = searchQuery.value.active ? searchQuery.value.term : '';
    }, SEARCH_DEBOUNCE_MS);
    onCleanup(() => clearTimeout(id));
  },
  { immediate: true },
);

// 换人 = 换文件区：目录 / 焦点 / 选择 / 上传目标一律归零，避免跨人残留。
watch(
  humanName,
  () => {
    dirPath.value = '';
    focusedPath.value = null;
    selected.value = clearSelection();
    anchor.value = null;
    uploadDir.value = '';
    expanded.value = new Set();
    children.value = new Map();
    clearSearch();
  },
  { flush: 'sync' },
);

watch(view, (next) => writeStorage(FILES_VIEW_STORAGE_KEY, next), {
  immediate: true,
});
watch(
  sort,
  (next) => writeStorage(FILE_SORT_STORAGE_KEY, serializeFileSort(next)),
  { immediate: true },
);

// ── 数据 ───────────────────────────────────────────────────────────
// 缓存策略见 lib/files-refresh.ts：stale-while-revalidate —— 有旧数据先渲染，
// 后台重取只更新数据不换骨架；窗口 focus 仅在过期后才重取（不被 staleTime 绕过）。
const dirQuery = useQuery({
  queryKey: computed(() => filesQueryKeys.dir(humanName.value, dirPath.value)),
  queryFn: ({ signal }) =>
    humanFilesApi.listDirectory(humanName.value, dirPath.value, { signal }),
  enabled: computed(() => Boolean(humanName.value) && !recursive.value),
  retry: false,
  staleTime: FILES_STALE_MS,
  gcTime: FILES_GC_MS,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
});

const recursiveQuery = useInfiniteQuery({
  queryKey: computed(() => filesQueryKeys.recursive(humanName.value)),
  queryFn: ({ pageParam, signal }) =>
    humanFilesApi.listRecursive(humanName.value, {
      cursor: pageParam ?? undefined,
      signal,
    }),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (last) => last.nextKey ?? undefined,
  enabled: computed(() => Boolean(humanName.value) && recursive.value),
  retry: false,
  staleTime: FILES_STALE_MS,
  gcTime: FILES_GC_MS,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
});

const trashQuery = useQuery({
  queryKey: computed(() => filesQueryKeys.trash(humanName.value)),
  queryFn: ({ signal }) => humanFilesApi.listTrash(humanName.value, { signal }),
  enabled: computed(() => Boolean(humanName.value)),
  retry: false,
  staleTime: TRASH_STALE_MS,
  gcTime: FILES_GC_MS,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
});

const quotaQuery = useQuery({
  queryKey: computed(() => filesQueryKeys.quota(humanName.value)),
  queryFn: ({ signal }) => humanFilesApi.getQuota(humanName.value, { signal }),
  enabled: computed(() => Boolean(humanName.value)),
  retry: false,
  staleTime: FILES_STALE_MS,
  gcTime: FILES_GC_MS,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
});

const directoryEntries = computed(() =>
  withDirPaths(dirQuery.data.value?.entries ?? [], dirPath.value),
);

const recursiveEntries = computed<HumanFileEntry[]>(() => {
  const pages = recursiveQuery.data.value?.pages ?? [];
  return pages.flatMap((page) =>
    page.entries.map((e) => ({
      name: e.path.split('/').pop() || e.path,
      type: 'file' as const,
      size: e.size,
      updatedAt: e.updatedAt,
      path: e.path,
      etag: e.etag,
    })),
  );
});

const entries = computed(() =>
  recursive.value ? recursiveEntries.value : directoryEntries.value,
);

const loading = computed(() =>
  recursive.value ? recursiveQuery.isPending.value : dirQuery.isPending.value,
);
// 有旧数据就先把错误降级成「部分更新失败」提示，不拿错误占位替换整份列表
// （递归翻页失败尤其如此：已加载页必须留在屏上）。
const listError = computed(() => {
  if (recursive.value) {
    return recursiveQuery.data.value ? null : recursiveQuery.error.value;
  }
  return dirQuery.data.value ? null : dirQuery.error.value;
});
const listStatus = computed(() =>
  listError.value ? statusOf(listError.value) : '',
);
// 旧数据仍在屏上时的「部分更新失败」文案（错误占位只留给首屏失败）。
// 翻页失败由列表底部的专属提示承载，这里不重复报。
const pageError = computed(
  () => recursive.value && recursiveQuery.isFetchNextPageError.value,
);
const staleErrorText = computed(() => {
  if (loading.value || listStatus.value || pageError.value) return '';
  if (recursive.value) {
    return recursiveQuery.isError.value
      ? filesErrorText(recursiveQuery.error.value)
      : '';
  }
  return dirQuery.isError.value ? filesErrorText(dirQuery.error.value) : '';
});

// 全局搜索数据：首屏 1000 条递归平铺；后续 cursor 只在「加载更多」时显式续拉。
const searchData = useInfiniteQuery({
  queryKey: computed(() =>
    filesQueryKeys.searchTerm(humanName.value, searchTerm.value),
  ),
  queryFn: ({ pageParam, signal }) =>
    humanFilesApi.listRecursive(
      humanName.value,
      pageParam
        ? { cursor: pageParam, limit: SEARCH_FETCH_LIMIT, signal }
        : { limit: SEARCH_FETCH_LIMIT, signal },
    ),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (last) => last.nextKey ?? undefined,
  enabled: computed(
    () =>
      Boolean(humanName.value) &&
      searchQuery.value.active &&
      searchTerm.value !== '',
  ),
  retry: false,
  staleTime: SEARCH_STALE_MS,
  gcTime: FILES_GC_MS,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  // 换词时旧结果留屏到新结果到达（配合下面的「搜索中」指示）。
  placeholderData: keepPreviousData,
});

// 404/403/501（端点不可用）→ 降级「全局搜索不可用」，当前目录内容照常。
const searchStatus = computed(() => {
  const err = searchData.error.value;
  return err instanceof ApiError ? err.status : 0;
});
const searchUnavailable = computed(
  () =>
    searchStatus.value === 404 ||
    searchStatus.value === 403 ||
    searchStatus.value === 501,
);
const searchOn = computed(
  () => searchQuery.value.active && !searchUnavailable.value,
);

const searchEntries = computed<HumanFileEntry[]>(() => {
  const pages = searchData.data.value?.pages ?? [];
  return searchEntriesFromRecursive(pages.flatMap((page) => page.entries));
});

const searchRanked = computed(() =>
  rankSearchResults(searchEntries.value, searchQuery.value),
);

const searchPage = computed(() => {
  const pages = searchData.data.value?.pages ?? [];
  const last = pages.length > 0 ? pages[pages.length - 1] : null;
  return searchPageState({
    entries: searchEntries.value,
    nextKey: searchData.hasNextPage.value ? (last?.nextKey ?? '') : null,
    limit: SEARCH_FETCH_LIMIT,
  });
});

const searchPending = computed(
  () =>
    searchOn.value && (searchTerm.value === '' || searchData.isPending.value),
);
const searchErrorText = computed(() =>
  searchData.error.value && !searchUnavailable.value
    ? filesErrorText(searchData.error.value)
    : '',
);
const searchLoadingMore = computed(() => searchData.isFetchingNextPage.value);

const sortedEntries = computed(() =>
  sortFileEntries(entries.value, sort.value),
);

const sortedChildren = computed(() => {
  if (view.value !== 'tree') return children.value;
  const sorted = sortTreeLevels(
    sortedEntries.value,
    children.value,
    sort.value,
  );
  return sorted.children;
});

const treeRows = computed<TreeRow[]>(() =>
  view.value === 'tree'
    ? flattenTree({
        roots: sortedEntries.value,
        children: sortedChildren.value,
        expanded: expanded.value,
      })
    : [],
);

const knownEntries = computed(() =>
  view.value === 'tree'
    ? collectTreeEntries(sortedEntries.value, sortedChildren.value)
    : sortedEntries.value,
);

const visiblePaths = computed(() =>
  view.value === 'tree'
    ? treeRows.value.map((row) => row.path)
    : sortedEntries.value.map((e) => entryRowPath(e, dirPath.value)),
);

const detailEntry = computed(() => {
  const focused = focusedPath.value;
  if (!focused) return null;
  const inDir = knownEntries.value.find(
    (e) => entryRowPath(e, dirPath.value) === focused,
  );
  if (inDir) return inDir;
  // 搜索结果里的文件不在当前目录 → 详情槽回落到搜索条目。
  return (
    searchEntries.value.find((e) => entryRowPath(e, '') === focused) ?? null
  );
});

const knownPathSet = computed(
  () => new Set(knownEntries.value.map((e) => entryRowPath(e, dirPath.value))),
);

// 选择只保留仍可见的路径（换视图 / 折叠树 / 数据刷新都走这里，静默）。
// 数据变化后消失的条目：摘出选择 / 关掉悬空详情，并提示一次。
let prevKnown: null | ReadonlySet<string> = null;
watch(
  [knownPathSet, searchOn, visiblePaths],
  ([known, on, paths], old) => {
    const before = selected.value;
    if (old[2] !== paths) {
      const next = pruneSelection(paths, before);
      if (next.removed.length > 0) selected.value = next.selected;
    }
    const prev = prevKnown;
    prevKnown = known;
    // 搜索态展示的是另一份结果集，目录缓存刷新不该牵动它。
    if (!prev || prev.size === 0 || on) return;
    const vanished: string[] = [];
    for (const p of prev) if (!known.has(p)) vanished.push(p);
    if (vanished.length === 0) return;
    const dropped = vanished.filter((p) => before.has(p));
    if (dropped.length > 0) {
      const next = pruneSelection(paths, selected.value);
      if (next.removed.length > 0) selected.value = next.selected;
      toast.info(`${dropped.length} 个已选项已不存在，已从选择中移除`, {
        id: 'files-selection-pruned',
      });
    }
    if (focusedPath.value && vanished.includes(focusedPath.value)) {
      focusedPath.value = null;
    }
  },
  { immediate: true },
);

const targetDir = computed(() =>
  resolveTargetDir(uploadDir.value, dirPath.value),
);

// ── 刷新 / 失效（stale-while-revalidate）─────────────────────────────
/** 当前视图必要 query（目录 / 递归当前页 / quota）——手动刷新只碰这些。 */
function refetchCurrent() {
  if (!humanName.value) return;
  if (searchOn.value) {
    void searchData.refetch();
    return;
  }
  if (recursive.value) void recursiveQuery.refetch();
  else void dirQuery.refetch();
  void quotaQuery.refetch();
}

/** 写操作后：只失效相关 key（搜索快照与无关目录不动）。 */
function afterWrite(
  kind: FilesWriteKind,
  options: { destDir?: string; dir?: string } = {},
) {
  if (!humanName.value) return;
  const keys = queryKeysForWrite({
    kind,
    human: humanName.value,
    dir: options.dir ?? dirPath.value,
    destDir: options.destDir,
  });
  for (const key of keys) void queryClient.invalidateQueries({ queryKey: key });
  if (kind !== 'quota' && kind !== 'purge') {
    // 结构变了：树懒加载的分支缓存既可能多也可能少，丢掉重拉。
    children.value = new Map();
    expanded.value = new Set();
    treeErrors.value = {};
  }
}

/** 编辑器保存 / 上传队列收尾：内容变化但不重置视图状态。 */
function mutateDone() {
  afterWrite('upload');
}

// ── 乐观缓存补丁（返回回滚）─────────────────────────────────────────
function patchDirCache(
  dir: string,
  patch: (_entries: HumanFileEntry[]) => HumanFileEntry[],
): () => void {
  const key = filesQueryKeys.dir(humanName.value, dir);
  const prev = queryClient.getQueryData<HumanFileListResponse>(key);
  if (!prev) return () => {};
  const next = patch(prev.entries);
  if (next === prev.entries) return () => {};
  queryClient.setQueryData<HumanFileListResponse>(key, {
    ...prev,
    entries: next,
  });
  return () => {
    queryClient.setQueryData(key, prev);
  };
}

function upsertInDir(dir: string, entry: HumanFileEntry): () => void {
  return patchDirCache(dir, (list) => {
    const target = entryRowPath(entry, dir);
    const index = list.findIndex((e) => entryRowPath(e, dir) === target);
    if (index === -1) return [...list, entry];
    const next = [...list];
    next[index] = { ...list[index], ...entry };
    return next;
  });
}

function removeFromDir(dir: string, path: string): () => void {
  return patchDirCache(dir, (list) => {
    const next = list.filter((e) => entryRowPath(e, dir) !== path);
    return next.length === list.length ? list : next;
  });
}

/** 重命名 / 移动的乐观替换：同目录就地换名，跨目录从源目录摘下再插到目标目录。 */
function optimisticMove(
  entry: HumanFileEntry | null,
  from: string,
  to: string,
): () => void {
  const sourceDir = parentDir(from);
  const destDir = parentDir(to);
  if (sourceDir === destDir) {
    return patchDirCache(sourceDir, (list) =>
      mergeOptimisticRename(list, from, to),
    );
  }
  const undoSource = removeFromDir(sourceDir, from);
  const moved = entry ? mergeOptimisticRename([entry], from, to)[0] : null;
  const undoDest = moved ? upsertInDir(destDir, moved) : () => {};
  return () => {
    undoDest();
    undoSource();
  };
}

// 页面隐藏不轮询；回到可见且距上次成功 >60s 才后台重取（不换骨架、不清搜索）。
let lastAutoRefresh = 0;
function onVisible() {
  if (document.visibilityState === 'hidden' || !humanName.value) return;
  const now = Date.now();
  if (!shouldBackgroundRefresh(lastAutoRefresh, now, MIN_REFETCH_GAP_MS)) {
    return;
  }
  let keys: ReadonlyArray<readonly unknown[]>;
  if (searchOn.value) {
    keys = [filesQueryKeys.searchTerm(humanName.value, searchTerm.value)];
  } else if (recursive.value) {
    keys = [
      filesQueryKeys.recursive(humanName.value),
      filesQueryKeys.quota(humanName.value),
    ];
  } else {
    keys = [
      filesQueryKeys.dir(humanName.value, dirPath.value),
      filesQueryKeys.quota(humanName.value),
    ];
  }
  let lastSuccess = 0;
  for (const key of keys) {
    lastSuccess = Math.max(
      lastSuccess,
      queryClient.getQueryState(key)?.dataUpdatedAt ?? 0,
    );
  }
  if (!shouldBackgroundRefresh(lastSuccess, now, VISIBLE_REFRESH_AFTER_MS)) {
    return;
  }
  lastAutoRefresh = now;
  for (const key of keys) {
    void queryClient.refetchQueries({ queryKey: key, type: 'active' });
  }
}

const refreshing = computed(() => {
  if (searchOn.value) return searchData.isFetching.value;
  return recursive.value
    ? recursiveQuery.isFetching.value
    : dirQuery.isFetching.value;
});
// 已有数据时的后台更新：给用户一条轻量提示，不拿骨架盖住列表。
const backgroundUpdating = computed(
  () => !loading.value && (refreshing.value || quotaQuery.isFetching.value),
);

// ── 布局测量 ───────────────────────────────────────────────────────
const containerRef = ref<HTMLDivElement | null>(null);
const listRef = ref<HTMLDivElement | null>(null);
const containerWidth = ref(1200);
const listWidth = ref(0);
let resizeObserver: null | ResizeObserver = null;

const layout = computed(() =>
  effectiveLayoutMode({
    containerWidth: containerWidth.value,
    listWidth: listWidth.value,
    listMeasured: listWidth.value > 0,
  }),
);
const listWidthForColumns = computed(() =>
  layout.value === 'split'
    ? listWidth.value || containerWidth.value - 392
    : containerWidth.value,
);
const columns = computed(() =>
  columnsFor(listWidthForColumns.value, multiSelect.value),
);
const panes = computed(() =>
  panesFor(layout.value, Boolean(focusedPath.value && detailEntry.value)),
);

// ── 选择 / 焦点 ─────────────────────────────────────────────────────
function clearFocusAndSelection() {
  focusedPath.value = null;
  selected.value = clearSelection();
  anchor.value = null;
  multiSelect.value = false;
  uploadDir.value = '';
}

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  if (
    trashOpen.value ||
    quotaOpen.value ||
    newFolderOpen.value ||
    renameTarget.value ||
    moveTarget.value ||
    editTarget.value ||
    deleteTarget.value
  ) {
    return;
  }
  // 搜索态：Esc 先清空搜索并回到当前目录（再按才清选择 / 焦点）。
  if (searchRaw.value !== '') {
    clearSearch();
    return;
  }
  clearFocusAndSelection();
}

onMounted(() => {
  document.addEventListener('visibilitychange', onVisible);
  document.addEventListener('keydown', onKey);
  if (typeof ResizeObserver === 'undefined') return;
  const container = containerRef.value;
  const list = listRef.value;
  resizeObserver = new ResizeObserver(() => {
    if (container) {
      containerWidth.value =
        container.getBoundingClientRect().width || container.clientWidth || 0;
    }
    if (list) {
      listWidth.value =
        list.getBoundingClientRect().width || list.clientWidth || 0;
    }
  });
  if (container) resizeObserver.observe(container);
  if (list) resizeObserver.observe(list);
});

onUnmounted(() => {
  document.removeEventListener('visibilitychange', onVisible);
  document.removeEventListener('keydown', onKey);
  resizeObserver?.disconnect();
  resizeObserver = null;
});

function onRowClick(entry: HumanFileEntry, e: MouseEvent | null) {
  const path = entryRowPath(entry, dirPath.value);
  const isDir = entry.type === 'directory';
  const intent = rowClickIntent({
    multiSelect: multiSelect.value,
    shiftKey: Boolean(e?.shiftKey),
    toggleKey: Boolean(e?.ctrlKey || e?.metaKey),
  });
  const prevFocus = focusedPath.value;
  focusedPath.value = path;
  if (view.value === 'tree') uploadDir.value = isDir ? path : '';
  if (intent.focusOnly) return;
  if (intent.enterMulti) multiSelect.value = true;
  const anchorPath =
    anchor.value ??
    (prevFocus !== null &&
    prevFocus !== path &&
    visiblePaths.value.includes(prevFocus)
      ? prevFocus
      : null);
  const r = clickSelection(selected.value, path, {
    shiftKey: intent.range,
    toggleKey: intent.toggle,
    anchor: anchorPath,
    paths: visiblePaths.value,
  });
  selected.value = new Set(r.selected);
  anchor.value = r.anchor;
}

function onToggleSelect(entry: HumanFileEntry, e: MouseEvent | null) {
  const path = entryRowPath(entry, dirPath.value);
  multiSelect.value = true;
  const prev = selected.value;
  const paths = visiblePaths.value;
  let next: null | Set<string> = null;
  if (e?.shiftKey && anchor.value) {
    const ai = paths.indexOf(anchor.value);
    const bi = paths.indexOf(path);
    if (ai !== -1 && bi !== -1) {
      const [lo, hi] = ai <= bi ? [ai, bi] : [bi, ai];
      next = new Set(prev);
      for (const p of paths.slice(lo, hi + 1)) next.add(p);
    }
  }
  if (!next) {
    next = new Set(prev);
    if (next.has(path)) next.delete(path);
    else next.add(path);
  }
  selected.value = next;
  anchor.value = path;
}

function onTreeRowClick(row: TreeRow, e: MouseEvent) {
  onRowClick(row.entry, e);
  uploadDir.value = row.isDir ? row.path : '';
}

function toggleMultiSelect() {
  if (multiSelect.value) {
    selected.value = clearSelection();
    anchor.value = null;
  }
  multiSelect.value = !multiSelect.value;
}

function onSelectAll() {
  selected.value =
    selectAllState(selected.value, visiblePaths.value) === 'all'
      ? clearSelection()
      : new Set(visiblePaths.value);
}

// ── 目录导航 ───────────────────────────────────────────────────────
function enterDir(dir: string) {
  dirPath.value = dir;
  recursive.value = false;
  focusedPath.value = null;
  selected.value = clearSelection();
  anchor.value = null;
  uploadDir.value = '';
  expanded.value = new Set();
  children.value = new Map();
}

function onHumanChange(next: string) {
  humanName.value = next;
  enterDir('');
}

/** 搜索结果行：目录 = 进入并清搜索；文件 = 选中详情（保留结果）。 */
function activateSearchResult(entry: HumanFileEntry) {
  const path = resultRelPath(entry);
  if (entry.type === 'directory') {
    enterDir(path);
    clearSearch();
    return;
  }
  focusedPath.value = path;
}

// ── 树懒加载 / 键盘 ────────────────────────────────────────────────
async function toggleExpand(path: string) {
  const known = children.value.has(path) || treeLoading.value.has(path);
  const nextExpanded = new Set(expanded.value);
  if (nextExpanded.has(path)) nextExpanded.delete(path);
  else nextExpanded.add(path);
  expanded.value = nextExpanded;
  if (known) return;
  treeLoading.value = new Set(treeLoading.value).add(path);
  try {
    const res = await humanFilesApi.listDirectory(humanName.value, path);
    children.value = new Map(children.value).set(
      path,
      withDirPaths(res.entries, path),
    );
    treeErrors.value = Object.fromEntries(
      Object.entries(treeErrors.value).filter(([key]) => key !== path),
    );
  } catch (error) {
    treeErrors.value = { ...treeErrors.value, [path]: filesErrorText(error) };
  } finally {
    const nextLoading = new Set(treeLoading.value);
    nextLoading.delete(path);
    treeLoading.value = nextLoading;
  }
}

function onTreeKeyDown(e: KeyboardEvent) {
  const rows = treeRows.value;
  const focusedRow = rows.find((row) => row.path === focusedPath.value);
  if (e.key === ' ') {
    e.preventDefault();
    if (!focusedRow) return;
    if (focusedRow.isDir) void toggleExpand(focusedRow.path);
    else onToggleSelect(focusedRow.entry, null);
    return;
  }
  if (!isTreeNavKey(e.key)) return;
  e.preventDefault();
  const index = rows.findIndex((row) => row.path === focusedPath.value);
  const cur = Math.max(index, 0);
  if (e.key === 'ArrowLeft') {
    const row = rows[cur];
    if (row?.isDir && row.expanded) {
      const next = new Set(expanded.value);
      next.delete(row.path);
      expanded.value = next;
    }
    return;
  }
  const nextIndex = treeKeyNav(
    { rows, index: cur },
    e.key,
    (p) => void toggleExpand(p),
  );
  const row = rows[nextIndex];
  if (e.key === 'Enter') {
    if (row && !row.isDir) onRowClick(row.entry, null);
    return;
  }
  if (row) {
    focusedPath.value = row.path;
    uploadDir.value = row.isDir ? row.path : '';
  }
}

// ── 下载 ───────────────────────────────────────────────────────────
async function doDownload(
  path: string,
  name: string,
  size?: number,
): Promise<boolean> {
  try {
    const blob = await humanFilesApi.download(humanName.value, path, { size });
    saveBlob(blob, name.split('/').pop() || name);
    return true;
  } catch (error) {
    toast.error('下载失败', { description: filesErrorText(error) });
    return false;
  }
}

// ── 上传 ───────────────────────────────────────────────────────────
function enqueueFiles(files: { file: File; relPath: string }[], dir: string) {
  if (files.length === 0) return;
  const prefix = `${Date.now()}:`;
  const items = makeUploadItems(
    files.map((f) => ({
      name: f.file.name,
      size: f.file.size,
      relPath: f.relPath,
    })),
    dir,
    prefix,
  );
  items.forEach((item, i) => {
    const source = files[i];
    if (source) uploadFiles.set(item.id, source.file);
  });
  uploadItems.value = [...uploadItems.value, ...items];
  showUploads.value = true;
}

async function runUpload(item: UploadItem) {
  const file = uploadFiles.get(item.id);
  if (!file) {
    uploadItems.value = markUploadStatus(
      uploadItems.value,
      item.id,
      'failed',
      '文件已失效，请重新选择',
    );
    return;
  }
  const ctrl = new AbortController();
  uploadAborts.set(item.id, ctrl);
  // 拖入目录：先建相对子目录（.keep 占位，失败不阻断——根目录仍可写）。
  const parent = item.path.includes('/')
    ? item.path.slice(0, item.path.lastIndexOf('/'))
    : '';
  if (parent) {
    try {
      await humanFilesApi.makeDirectory(humanName.value, parent);
    } catch {
      /* 子目录创建失败由上传错误统一提示 */
    }
  }
  try {
    await humanFilesApi.uploadFile(humanName.value, item.path, file, {
      signal: ctrl.signal,
    });
    uploadItems.value = markUploadStatus(uploadItems.value, item.id, 'success');
    // 逐项落进当前目录缓存：队列跑完不再整页刷新，只有「收尾」才做一次校正。
    upsertInDir(parent, {
      name: item.path.split('/').pop() ?? item.name,
      path: item.path,
      type: 'file',
      size: file.size,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    uploadItems.value = markUploadStatus(
      uploadItems.value,
      item.id,
      'failed',
      filesErrorText(error),
    );
  } finally {
    uploadAborts.delete(item.id);
  }
}

const progress = computed(() => uploadProgress(uploadItems.value));

watch(uploadItems, (items) => {
  const ids = startableIds(items);
  if (ids.length === 0) return;
  for (const id of ids) {
    const item = items.find((it) => it.id === id);
    if (!item) continue;
    uploadItems.value = markUploadStatus(uploadItems.value, id, 'uploading');
    void runUpload(item);
  }
});

let completedKey = '';
watch(
  progress,
  (p) => {
    if (p.total === 0) return;
    const key = `${p.success}:${p.failed}:${p.total}`;
    if (p.finished === p.total && p.success > 0 && completedKey !== key) {
      completedKey = key;
      mutateDone();
    }
  },
  { immediate: true },
);

function cancelUpload(id: string) {
  uploadAborts.get(id)?.abort();
  uploadAborts.delete(id);
  uploadFiles.delete(id);
  const prev = uploadItems.value;
  const item = prev.find((it) => it.id === id);
  if (!item) return;
  uploadItems.value =
    item.status === 'waiting'
      ? prev.filter((it) => it.id !== id)
      : markUploadStatus(prev, id, 'failed', '已取消');
}

function retryOne(id: string) {
  uploadItems.value = retryUpload(uploadItems.value, id);
}

function onPick(fileList: FileList | null) {
  if (!fileList || fileList.length === 0) return;
  enqueueFiles(
    [...fileList].map((file) => ({ file, relPath: file.name })),
    targetDir.value,
  );
  if (fileInputRef.value) fileInputRef.value.value = '';
}

// ── 写操作 ─────────────────────────────────────────────────────────
async function ensureNoConflict(target: string) {
  const parent = target.includes('/')
    ? target.slice(0, target.lastIndexOf('/'))
    : '';
  const name = target.split('/').pop() ?? target;
  const res = await humanFilesApi.listDirectory(humanName.value, parent);
  if (res.entries.some((e) => e.name === name)) {
    throw new ApiError('目标路径已存在', 409, target);
  }
}

async function collectFilesUnder(root: string): Promise<string[]> {
  const out: string[] = [];
  const queue: string[] = [root];
  for (let guard = 0; queue.length > 0 && guard < 200; guard += 1) {
    const dir = queue.shift() as string;
    const res = await humanFilesApi.listDirectory(humanName.value, dir);
    for (const e of res.entries) {
      const child = entryRowPath(e, dir);
      if (e.type === 'directory') queue.push(child);
      else out.push(child);
    }
  }
  return out;
}

/** 重命名/移动 = 读→写→删（控制器无 move 端点；目录逐文件）。 */
async function copyAndRemove(from: string, to: string, isDir: boolean) {
  await ensureNoConflict(to);
  if (!isDir) {
    const blob = await humanFilesApi.download(humanName.value, from);
    await humanFilesApi.writeFile(humanName.value, to, blob);
    const { trashId } = await humanFilesApi.deleteFile(humanName.value, from);
    if (trashId) await humanFilesApi.purgeTrash(humanName.value, trashId);
    return;
  }
  const files = await collectFilesUnder(from);
  if (files.length === 0) {
    await humanFilesApi.makeDirectory(humanName.value, to);
  }
  for (const file of files) {
    const rel = file === from ? '' : file.slice(from.length + 1);
    if (!rel) continue;
    const target = `${to}/${rel}`;
    const blob = await humanFilesApi.download(humanName.value, file);
    await humanFilesApi.writeFile(humanName.value, target, blob);
    const { trashId } = await humanFilesApi.deleteFile(humanName.value, file);
    if (trashId) await humanFilesApi.purgeTrash(humanName.value, trashId);
  }
}

async function submitRename(plan: { from: string; to: string }) {
  const entry =
    knownEntries.value.find(
      (e) => entryRowPath(e, dirPath.value) === plan.from,
    ) ?? null;
  // 先换名（同目录就地替换 path），失败回滚并让弹窗显示错误。
  const rollback = optimisticMove(entry, plan.from, plan.to);
  try {
    await copyAndRemove(plan.from, plan.to, entry?.type === 'directory');
    if (focusedPath.value === plan.from) focusedPath.value = plan.to;
    afterWrite('rename', {
      dir: parentDir(plan.from),
      destDir: parentDir(plan.to),
    });
  } catch (error) {
    rollback();
    toast.error('重命名失败', { description: filesErrorText(error) });
    throw error;
  }
}

async function submitMove(plan: { from: string; to: string }) {
  const entry =
    knownEntries.value.find(
      (e) => entryRowPath(e, dirPath.value) === plan.from,
    ) ?? null;
  const rollback = optimisticMove(entry, plan.from, plan.to);
  try {
    await copyAndRemove(plan.from, plan.to, entry?.type === 'directory');
    if (focusedPath.value === plan.from) focusedPath.value = plan.to;
    afterWrite('move', {
      dir: parentDir(plan.from),
      destDir: parentDir(plan.to),
    });
  } catch (error) {
    rollback();
    toast.error('移动失败', { description: filesErrorText(error) });
    throw error;
  }
}

async function deleteEntry(path: string) {
  const { trashId } = await humanFilesApi.deleteFile(humanName.value, path);
  return trashId;
}

async function confirmDelete(purge: boolean) {
  const target = deleteTarget.value;
  if (!target) return;
  const human = humanName.value;
  // 先从当前目录摘掉（回收站可见性由失效保证），失败回滚。
  const rollback = removeFromDir(parentDir(target.path), target.path);
  let trashId = '';
  try {
    trashId = await deleteEntry(target.path);
  } catch (error) {
    rollback();
    toast.error('删除失败', { description: filesErrorText(error) });
    throw error;
  }
  if (purge && trashId) {
    try {
      await humanFilesApi.purgeTrash(human, trashId);
    } catch (error) {
      toast.error('彻底删除失败', { description: filesErrorText(error) });
    }
  } else if (trashId) {
    // 软删成功：撤销条 8s（复用 toast action 形态）。
    toast('已移入回收站', {
      description: target.name,
      duration: 8000,
      action: {
        label: '撤销',
        onClick: () => {
          void humanFilesApi
            .restoreTrash(human, trashId, false)
            .then(() => afterWrite('restore', { dir: parentDir(target.path) }))
            .catch((error: unknown) =>
              toast.error('撤销失败', { description: filesErrorText(error) }),
            );
        },
      },
    });
  }
  if (focusedPath.value === target.path) focusedPath.value = null;
  afterWrite(purge ? 'purge' : 'delete', { dir: parentDir(target.path) });
}

async function confirmBatchDelete() {
  const targets = knownEntries.value.filter((e) =>
    selected.value.has(entryRowPath(e, dirPath.value)),
  );
  const files = targets.filter((e) => e.type === 'file');
  const skippedDirs = targets.length - files.length;
  const deleted: string[] = [];
  let failed = 0;
  let firstError = '';
  const dir = dirPath.value;
  for (const e of files) {
    const path = entryRowPath(e, dir);
    try {
      await deleteEntry(path);
      deleted.push(path);
      removeFromDir(parentDir(path), path);
    } catch (error) {
      failed += 1;
      if (!firstError) firstError = filesErrorText(error);
    }
  }
  selected.value = clearSelection();
  anchor.value = null;
  focusedPath.value = null;
  // 批量删除只重建当前目录（+ 回收站/配额），已成功的逐项摘掉，不整页刷新。
  if (deleted.length > 0) afterWrite('delete');
  if (skippedDirs > 0) {
    toast.warning(`目录不支持批量删除，已跳过 ${skippedDirs} 个`);
  }
  toast[failed > 0 ? 'error' : 'success'](
    `删除完成：成功 ${deleted.length} 项${failed ? `，失败 ${failed} 项（${firstError}）` : ''}`,
  );
}

async function batchDownload() {
  const dir = dirPath.value;
  const targets = knownEntries.value.filter((e) =>
    selected.value.has(entryRowPath(e, dir)),
  );
  const files = targets.filter((e) => e.type === 'file');
  const skipped = targets.length - files.length;
  if (skipped > 0) toast.warning(`目录不支持下载，已跳过 ${skipped} 个`);
  let failed = 0;
  for (const e of files) {
    const ok = await doDownload(entryRowPath(e, dir), e.name, e.size);
    if (!ok) failed += 1;
  }
  if (failed > 0) toast.error(`下载完成，失败 ${failed} 项`);
}

async function onCreateFolder(name: string) {
  const dir = targetDir.value ? `${targetDir.value}/${name}` : name;
  const rollback = upsertInDir(parentDir(dir), {
    name,
    path: dir,
    type: 'directory',
    size: 0,
    updatedAt: new Date().toISOString(),
  });
  try {
    await humanFilesApi.makeDirectory(humanName.value, dir);
    afterWrite('create', { dir: parentDir(dir) });
  } catch (error) {
    rollback();
    toast.error('新建文件夹失败', { description: filesErrorText(error) });
    throw error;
  }
}

function onDrop(files: DroppedFile[], truncated: boolean) {
  if (truncated) toast.warning('已按 200 文件 / 200 MB 上限截断');
  enqueueFiles(
    files as unknown as { file: File; relPath: string }[],
    targetDir.value,
  );
}

// ── 派生 UI ─────────────────────────────────────────────────────────
const selectionSummary = computed(() => {
  const list = knownEntries.value.map((e) => ({
    path: entryRowPath(e, dirPath.value),
    size: e.size,
  }));
  return selectedSummary(list, selected.value);
});

const knownDirs = computed(() => {
  const dirs = new Set<string>();
  for (const e of knownEntries.value) {
    if (e.type !== 'directory') continue;
    dirs.add(entryRowPath(e, dirPath.value));
  }
  return [...dirs].toSorted();
});

const crumbs = computed(() => {
  const parts = dirPath.value.split('/').filter(Boolean);
  const list = [{ label: ROOT_LABEL, path: '' }];
  parts.forEach((part, i) => {
    list.push({ label: part, path: parts.slice(0, i + 1).join('/') });
  });
  return list;
});

const entryActions: EntryActions = {
  onDetails: (entry) => {
    focusedPath.value = entryRowPath(entry, dirPath.value);
    if (view.value === 'tree' && entry.type === 'directory') {
      uploadDir.value = entryRowPath(entry, dirPath.value);
    }
  },
  onDownload: (entry) =>
    void doDownload(entryRowPath(entry, dirPath.value), entry.name, entry.size),
  onRename: (entry) => {
    renameTarget.value = entryToTarget(entry, dirPath.value);
  },
  onMove: (entry) => {
    moveTarget.value = entryToTarget(entry, dirPath.value);
  },
  onEdit: (entry) => {
    editTarget.value = entryToTarget(entry, dirPath.value);
  },
  onDelete: (entry) => {
    deleteTarget.value = entryToTarget(entry, dirPath.value);
  },
  editable: (entry) => isEditableText(entry.name, entry.size),
};

const searchRowActions: SearchRowActions = {
  onEnter: activateSearchResult,
  onDetails: (entry) => {
    focusedPath.value = resultRelPath(entry);
  },
  onDownload: (entry) =>
    void doDownload(resultRelPath(entry), searchEntryName(entry), entry.size),
  onDelete: (entry) => {
    deleteTarget.value = entryToTarget(entry, '');
  },
};

const quota = computed(() => quotaQuery.data.value ?? null);
const percent = computed(() => quotaPercent(quota.value));
const quotaPending = computed(() => quotaQuery.isPending.value);

const trashEntries = computed(
  () => (trashQuery.data.value ?? []) as HumanTrashEntry[],
);
const trashStatus = computed(() => (trashQuery.isError.value ? 'err' : ''));
const trashErrorText = computed(() =>
  trashQuery.isError.value ? filesErrorText(trashQuery.error.value) : '',
);

const recursiveIsError = computed(() => recursiveQuery.isError.value);
const recursiveErrorText = computed(() =>
  filesErrorText(recursiveQuery.error.value),
);
const recursiveHasNextPage = computed(() => recursiveQuery.hasNextPage.value);
const recursiveFetchingNextPage = computed(
  () => recursiveQuery.isFetchingNextPage.value,
);

function retryRecursive() {
  void (recursiveQuery.isFetchNextPageError.value
    ? recursiveQuery.fetchNextPage()
    : recursiveQuery.refetch());
}

const detail = computed(() => {
  const current = detailEntry.value;
  if (!current) return null;
  const target = entryToTarget(current, dirPath.value);
  const entry =
    knownEntries.value.find(
      (e) => entryRowPath(e, dirPath.value) === target.path,
    ) ??
    searchEntries.value.find((e) => entryRowPath(e, '') === target.path) ??
    null;
  if (!entry) return null;
  const entryPath = entryRowPath(entry, dirPath.value);
  // 搜索结果的文件可能不在当前目录：详情里的目录上下文取它自己的父目录。
  const entryDir =
    searchOn.value && entry.path ? parentDir(entryPath) : dirPath.value;
  return {
    entry,
    entryPath,
    entryDir,
    childCount: loadedChildCount(
      searchOn.value ? searchEntries.value : entries.value,
      target.path,
    ),
  };
});

function onDetailOpenDir(entry: HumanFileEntry) {
  enterDir(entryRowPath(entry, dirPath.value));
  if (searchOn.value) clearSearch();
}

const overlayOpen = computed(
  () => panes.value.overlay !== null && Boolean(detailEntry.value),
);

const VIEW_OPTIONS = [
  ['list', List, '列表'],
  ['tree', FolderOpen, '树'],
  ['grid', Grid2X2, '网格'],
] as const;

function selectView(id: FilesView) {
  view.value = id;
  uploadDir.value = '';
  if (id === 'tree') recursive.value = false;
}

async function saveQuota(bytes: null | number) {
  // 乐观写配额条：失败回滚，弹窗按 thrown 显示错误。
  const key = filesQueryKeys.quota(humanName.value);
  const prev = queryClient.getQueryData<{
    quotaBytes: null | number;
    usedBytes: number;
  }>(key);
  if (prev) queryClient.setQueryData(key, { ...prev, quotaBytes: bytes });
  try {
    await humanFilesApi.setQuota(humanName.value, bytes);
  } catch (error) {
    if (prev) queryClient.setQueryData(key, prev);
    throw error;
  }
  afterWrite('quota');
}

async function restoreTrashEntry(entry: HumanTrashEntry, overwrite: boolean) {
  await humanFilesApi.restoreTrash(humanName.value, entry.id, overwrite);
  // 恢复项落回的目录可能不是当前目录；只失效相关 key，当前目录由刷新校正。
  afterWrite('restore', { dir: parentDir(entry.path) });
}

async function purgeTrashEntry(entry: HumanTrashEntry) {
  await humanFilesApi.purgeTrash(humanName.value, entry.id);
  afterWrite('purge');
}

const trashCount = computed(() => trashQuery.data.value?.length ?? 0);
const allState = computed(() =>
  selectAllState(selected.value, visiblePaths.value),
);
const treeError = computed(() => Object.values(treeErrors.value)[0]);

function onRootClick(e: MouseEvent) {
  if (isPageBlankClickTarget(e.target)) clearFocusAndSelection();
}

function openFilePicker() {
  fileInputRef.value?.click();
}

function onFileInputChange(e: Event) {
  onPick((e.target as HTMLInputElement).files);
}

function onSearchInput(e: Event) {
  searchRaw.value = (e.target as HTMLInputElement).value;
}

function onSearchKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.stopPropagation();
    clearSearch();
  }
}

function onSortKeyChange(e: Event) {
  sort.value = nextFileSort(
    sort.value,
    (e.target as HTMLSelectElement).value as FileSort['key'],
  );
}

function flipSortDir() {
  sort.value = {
    ...sort.value,
    dir: sort.value.dir === 'asc' ? 'desc' : 'asc',
  };
}

function onSort(key: FileSort['key']) {
  sort.value = nextFileSort(sort.value, key);
}

function onEnterDirEntry(entry: HumanFileEntry) {
  enterDir(entryRowPath(entry, dirPath.value));
}

function onTreeToggleSelect(row: TreeRow, e: MouseEvent) {
  onToggleSelect(row.entry, e);
}

function closeDetail() {
  focusedPath.value = null;
}

function onRenameOpenChange(open: boolean) {
  if (!open) renameTarget.value = null;
}

function onMoveOpenChange(open: boolean) {
  if (!open) moveTarget.value = null;
}

function onEditOpenChange(open: boolean) {
  if (!open) editTarget.value = null;
}

function onDeleteOpenChange(open: boolean) {
  if (!open) deleteTarget.value = null;
}
</script>

<template>
  <div
    ref="containerRef"
    class="flex min-h-0 flex-col gap-3"
    @click="onRootClick"
  >
    <!-- 顶部：人员 + 配额 + 工具条 -->
    <div class="flex flex-col gap-3">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div class="flex min-w-0 flex-wrap items-end gap-2">
          <div v-if="canAdmin" class="space-y-1">
            <span class="text-xs text-muted-foreground">人员</span>
            <Select :value="humanName" @update:value="onHumanChange">
              <SelectTrigger
                class="h-11 w-[200px] md:h-9"
                aria-label="选择人员"
              >
                <SelectValue placeholder="选择人员" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem
                  v-for="h in humans ?? []"
                  :key="h.name"
                  :value="h.name"
                >
                  {{ h.name }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div
            v-else
            class="flex h-11 items-center gap-2 rounded-md border bg-muted/30 px-3 text-xs md:h-9"
          >
            <Users class="size-3.5" aria-hidden="true" />
            当前用户：{{ humanName || '未识别' }}
            <Badge variant="outline" class="text-xs">只读提示</Badge>
          </div>
          <button
            v-if="quota"
            type="button"
            class="flex h-11 min-w-[190px] flex-col justify-center gap-1 rounded-md border px-3 text-left text-xs hover:bg-accent/40 md:h-9"
            aria-label="编辑配额"
            @click="quotaOpen = true"
          >
            <span class="flex items-center justify-between gap-3">
              <span class="text-muted-foreground">配额</span>
              <span class="tabular-nums">
                {{ formatQuotaValue(quota.usedBytes) }} /
                {{ formatQuotaValue(quota.quotaBytes) }}
              </span>
            </span>
            <Progress :value="percent ?? 0" class="h-1" />
          </button>
          <div
            v-else
            class="flex h-11 items-center rounded-md border px-3 text-xs text-muted-foreground md:h-9"
          >
            {{ quotaPending ? '配额加载中…' : '配额不可用' }}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <input
            ref="fileInputRef"
            type="file"
            multiple
            class="hidden"
            data-testid="files-upload-input"
            @change="onFileInputChange"
          />
          <Button class="min-h-11 md:min-h-9" @click="openFilePicker">
            <Upload class="size-4" aria-hidden="true" />
            <span class="hidden sm:inline">上传文件</span>
          </Button>
          <Button
            variant="outline"
            class="min-h-11 md:min-h-9"
            aria-label="新建文件夹"
            @click="newFolderOpen = true"
          >
            <FolderPlus class="size-4" aria-hidden="true" />
            <span class="hidden sm:inline">新建文件夹</span>
          </Button>
          <Button
            :variant="multiSelect ? 'secondary' : 'outline'"
            class="min-h-11 md:min-h-9"
            :aria-pressed="multiSelect"
            @click="toggleMultiSelect"
          >
            <List class="size-4" aria-hidden="true" />
            <span class="hidden sm:inline">多选</span>
          </Button>
          <Button
            variant="outline"
            class="min-h-11 md:min-h-9"
            :aria-label="`回收站${trashCount ? `（${trashCount}）` : ''}`"
            @click="trashOpen = true"
          >
            <Trash class="size-4" aria-hidden="true" />
            <span class="hidden sm:inline">回收站</span>
            <Badge
              v-if="trashCount > 0"
              variant="secondary"
              class="ml-1 h-5 px-1 text-xs"
            >
              {{ trashCount }}
            </Badge>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            class="size-11 md:size-9"
            aria-label="刷新"
            title="刷新当前视图（保留选中与滚动位置）"
            :disabled="loading || refreshing"
            @click="refetchCurrent()"
          >
            <RefreshCw
              :class="cn('size-4', (loading || refreshing) && 'animate-spin')"
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>

      <!-- 面包屑 + 全局搜索 + 视图切换 + 排序 -->
      <div class="flex flex-wrap items-center gap-2">
        <div
          v-if="searchOn"
          class="flex min-w-0 flex-1 items-center gap-2 text-xs"
          data-testid="files-search-summary"
        >
          <span class="truncate font-medium">
            搜索结果 · {{ searchRanked.matched }} 项
          </span>
        </div>
        <div
          v-else
          class="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-xs"
        >
          <span
            v-for="(crumb, index) in crumbs"
            :key="crumb.path || 'root'"
            class="flex items-center gap-1"
          >
            <ChevronRight
              v-if="index > 0"
              class="size-3 text-muted-foreground"
              aria-hidden="true"
            />
            <button
              type="button"
              :class="
                cn(
                  'min-h-11 max-w-[60vw] cursor-pointer truncate rounded px-2 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8',
                  index === crumbs.length - 1
                    ? 'font-medium'
                    : 'text-muted-foreground',
                )
              "
              @click="enterDir(crumb.path)"
            >
              {{ crumb.label }}
            </button>
          </span>
          <Badge
            v-if="targetDir && targetDir !== dirPath"
            variant="outline"
            class="ml-1 text-xs"
          >
            上传/新建目标：{{ targetDir }}/
          </Badge>
        </div>

        <!-- 全局搜索（跨目录名称 / 路径）：44px 高；有内容出清除；<2 字符只提示。 -->
        <div class="flex w-full min-w-0 flex-col gap-1 sm:w-[280px]">
          <div class="relative min-w-0">
            <Search
              class="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="text"
              :value="searchRaw"
              aria-label="搜索全部文件"
              placeholder="搜索全部文件（名称或路径）"
              class="h-11 w-full min-w-0 rounded-md border bg-background pr-12 pl-8 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              @input="onSearchInput"
              @keydown="onSearchKeyDown"
            />
            <button
              v-if="searchRaw !== ''"
              type="button"
              aria-label="清除搜索"
              class="absolute right-0 top-1/2 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:size-9"
              @click="clearSearch"
            >
              <X class="size-4" aria-hidden="true" />
            </button>
          </div>
          <span
            v-if="searchQuery.tooShort"
            class="text-xs text-muted-foreground"
          >
            输入至少 2 个字符
          </span>
        </div>

        <template v-if="!searchOn">
          <div
            class="inline-flex items-center gap-1 rounded-lg bg-muted p-[3px]"
            role="group"
            aria-label="文件视图"
          >
            <button
              v-for="[id, Icon, label] in VIEW_OPTIONS"
              :key="id"
              type="button"
              :aria-pressed="view === id"
              :aria-label="label"
              :class="
                cn(
                  'flex size-11 cursor-pointer items-center justify-center rounded-md text-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:size-9',
                  view === id
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )
              "
              @click="selectView(id)"
            >
              <component :is="Icon" class="size-4" aria-hidden="true" />
            </button>
          </div>

          <select
            aria-label="排序键"
            :value="sort.key"
            class="min-h-11 rounded-md border bg-background px-2 text-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-9 sm:min-h-9"
            @change="onSortKeyChange"
          >
            <option value="name">名称</option>
            <option value="size">大小</option>
            <option value="type">类型</option>
            <option value="updatedAt">修改时间</option>
          </select>
          <Button
            variant="ghost"
            size="sm"
            class="min-h-11 sm:min-h-9"
            :aria-label="sort.dir === 'asc' ? '升序' : '降序'"
            @click="flipSortDir"
          >
            {{ sort.dir === 'asc' ? '↑' : '↓' }}
          </Button>
          <Button
            v-if="view === 'list' || view === 'grid'"
            :variant="recursive ? 'secondary' : 'ghost'"
            size="sm"
            class="min-h-11 sm:min-h-9"
            :aria-pressed="recursive"
            @click="recursive = !recursive"
          >
            全部文件
          </Button>
        </template>
      </div>

      <!-- 端点不可用降级：搜索不生效，当前目录内容照常可见。 -->
      <div
        v-if="searchQuery.active && searchUnavailable"
        role="alert"
        class="rounded-xl border border-status-waiting/30 bg-status-waiting/5 p-3 text-xs text-status-waiting"
      >
        全局搜索不可用（当前目录内容不受影响）
      </div>
    </div>

    <div
      v-if="backgroundUpdating"
      role="status"
      aria-live="polite"
      class="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground"
      data-testid="files-updating-bar"
    >
      <Loader2 class="size-3 animate-spin" aria-hidden="true" />
      正在后台更新…
    </div>

    <UploadQueuePanel
      v-if="showUploads && uploadItems.length > 0"
      :items="uploadItems"
      :progress="progress"
      @retry="retryOne"
      @cancel="cancelUpload"
      @dismiss="showUploads = false"
    />

    <!-- 批量条：sticky 且留在文档流内（不覆盖最后一行），窄屏贴底留 8px 呼吸 -->
    <div
      v-if="multiSelect && selected.size > 0"
      class="sticky bottom-2 z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-card/95 p-2 shadow-sm backdrop-blur"
    >
      <span class="text-xs">
        已选 {{ selectionSummary.count }} 项 ·
        {{ fmtBytes(selectionSummary.bytes) }}
      </span>
      <div class="ml-auto flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          class="min-h-11 sm:min-h-9"
          @click="batchDownload()"
        >
          <Download class="size-3.5" aria-hidden="true" /> 下载
        </Button>
        <Button
          variant="ghost"
          size="sm"
          class="min-h-11 text-destructive sm:min-h-9"
          @click="batchDeleteOpen = true"
        >
          <Trash class="size-3.5" aria-hidden="true" /> 删除
        </Button>
        <Button
          variant="ghost"
          size="sm"
          class="min-h-11 sm:min-h-9"
          @click="clearFocusAndSelection"
        >
          <X class="size-3.5" aria-hidden="true" /> 取消选择
        </Button>
      </div>
    </div>

    <!-- 主区：列表 + 详情 -->
    <div class="flex min-h-0 flex-1 gap-3">
      <div ref="listRef" class="flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          v-if="staleErrorText !== '' && !searchOn"
          role="alert"
          class="mb-2 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
        >
          <span class="min-w-0 flex-1">
            更新失败：{{ staleErrorText }}（屏上是上次结果）
          </span>
          <Button
            variant="ghost"
            size="sm"
            class="min-h-11 sm:min-h-9"
            @click="refetchCurrent()"
          >
            重试
          </Button>
        </div>
        <div v-if="searchOn" class="min-h-0 min-w-0 flex-1 overflow-auto">
          <FileSearchResults
            :ranked="searchRanked"
            :page="searchPage"
            :pending="searchPending"
            :error="searchErrorText"
            :loading-more="searchLoadingMore"
            :selected-path="focusedPath"
            :actions="searchRowActions"
            @activate="activateSearchResult"
            @load-more="searchData.fetchNextPage()"
          />
        </div>
        <div
          v-else-if="listStatus === '404'"
          role="alert"
          class="rounded-xl border border-status-waiting/30 bg-status-waiting/5 p-4 text-sm text-status-waiting"
        >
          无权限或不存在（该文件区不可见）
        </div>
        <div
          v-else-if="listStatus === 'err'"
          role="alert"
          class="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
        >
          <span class="min-w-0 flex-1">{{ filesErrorText(listError) }}</span>
          <Button
            variant="ghost"
            size="sm"
            class="min-h-11 sm:min-h-9"
            @click="refetchCurrent()"
          >
            重试
          </Button>
        </div>
        <div v-else-if="loading" class="space-y-2 py-3" aria-hidden="true">
          <div v-for="i in 5" :key="i" class="h-6 w-full rounded shimmer"></div>
        </div>
        <div
          v-else-if="sortedEntries.length === 0"
          class="rounded-xl border border-dashed p-8 text-center"
        >
          <FolderOpen
            class="mx-auto size-8 text-muted-foreground"
            aria-hidden="true"
          />
          <p class="mt-2 text-sm">
            {{ recursive ? '文件区还没有文件' : '此目录还是空的' }}
          </p>
          <Button variant="link" class="mt-1 min-h-11" @click="openFilePicker">
            上传一个文件
          </Button>
        </div>
        <FileDropTarget
          v-else
          :drop-dir="view === 'tree' ? uploadDir || null : null"
          @drop="onDrop"
        >
          <div
            class="min-h-0 flex-1 overflow-auto"
            :tabindex="view === 'tree' ? 0 : undefined"
            @keydown="view === 'tree' ? onTreeKeyDown($event) : undefined"
          >
            <ListView
              v-if="view === 'list'"
              :entries="sortedEntries"
              :dir-path="dirPath"
              :columns="columns"
              :sort="sort"
              :focused-path="focusedPath"
              :selected="selected"
              :all-state="allState"
              :actions="entryActions"
              @sort="onSort"
              @row-click="onRowClick"
              @toggle-select="onToggleSelect"
              @enter-dir="onEnterDirEntry"
              @select-all="onSelectAll"
            />
            <TreeView
              v-else-if="view === 'tree'"
              :rows="treeRows"
              :columns="columns"
              :selected="selected"
              :focused-path="focusedPath"
              :actions="entryActions"
              :error="treeError"
              @toggle-expand="toggleExpand"
              @row-click="onTreeRowClick"
              @toggle-select="onTreeToggleSelect"
            />
            <GridView
              v-else
              :human-name="humanName"
              :entries="sortedEntries"
              :dir-path="dirPath"
              :selected="selected"
              :focused-path="focusedPath"
              :multi-select="multiSelect"
              @row-click="onRowClick"
              @toggle-select="onToggleSelect"
              @enter-dir="onEnterDirEntry"
            />
            <div
              v-if="recursive && recursiveIsError"
              class="flex flex-wrap items-center justify-center gap-2 py-2 text-xs text-destructive"
            >
              <span>加载更多失败：{{ recursiveErrorText }}</span>
              <Button
                variant="outline"
                size="sm"
                class="min-h-11 sm:min-h-9"
                aria-label="重试加载更多"
                @click="retryRecursive"
              >
                重试
              </Button>
            </div>
            <div
              v-if="recursive && recursiveHasNextPage"
              class="flex justify-center py-2"
            >
              <Button
                variant="outline"
                size="sm"
                class="min-h-11 sm:min-h-9"
                :disabled="recursiveFetchingNextPage"
                @click="recursiveQuery.fetchNextPage()"
              >
                {{ recursiveFetchingNextPage ? '加载中…' : '加载更多' }}
              </Button>
            </div>
          </div>
        </FileDropTarget>
      </div>

      <FilesSectionDetail
        v-if="panes.detail === 'detail' && detail"
        :human-name="humanName"
        :entry="detail.entry"
        :path="detail.entryPath"
        :dir-path="detail.entryDir"
        :child-count="detail.childCount"
        :can-admin="canAdmin"
        @close="closeDetail"
        @download="entryActions.onDownload"
        @rename="entryActions.onRename"
        @move="entryActions.onMove"
        @edit="entryActions.onEdit"
        @delete="entryActions.onDelete"
        @open-dir="onDetailOpenDir"
      />
      <div
        v-if="panes.detail === 'empty-state'"
        class="hidden w-[380px] shrink-0 md:block"
        data-testid="files-detail-rail"
      >
        <DetailPlaceholder
          mode="pick"
          :loading="loading"
          :empty="entries.length === 0"
        />
      </div>
    </div>

    <!-- drawer / sheet 浮层 -->
    <div
      v-if="overlayOpen && detailEntry"
      :class="
        cn(
          'fixed inset-0 z-40 flex bg-black/40',
          panes.overlay === 'drawer' ? 'justify-end' : 'items-end',
        )
      "
      role="dialog"
      aria-modal="true"
      aria-label="文件详情"
    >
      <button
        type="button"
        aria-label="关闭详情"
        class="absolute inset-0 cursor-default"
        @click="closeDetail"
      ></button>
      <div
        :class="
          cn(
            'relative z-10 overflow-hidden bg-card shadow-xl',
            panes.overlay === 'drawer'
              ? 'h-full w-[420px] max-w-[92vw]'
              : 'max-h-[85vh] w-full rounded-t-xl',
          )
        "
      >
        <div class="h-full overflow-y-auto p-2">
          <FilesSectionDetail
            v-if="detail"
            :human-name="humanName"
            :entry="detail.entry"
            :path="detail.entryPath"
            :dir-path="detail.entryDir"
            :child-count="detail.childCount"
            :can-admin="canAdmin"
            @close="closeDetail"
            @download="entryActions.onDownload"
            @rename="entryActions.onRename"
            @move="entryActions.onMove"
            @edit="entryActions.onEdit"
            @delete="entryActions.onDelete"
            @open-dir="onDetailOpenDir"
          />
        </div>
      </div>
    </div>

    <!-- 弹窗 -->
    <NewFolderDialog
      :open="newFolderOpen"
      :target-dir="targetDir"
      :on-create="onCreateFolder"
      @update:open="newFolderOpen = $event"
    />
    <RenameDialog
      :open="Boolean(renameTarget)"
      :target="renameTarget"
      :on-submit="submitRename"
      @update:open="onRenameOpenChange"
    />
    <MoveDialog
      :open="Boolean(moveTarget)"
      :target="moveTarget"
      :current-dir="dirPath"
      :known-dirs="knownDirs"
      :on-submit="submitMove"
      @update:open="onMoveOpenChange"
    />
    <TextEditorDialog
      :open="Boolean(editTarget)"
      :human-name="humanName"
      :target="editTarget"
      @update:open="onEditOpenChange"
      @saved="mutateDone"
    />
    <DeleteConfirmDialog
      :open="Boolean(deleteTarget)"
      :target="deleteTarget"
      :on-confirm="confirmDelete"
      @update:open="onDeleteOpenChange"
    />
    <DeleteConfirmDialog
      :open="batchDeleteOpen"
      :target="null"
      :count="selected.size"
      :on-confirm="confirmBatchDelete"
      @update:open="batchDeleteOpen = $event"
    />
    <QuotaDialog
      :open="quotaOpen"
      :quota="quota"
      :can-admin="canAdmin"
      :on-save="saveQuota"
      @update:open="quotaOpen = $event"
    />
    <TrashDialog
      :open="trashOpen"
      :entries="trashEntries"
      :status="trashStatus"
      :error="trashErrorText"
      :can-admin="canAdmin"
      :on-restore="restoreTrashEntry"
      :on-purge="purgeTrashEntry"
      @update:open="trashOpen = $event"
      @reload="trashQuery.refetch()"
    />
  </div>
</template>
