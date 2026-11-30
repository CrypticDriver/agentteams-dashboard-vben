<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { atFetch, resolveApiUrl } from '@/core/request';
import {
  AlertCircle,
  Download,
  FileText,
  Folder,
  Loader2,
  RefreshCw,
  Save,
} from '@lucide/vue';

interface WorkspaceTreeEntry {
  kind: 'directory' | 'file';
  modified_at?: string;
  name: string;
  path: string;
  preview_kind?: string;
  size?: null | number;
}

interface FileContent {
  content: string;
  etag?: string;
  preview_kind?: string;
}

type ListState = 'error' | 'loading' | 'ready' | 'unsupported';

/**
 * 工作区文件（知识库）只读浏览 + 文本编辑。
 * 读：Controller Docker 代理（dashboard 既有 workspace-files route，老 Controller 亦可用）。
 * 写：Controller PUT workspace-files/file-content（QwenPaw ≥ 2.1；404/403 → 只读降级）。
 */
const props = defineProps<{
  workerName: string;
}>();

const dir = ref('');
const state = ref<ListState>('loading');
const entries = ref<WorkspaceTreeEntry[]>([]);
const listError = ref('');
const selected = ref<null | WorkspaceTreeEntry>(null);
const file = ref<FileContent | null>(null);
const fileState = ref<'error' | 'idle' | 'loading'>('idle');
const fileError = ref('');
const draft = ref('');
const saving = ref(false);
const saveMessage = ref<null | { kind: 'err' | 'ok' | 'warn'; text: string }>(
  null,
);
const editable = ref(true);

const base = computed(
  () =>
    `/api/agentteams/workers/${encodeURIComponent(props.workerName)}/workspace-files`,
);

function isTextKind(kind: string | undefined, name: string): boolean {
  if (kind === 'markdown' || kind === 'text' || kind === 'csv') return true;
  if (kind === 'binary' || kind === 'image' || kind === 'pdf') return false;
  return /\.(?:md|markdown|txt|log|json|ya?ml|toml|csv|ts|tsx|js|py|go|sh)$/i.test(
    name,
  );
}

function formatSize(size: null | number | undefined): string {
  if (size === null || size === undefined) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

async function loadDir(path: string) {
  state.value = 'loading';
  listError.value = '';
  try {
    const res = await atFetch(
      `${base.value}/tree?path=${encodeURIComponent(path)}`,
      { cache: 'no-store' },
    );
    if (res.status === 404 || res.status === 403) {
      state.value = 'unsupported';
      return;
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      state.value = 'error';
      listError.value = body.error ?? `HTTP ${res.status}`;
      return;
    }
    const data = (await res.json()) as { entries?: WorkspaceTreeEntry[] };
    entries.value = Array.isArray(data.entries) ? data.entries : [];
    state.value = 'ready';
  } catch (error) {
    state.value = 'error';
    listError.value = error instanceof Error ? error.message : '网络错误';
  }
}

watch(
  base,
  (_next, _prev, onCleanup) => {
    const timer = setTimeout(() => void loadDir(''), 0);
    onCleanup(() => clearTimeout(timer));
  },
  { immediate: true },
);

async function openFile(entry: WorkspaceTreeEntry) {
  selected.value = entry;
  file.value = null;
  fileState.value = 'loading';
  fileError.value = '';
  saveMessage.value = null;
  editable.value = true;
  try {
    const res = await atFetch(
      `${base.value}/file-content?path=${encodeURIComponent(entry.path)}`,
      { cache: 'no-store' },
    );
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      fileState.value = 'error';
      fileError.value = body.error ?? `HTTP ${res.status}`;
      return;
    }
    const data = (await res.json()) as FileContent;
    file.value = data;
    draft.value = data.content ?? '';
    fileState.value = 'idle';
  } catch (error) {
    fileState.value = 'error';
    fileError.value = error instanceof Error ? error.message : '读取失败';
  }
}

