<script setup lang="ts">
// ── 产物预览（9/17 验收第六轮：任务看板产物点按=预览，行为对齐产物 tab）────
// 此前 ArtifactLink 点按=直接下载；装验反馈「加上预览」→ 点按开预览对话框
// （md 走 MarkdownMessage、图片 <img>、文本 <pre>，上限统一走 preview-limit
// 配置，F6.1），下载保留为独立图标按钮 + 对话框底部按钮。独立实现避免跨
// section 耦合（与 artifacts-section 的 ArtifactDownloadButton 同款语义约定）。
//
// 9/17 装验第 7 轮：下载图标并入产物芯片（一体两键）——独立小按钮挨在芯片旁
// 分不清下载的是哪个产物；现在下载键与产物名同框。
import { computed, ref } from 'vue';

import HtmlPreview from '@/components/dashboard/html-preview.vue';
import MarkdownMessage from '@/components/dashboard/sections/chat/markdown-message.vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { atFetch } from '@/core/request';
import { toast } from '@/core/toast';
import { previewMaxBytes, previewMaxBytesLabel } from '@/lib/preview-limit';
import {
  CircleAlert,
  Code2,
  Download,
  Eye,
  FolderKanban,
  Loader2,
} from '@lucide/vue';

import ArtifactCommentPanel from './artifact-comment-panel.vue';
import SourceView from './artifact-link-source-view.vue';

interface ArtifactPreviewState {
  error?: string;
  isHtml?: boolean;
  isImage?: boolean;
  status: 'binary' | 'error' | 'loading' | 'ready';
  text?: string;
}

const props = defineProps<{
  /** 责任 Agent（F6.3 批量派单默认指派对象）。 */
  assignee?: string;
  href: string;
  label: string;
  /** 来源房间（F6.2 评论载体）；缺省只读预览。 */
  roomId?: string;
}>();

const ARTIFACT_PREVIEW_MAX_BYTES = previewMaxBytes();
const ARTIFACT_IMAGE_EXTS = new Set([
  'avif',
  'bmp',
  'gif',
  'ico',
  'jpeg',
  'jpg',
  'png',
  'svg',
  'webp',
]);

function artifactExt(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? (m[1] ?? '') : '';
}

/** 代理透传 controller JSON 错误体——surface 真实原因。 */
async function errorDetail(res: Response): Promise<string> {
  let detail = `HTTP ${res.status}`;
  try {
    const body = (await res.json()) as { error?: string; message?: string };
    if (typeof body?.message === 'string' && body.message) {
      detail = body.message;
    } else if (typeof body?.error === 'string' && body.error) {
      detail = body.error;
    }
  } catch {
    // non-JSON error body; keep the status
  }
  return detail;
}

const downloading = ref(false);
const preview = ref<ArtifactPreviewState | null>(null);
const anchorLine = ref<null | number>(null);
const anchorCoordinate = ref<null | { x: number; y: number }>(null);
const showSource = ref(false);

const isMarkdown = computed(() =>
  ['markdown', 'md'].includes(artifactExt(props.label)),
);

async function loadPreview() {
  try {
    const res = await atFetch(props.href, { cache: 'no-store' });
    if (!res.ok) {
      preview.value = { status: 'error', error: await errorDetail(res) };
      return;
    }
    const ctype = res.headers.get('content-type') ?? '';
    if (
      ctype.startsWith('image/') ||
      ARTIFACT_IMAGE_EXTS.has(artifactExt(props.label))
    ) {
      preview.value = { status: 'ready', isImage: true };
      return;
    }
    const blob = await res.blob();
    if (blob.size > ARTIFACT_PREVIEW_MAX_BYTES) {
      preview.value = { status: 'binary' };
      return;
    }
    const text = await blob.text();
    if (text.includes('\u0000')) {
      preview.value = { status: 'binary' };
      return;
    }
    const isHtml =
      ctype.includes('text/html') ||
      ['htm', 'html'].includes(artifactExt(props.label));
    preview.value = { status: 'ready', text, isHtml };
  } catch (error) {
    preview.value = {
      status: 'error',
      error: error instanceof Error ? error.message : '预览失败',
    };
  }
}

function openPreview() {
  preview.value = { status: 'loading' };
  showSource.value = false;
  anchorLine.value = null;
  anchorCoordinate.value = null;
  void loadPreview();
}

function handleImageAnchor(event: MouseEvent) {
  const rect = (
    event.currentTarget as HTMLImageElement
  ).getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
  // 再点同一处（±1%）视为取消，避免只能靠关窗口清锚点。
  const prev = anchorCoordinate.value;
  anchorCoordinate.value =
    prev && Math.abs(prev.x - x) < 0.01 && Math.abs(prev.y - y) < 0.01
      ? null
      : { x, y };
  anchorLine.value = null;
}

function closePreview() {
  preview.value = null;
  anchorLine.value = null;
  anchorCoordinate.value = null;
}

