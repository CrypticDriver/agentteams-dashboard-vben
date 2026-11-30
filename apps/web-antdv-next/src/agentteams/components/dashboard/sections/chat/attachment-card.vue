<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import HtmlPreview from '@/components/dashboard/html-preview.vue';
import { Button } from '@/components/ui/button';
import { atFetch } from '@/core/request';
import { mxcToDownloadUrl } from '@/lib/matrix-media';
import { useMatrixStore } from '@/lib/matrix-store';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Loader2,
} from '@lucide/vue';

const props = defineProps<{
  /** One-line variant for a full-text link inside the process fold. */
  compact?: boolean;
  /** Optional homeserver override (used to resolve mxc:// to a download URL). */
  homeserver?: string;
  payload: { filename: string; mimetype: string; url: string };
}>();

const TEXT_MIME =
  /^(text\/|application\/json|application\/xml|application\/x-|image\/svg)/;
const PREVIEW_LIMIT = 256 * 1024;

function friendlyMimeType(mimetype: string): string {
  if (mimetype.startsWith('text/')) return '文本';
  if (mimetype.startsWith('image/')) return '图片';
  if (mimetype.startsWith('application/pdf')) return 'PDF';
  if (mimetype.startsWith('application/json')) return 'JSON';
  if (mimetype.startsWith('application/x-') || mimetype.includes('shell'))
    return '脚本';
  if (mimetype.startsWith('application/zip') || mimetype.includes('archive'))
    return '压缩包';
  return mimetype || '附件';
}

const matrix = useMatrixStore();
const base = computed(() => props.homeserver || matrix.value.homeserver);
const downloadUrl = computed(() =>
  mxcToDownloadUrl(props.payload.url, base.value),
);
// ?download=true makes the homeserver send Content-Disposition: attachment
// so browsers download instead of previewing the file inline.
const forcedDownloadUrl = computed(() =>
  downloadUrl.value
    ? `${downloadUrl.value}${downloadUrl.value.includes('?') ? '&' : '?'}download=true`
    : undefined,
);
const isHtml = computed(
  () =>
    props.payload.mimetype === 'text/html' ||
    /\.html?$/i.test(props.payload.filename),
);
const open = ref(isHtml.value);
const preview = ref<null | string>(null);
const previewError = ref<null | string>(null);
const loading = ref(false);

const canPreview = computed(() => TEXT_MIME.test(props.payload.mimetype));

async function loadPreview() {
  const url = downloadUrl.value;
  if (!url) return;
  loading.value = true;
  previewError.value = null;
  try {
    const res = await atFetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (isHtml.value && text.length > PREVIEW_LIMIT) {
      previewError.value = 'HTML 文件过大，请下载后查看';
      return;
    }
    preview.value =
      text.length > PREVIEW_LIMIT
        ? `${text.slice(0, PREVIEW_LIMIT)}…（内容已截断）`
        : text;
  } catch {
    previewError.value = '预览加载失败';
  } finally {
    loading.value = false;
  }
}

watch(
  [isHtml, open, preview, previewError, loading, downloadUrl],
  () => {
    if (
      !isHtml.value ||
      !open.value ||
      preview.value ||
      previewError.value ||
      loading.value
    )
      return;
    void loadPreview();
  },
  { immediate: true },
);

function togglePreview() {
  const next = !open.value;
  open.value = next;
  if (next && !preview.value && !previewError.value) void loadPreview();
}
</script>

<template>
  <div
    v-if="props.compact"
    class="flex max-w-full items-center gap-2 rounded-md border border-border/40 bg-background/40 px-2.5 py-1.5"
  >
    <FileText
      class="h-3.5 w-3.5 shrink-0 text-muted-foreground"
      aria-hidden="true"
    />
    <span
      class="min-w-0 flex-1 truncate text-xs text-muted-foreground"
      :title="props.payload.filename"
    >
      全文附件 · {{ props.payload.filename }}
    </span>
    <a
      v-if="forcedDownloadUrl"
      :href="forcedDownloadUrl"
      target="_blank"
      rel="noopener noreferrer"
      class="inline-flex shrink-0 items-center gap-1 text-xs text-emerald-600 hover:underline"
      title="下载全文"
    >
      <Download class="h-3 w-3" aria-hidden="true" />
      下载
    </a>
  </div>
  <div
    v-else
    class="my-2 rounded-lg border border-border/60 bg-muted/30 overflow-hidden max-w-full"
  >
    <div class="flex items-center gap-2 px-3 py-2">
      <FileText
        class="w-4 h-4 text-muted-foreground shrink-0"
        aria-hidden="true"
      />
      <div class="min-w-0 flex-1">
        <p class="text-xs font-medium truncate">{{ props.payload.filename }}</p>
        <p class="text-xs text-muted-foreground">
          {{ friendlyMimeType(props.payload.mimetype) }} · 全文附件
        </p>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <Button
          v-if="canPreview"
          variant="ghost"
          size="sm"
          class="h-7 px-2 text-xs"
          @click="togglePreview"
        >
          <ChevronDown v-if="open" class="w-3.5 h-3.5" aria-hidden="true" />
          <ChevronRight v-else class="w-3.5 h-3.5" aria-hidden="true" />
          {{ open ? '收起' : '预览' }}
        </Button>
        <a
          v-if="forcedDownloadUrl"
          :href="forcedDownloadUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 text-xs text-emerald-600 hover:underline px-2 h-7"
          title="下载全文"
        >
          <Download class="w-3.5 h-3.5" aria-hidden="true" />
          下载
        </a>
      </div>
    </div>
    <div v-if="open" class="px-3 pb-3 border-t border-border/30">
      <div
        v-if="loading"
        class="flex items-center gap-2 text-xs text-muted-foreground py-2"
      >
        <Loader2 class="w-3 h-3 animate-spin" aria-hidden="true" />
        加载预览...
      </div>
      <div
        v-else-if="previewError"
        class="flex items-center gap-2 text-xs text-red-500 py-2"
      >
        <AlertTriangle class="w-3 h-3" aria-hidden="true" />
        {{ previewError }}
      </div>
      <div v-else-if="preview && isHtml" class="mt-2">
        <HtmlPreview
          :html="preview"
          :title="props.payload.filename"
          :base-href="downloadUrl"
        />
      </div>
      <pre
        v-else-if="preview"
        class="mt-2 text-xs whitespace-pre-wrap break-all font-mono text-muted-foreground max-h-96 overflow-y-auto"
        v-text="preview"
      ></pre>
    </div>
  </div>
</template>