async function save() {
  if (!selected.value || saving.value) return;
  saving.value = true;
  saveMessage.value = null;
  const content = draft.value;
  try {
    const res = await atFetch(
      `${base.value}/file-content?path=${encodeURIComponent(selected.value.path)}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content }),
      },
    );
    if (res.status === 404 || res.status === 403) {
      editable.value = false;
      saveMessage.value = {
        kind: 'warn',
        text: '该 Controller 暂不支持在线编辑工作区文件，可下载后离线修改。',
      };
      return;
    }
    if (res.status === 409) {
      saveMessage.value = {
        kind: 'err',
        text: '文件在编辑期间被修改（ETag 冲突），请重新载入后再保存。',
      };
      return;
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      saveMessage.value = {
        kind: 'err',
        text: body.error ?? body.message ?? `保存失败（HTTP ${res.status}）`,
      };
      return;
    }
    const data = (await res.json().catch(() => null)) as null | {
      etag?: string;
    };
    const prev = file.value;
    file.value = {
      content,
      etag: data?.etag ?? prev?.etag,
      preview_kind: prev?.preview_kind,
    };
    saveMessage.value = { kind: 'ok', text: '已保存' };
  } catch (error) {
    saveMessage.value = {
      kind: 'err',
      text: error instanceof Error ? error.message : '保存失败',
    };
  } finally {
    saving.value = false;
  }
}

function goRoot() {
  dir.value = '';
  selected.value = null;
  void loadDir('');
}

function isExpandable(entry: WorkspaceTreeEntry): boolean {
  return (
    entry.kind === 'directory' &&
    (entry.name === 'memory' || entry.name === 'digest')
  );
}

function onEntryClick(entry: WorkspaceTreeEntry) {
  if (entry.kind === 'directory') {
    if (!isExpandable(entry)) return;
    dir.value = entry.path;
    selected.value = null;
    void loadDir(entry.path);
    return;
  }
  void openFile(entry);
}

function onDraftInput(value: string) {
  draft.value = value;
  saveMessage.value = null;
}

const textFile = computed(() =>
  selected.value
    ? isTextKind(selected.value.preview_kind, selected.value.name)
    : false,
);

const downloadHref = computed(() =>
  selected.value
    ? resolveApiUrl(
        `${base.value}/file-content?path=${encodeURIComponent(selected.value.path)}&raw=1`,
      )
    : undefined,
);

function saveMessageClass(kind: 'err' | 'ok' | 'warn'): string {
  if (kind === 'ok') return 'text-emerald-600';
  return kind === 'warn' ? 'text-amber-600' : 'text-destructive';
}
</script>

<template>
  <p
    v-if="state === 'unsupported'"
    class="rounded-lg border border-dashed p-2.5 text-xs text-muted-foreground"
  >
    该 Worker 暂不支持工作区文件（Controller 未开放端点或无权限）。
  </p>
  <div
    v-else-if="state === 'loading'"
    class="flex items-center gap-2 p-2.5 text-xs text-muted-foreground"
  >
    <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
    工作区文件加载中…
  </div>
  <div
    v-else-if="state === 'error'"
    class="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
  >
    <AlertCircle class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span class="flex-1">工作区文件加载失败：{{ listError }}</span>
    <Button
      variant="ghost"
      size="sm"
      class="h-6 px-2 text-xs"
      @click="loadDir(dir)"
    >
      <RefreshCw class="mr-1 h-3 w-3" aria-hidden="true" />
      重试
    </Button>
  </div>
  <div v-else class="space-y-2 text-xs">
    <div class="flex items-center gap-1 text-muted-foreground">
      <button type="button" class="hover:underline" @click="goRoot">
        工作区
      </button>
      <span v-if="dir">/ {{ dir }}</span>
    </div>

    <p v-if="entries.length === 0" class="text-muted-foreground">
      工作区为空。
    </p>
    <ul v-else class="space-y-0.5">
      <li v-for="entry in entries" :key="entry.path">
        <button
          type="button"
          :class="`flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-muted ${selected?.path === entry.path ? 'bg-muted' : ''} ${entry.kind === 'directory' && !isExpandable(entry) ? 'text-muted-foreground' : ''}`"
          :disabled="entry.kind === 'directory' && !isExpandable(entry)"
          :title="
            entry.kind === 'directory' && !isExpandable(entry)
              ? '仅 memory/ 与 digest/ 支持展开'
              : undefined
          "
          @click="onEntryClick(entry)"
        >
          <Folder
            v-if="entry.kind === 'directory'"
            class="h-3.5 w-3.5 shrink-0"
            aria-hidden="true"
          />
          <FileText v-else class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ entry.name }}</span>
          <span
            v-if="entry.size !== null && entry.size !== undefined"
            class="ml-auto shrink-0 text-muted-foreground"
          >
            {{ formatSize(entry.size) }}
          </span>
        </button>
      </li>
    </ul>

    <div v-if="selected" class="space-y-2 rounded-lg border p-2">
      <div class="flex flex-wrap items-center gap-2">
        <span class="min-w-0 flex-1 truncate font-mono">
          {{ selected.path }}
        </span>
        <a
          class="inline-flex items-center gap-1 text-xs underline underline-offset-2"
          :href="downloadHref"
        >
          <Download class="h-3 w-3" aria-hidden="true" />
          下载
        </a>
      </div>
      <div
        v-if="fileState === 'loading'"
        class="flex items-center gap-2 text-muted-foreground"
      >
        <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        读取中…
      </div>
      <p v-if="fileState === 'error'" class="text-destructive">
        读取失败：{{ fileError }}
      </p>
      <template v-if="file">
        <template v-if="textFile">
          <Textarea
            :aria-label="`编辑 ${selected.path}`"
            :value="draft"
            class="min-h-40 font-mono text-xs"
            :readonly="!editable"
            @update:value="onDraftInput"
          />
          <div class="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              class="h-7 text-xs"
              :disabled="saving || !editable || draft === file.content"
              @click="save()"
            >
              <Loader2
                v-if="saving"
                class="mr-1 h-3 w-3 animate-spin"
                aria-hidden="true"
              />
              <Save v-else class="mr-1 h-3 w-3" aria-hidden="true" />
              保存
            </Button>
            <Button
              size="sm"
              variant="ghost"
              class="h-7 text-xs"
              :disabled="saving || draft === file.content"
              @click="draft = file.content"
            >
              还原
            </Button>
            <span
              v-if="saveMessage"
              :role="saveMessage.kind === 'err' ? 'alert' : undefined"
              :class="saveMessageClass(saveMessage.kind)"
            >
              {{ saveMessage.text }}
            </span>
          </div>
        </template>
        <p v-else class="text-muted-foreground">
          二进制/不可预览文件仅支持下载。
        </p>
      </template>
    </div>
  </div>
</template>