async function handleDownload() {
  downloading.value = true;
  try {
    const res = await atFetch(props.href, { cache: 'no-store' });
    if (!res.ok) {
      // The proxy passes through the controller's JSON error body — surface
      // the real reason instead of letting the browser render it as content.
      toast.error('产物下载失败', { description: await errorDetail(res) });
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = props.label;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (error) {
    toast.error('产物下载失败', {
      description: error instanceof Error ? error.message : String(error),
    });
  } finally {
    downloading.value = false;
  }
}
</script>

<template>
  <span
    class="inline-flex items-center overflow-hidden rounded border border-amber-500/30 bg-amber-500/5 text-amber-700 dark:text-amber-400 transition-colors"
  >
    <button
      type="button"
      class="inline-flex items-center gap-1 px-1.5 py-0.5 text-xs hover:bg-amber-500/15"
      :title="`预览：${href}`"
      @click="openPreview"
    >
      <FolderKanban class="h-3 w-3" aria-hidden="true" />
      {{ label }}
    </button>
    <button
      type="button"
      :disabled="downloading"
      class="inline-flex h-[22px] w-5 items-center justify-center border-l border-amber-500/30 hover:bg-amber-500/15 disabled:opacity-50"
      :title="`下载：${label}`"
      @click="void handleDownload()"
    >
      <Loader2
        v-if="downloading"
        class="h-3 w-3 animate-spin"
        aria-hidden="true"
      />
      <Download v-else class="h-3 w-3" aria-hidden="true" />
    </button>
  </span>
  <Dialog
    :open="!!preview"
    @update:open="(open: boolean) => !open && closePreview()"
  >
    <!-- 9/17 装验第 7 轮：对话框 90vh 封顶 + 自身可滚——内容再高也不
         超出窗口（此前超高内容把对话框顶破视口）。 -->
    <DialogContent
      class="sm:max-w-5xl max-w-[95vw] max-h-[90vh] overflow-y-auto"
    >
      <DialogHeader>
        <DialogTitle class="truncate">{{ label }} — 预览</DialogTitle>
        <DialogDescription class="truncate font-mono">
          {{ href }}
        </DialogDescription>
      </DialogHeader>
      <!-- 双轴滚动：宽内容（代码/表格/长 URL）横向滚而不撑破对话框 -->
      <div
        v-if="preview"
        class="max-h-[70vh] min-w-0 overflow-auto rounded-md border bg-muted/20 p-3"
      >
        <div
          v-if="preview.status === 'loading'"
          class="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground"
        >
          <Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
          加载中…
        </div>
        <p
          v-if="preview.status === 'error'"
          class="flex items-center gap-2 text-xs text-red-600 dark:text-red-400"
        >
          <CircleAlert class="h-4 w-4 shrink-0" aria-hidden="true" />
          预览失败：{{ preview.error }}
        </p>
        <p
          v-if="preview.status === 'binary'"
          class="flex items-center gap-2 text-xs text-muted-foreground"
        >
          <CircleAlert class="h-4 w-4 shrink-0" aria-hidden="true" />
          {{
            `二进制或超过 ${previewMaxBytesLabel()} 的文件不支持内联预览，请用「下载」。`
          }}
        </p>
        <template v-if="preview.status === 'ready'">
          <div v-if="preview.isImage" class="space-y-1">
            <div class="relative inline-block max-w-full">
              <img
                :src="href"
                :alt="label"
                class="max-w-full max-h-[60vh] rounded-md object-contain cursor-crosshair"
                title="点击图片任意位置锚定坐标评论（再点同一处取消）"
                @click="handleImageAnchor"
              />
              <span
                v-if="anchorCoordinate"
                class="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-sky-500 shadow"
                :style="{
                  left: `${anchorCoordinate.x * 100}%`,
                  top: `${anchorCoordinate.y * 100}%`,
                }"
                aria-hidden="true"
              ></span>
            </div>
            <p v-if="roomId" class="text-xs text-muted-foreground">
              {{
                anchorCoordinate
                  ? `已锚定 (${Math.round(anchorCoordinate.x * 100)}%, ${Math.round(anchorCoordinate.y * 100)}%)，再点同一处取消`
                  : '点击图片任意位置锚定坐标评论'
              }}
            </p>
          </div>
          <div v-else-if="preview.isHtml" class="space-y-2">
            <div class="flex justify-end gap-1">
              <Button
                variant="ghost"
                size="sm"
                class="h-7 text-xs"
                :disabled="downloading"
                @click="void handleDownload()"
              >
                <Loader2
                  v-if="downloading"
                  class="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
                <Download v-else class="h-3.5 w-3.5" aria-hidden="true" />
                下载
              </Button>
              <Button
                variant="ghost"
                size="sm"
                class="h-7 text-xs"
                @click="showSource = !showSource"
              >
                <Eye v-if="showSource" class="h-3.5 w-3.5" aria-hidden="true" />
                <Code2 v-else class="h-3.5 w-3.5" aria-hidden="true" />
                {{ showSource ? '预览' : '源码' }}
              </Button>
            </div>
            <SourceView
              v-if="showSource"
              :text="preview.text ?? ''"
              :anchor-line="anchorLine"
              @anchor="(line: null | number) => (anchorLine = line)"
            />
            <HtmlPreview
              v-else
              :html="preview.text ?? ''"
              :title="`${label} 预览`"
              :base-href="href"
            />
          </div>
          <MarkdownMessage
            v-else-if="isMarkdown"
            :content="preview.text ?? ''"
            :formatted-content="undefined"
          />
          <SourceView
            v-else
            :text="preview.text ?? ''"
            :anchor-line="anchorLine"
            @anchor="(line: null | number) => (anchorLine = line)"
          />
        </template>
      </div>
      <!-- F6.2/F6.3 位置级评论 + 批量派发（绑定房间的任务可用） -->
      <ArtifactCommentPanel
        v-if="roomId && preview?.status === 'ready'"
        :room-id="roomId"
        :artifact="label"
        :anchor-line="anchorLine"
        :anchor-coordinate="anchorCoordinate"
        :default-assignee="assignee"
      />
      <DialogFooter>
        <Button
          variant="outline"
          size="sm"
          :disabled="downloading"
          @click="void handleDownload()"
        >
          <Loader2
            v-if="downloading"
            class="h-3.5 w-3.5 animate-spin"
            aria-hidden="true"
          />
          <Download v-else class="h-3.5 w-3.5" aria-hidden="true" />
          下载
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
