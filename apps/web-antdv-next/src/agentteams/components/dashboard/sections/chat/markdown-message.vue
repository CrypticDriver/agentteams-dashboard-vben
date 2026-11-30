<script setup lang="ts">
import { computed, ref } from 'vue';

import { mxcToDownloadUrl } from '@/lib/matrix-media';
import { useMatrixStore } from '@/lib/matrix-store';
import { Download, FileText, Play, Volume2 } from '@lucide/vue';

import { convertFencedTablesInHtml, unwrapFencedTables } from './fenced-table';
import {
  renderFormattedContent,
  resolveMentionsInHtml,
  resolveMentionsToDisplayNames,
} from './format';
import {
  formatFileSize,
  hasBlockFeatures,
  hasMarkdownTable,
  htmlToPlainText,
  linkifyMxcUris,
} from './markdown-message';
import MarkdownMessageHtmlFile from './markdown-message-html-file.vue';
import { MarkdownMessageMarkdown } from './markdown-message-markdown';
import MarkdownMessageTypingEffect from './markdown-message-typing-effect.vue';
import MediaViewer from './media-viewer.vue';
import MermaidRenderer from './mermaid-renderer.vue';
import SaveToHumanFiles from './save-to-human-files.vue';

const props = defineProps<{
  content: string;
  formattedContent?: null | string;
  homeserver?: string;
  /** Streaming placeholder path: lightweight text render + trailing cursor. */
  isStreaming?: boolean;
  mediaInfo?: { h?: number; mimetype?: string; size?: number; w?: number };
  mediaUrl?: string;
  memberMap?: Record<string, string>;
  msgType?: string;
}>();

// Prop takes precedence; fall back to the logged-in homeserver from the
// store so media URLs resolve even when the caller omits the prop.
const matrix = useMatrixStore();
const resolvedHomeserver = computed(
  () => props.homeserver || matrix.value.homeserver,
);
// Resolve mxc:// URL to HTTP URL via Matrix media API
const resolvedMediaUrl = computed(() =>
  mxcToDownloadUrl(props.mediaUrl ?? '', resolvedHomeserver.value),
);
const downloadHref = computed(() =>
  mxcToDownloadUrl(props.mediaUrl ?? '', resolvedHomeserver.value, {
    download: true,
  }),
);

const html = computed(() => {
  if (props.formattedContent) {
    const formatted = renderFormattedContent(
      props.formattedContent,
      props.content,
    ).html;
    const mentionResolved = resolveMentionsInHtml(
      formatted,
      props.memberMap,
      (name) =>
        `<span class="matrix-mention text-primary font-medium">${name}</span>`,
    );
    // Runtimes that wrap GFM tables in <pre><code> blocks render as literal
    // pipes; convert them to real tables before the HTML path renders.
    return convertFencedTablesInHtml(mentionResolved);
  }
  return undefined;
});

const resolvedContent = computed(() =>
  linkifyMxcUris(
    unwrapFencedTables(
      resolveMentionsToDisplayNames(props.content, props.memberMap),
    ),
    resolvedHomeserver.value,
  ),
);

// Full-screen image preview (element-web lightbox)
const viewerOpen = ref(false);

// Render media messages (m.image, m.video, m.audio, m.file)

const isHtmlFile = computed(
  () =>
    props.mediaInfo?.mimetype === 'text/html' ||
    /\.html?$/i.test(props.content),
);

// For HTML formatted_body, render directly (card/thinking already split off
// at the normalization layer, so a text block is plain HTML content).
// Exception: some runtimes (e.g. openclaw) ship a formatted_body whose GFM
// tables were never converted to <table> markup — the pipes are plain text
// inside <p>/<br>. Rendering that as raw HTML shows literal pipes, so detect
// the case (no real table element while the text has a Markdown table) and
// fall through to the Markdown renderer below, where remark-gfm builds the
// table.
const htmlView = computed(() => {
  const value = html.value;
  if (!value) return null;
  const hasRealHtmlTable = /<table[\s>]/i.test(value);
  const mdTableOnly =
    !hasRealHtmlTable && hasMarkdownTable(htmlToPlainText(value));
  // mdTableOnly → the Markdown renderer below owns this message.
  if (mdTableOnly) return null;

  const mermaidChart = value.match(/```mermaid\n([\s\S]*?)\n```/);
  const hasMermaid = !!mermaidChart;

  if (props.isStreaming && !hasBlockFeatures(value) && !hasMermaid) {
    return { enhancedHtml: '', hasMermaid, html: value, typing: true };
  }

  // Ensure HTML tables carry the shared table styling (runtimes may send
  // bare <table> markup without any classes). The lookahead keeps <thead>
  // from being mangled into <th ... ead>.
  const enhancedHtml = value
    .replaceAll(
      /<table(?=[\s>])/g,
      '<table class="text-xs border-collapse border border-border"',
    )
    .replaceAll(
      /<th(?=[\s>])/g,
      '<th class="border border-border px-2 py-1 bg-muted"',
    )
    .replaceAll(/<td(?=[\s>])/g, '<td class="border border-border px-2 py-1"')
    .replaceAll(
      /(<table[\s\S]*?<\/table>)/gi,
      '<div class="my-2 max-w-full overflow-x-auto">$1</div>',
    );

  return { enhancedHtml, hasMermaid, html: value, typing: false };
});

const markdownView = computed(() => {
  const mermaidChart = resolvedContent.value.match(
    /```mermaid\n([\s\S]*?)\n```/,
  );
  const hasMermaid = !!mermaidChart;
  const plainContent = hasMermaid
    ? resolvedContent.value.replaceAll(/```mermaid\n[\s\S]*?\n```/g, '').trim()
    : resolvedContent.value;
  // Streaming lightweight path: no block-level features → plain pre + cursor.
  const typing =
    Boolean(props.isStreaming) &&
    !hasBlockFeatures(plainContent) &&
    !hasMermaid;
  return { hasMermaid, plainContent, typing };
});
</script>

<template>
  <div
    v-if="props.msgType === 'm.image' && resolvedMediaUrl"
    class="matrix-message-content"
  >
    <button
      type="button"
      class="block max-w-full rounded-lg cursor-zoom-in focus:outline-none focus:ring-1 focus:ring-ring"
      title="点击查看大图"
      @click="viewerOpen = true"
    >
      <img
        :src="resolvedMediaUrl"
        :alt="props.content"
        class="max-w-full max-h-64 rounded-lg object-contain"
        loading="lazy"
      />
    </button>
    <div class="flex items-center gap-2 mt-1">
      <p v-if="props.content" class="text-xs text-muted-foreground truncate">
        {{ props.content }}
      </p>
      <a
        :href="downloadHref"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex items-center gap-1 text-xs text-primary underline underline-offset-2 shrink-0"
      >
        <Download class="w-3 h-3" aria-hidden="true" />
        下载
      </a>
    </div>
    <MediaViewer
      v-if="viewerOpen"
      :src="resolvedMediaUrl"
      :filename="props.content || '图片'"
      @close="viewerOpen = false"
    />
  </div>

  <div
    v-else-if="props.msgType === 'm.video' && resolvedMediaUrl"
    class="matrix-message-content"
  >
    <video
      :src="resolvedMediaUrl"
      controls
      preload="metadata"
      class="max-w-full max-h-72 rounded-lg"
    ></video>
    <div class="flex items-center gap-2 mt-1">
      <Play class="w-3 h-3 text-muted-foreground shrink-0" aria-hidden="true" />
      <p v-if="props.content" class="text-xs text-muted-foreground truncate">
        {{ props.content }}
      </p>
      <span class="text-xs text-muted-foreground shrink-0">{{
        formatFileSize(props.mediaInfo?.size)
      }}</span>
    </div>
  </div>

  <div
    v-else-if="props.msgType === 'm.audio' && resolvedMediaUrl"
    class="matrix-message-content"
  >
    <audio
      :src="resolvedMediaUrl"
      controls
      preload="metadata"
      class="max-w-full h-8"
    ></audio>
    <div class="flex items-center gap-2 mt-1">
      <Volume2
        class="w-3 h-3 text-muted-foreground shrink-0"
        aria-hidden="true"
      />
      <p v-if="props.content" class="text-xs text-muted-foreground truncate">
        {{ props.content }}
      </p>
    </div>
  </div>

  <div v-else-if="props.msgType === 'm.file' && resolvedMediaUrl && isHtmlFile">
    <MarkdownMessageHtmlFile
      :url="resolvedMediaUrl"
      :filename="props.content"
      :download-url="downloadHref"
      :size="props.mediaInfo?.size"
    />
    <SaveToHumanFiles
      :filename="props.content"
      :media-url="props.mediaUrl ?? ''"
      :homeserver="resolvedHomeserver"
    />
  </div>

  <div
    v-else-if="props.msgType === 'm.file' && resolvedMediaUrl"
    class="matrix-message-content"
  >
    <a
      :href="downloadHref"
      target="_blank"
      rel="noopener noreferrer"
      class="flex items-center gap-2 text-sm text-primary underline underline-offset-2"
      title="下载文件"
    >
      <FileText class="w-4 h-4 shrink-0" aria-hidden="true" />
      <span class="truncate">{{ props.content }}</span>
      <span
        v-if="props.mediaInfo?.size"
        class="text-xs text-muted-foreground shrink-0"
        v-text="formatFileSize(props.mediaInfo.size)"
      ></span>
      <template v-else-if="typeof props.mediaInfo?.size === 'number'">{{
        props.mediaInfo.size
      }}</template>
    </a>
    <SaveToHumanFiles
      :filename="props.content"
      :media-url="props.mediaUrl ?? ''"
      :homeserver="resolvedHomeserver"
    />
  </div>

  <div
    v-else-if="htmlView && htmlView.typing"
    class="matrix-message-content text-sm whitespace-pre-wrap break-words"
  >
    <MarkdownMessageTypingEffect :text="props.content" :speed="10" />
  </div>

  <div v-else-if="htmlView" class="matrix-message-content text-sm space-y-1">
    <MermaidRenderer v-if="htmlView.hasMermaid" :content="htmlView.html" />
    <div
      class="[&>p]:mb-1 [&>br]:block [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2 [&_img]:max-w-full [&_img]:max-h-64 [&_img]:rounded-lg [&_pre]:bg-muted/50 [&_pre]:rounded-lg [&_pre]:p-3 [&_code]:bg-muted/50 [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_h1]:text-base [&_h1]:font-semibold [&_h1]:mt-2 [&_h1]:mb-1 [&_h2]:text-sm [&_h2]:font-semibold [&_h2]:mt-2 [&_h2]:mb-1 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mt-1.5 [&_h3]:mb-0.5 [&_h4]:text-sm [&_h4]:font-medium [&_h4]:mt-1 [&_h4]:mb-0.5 [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-muted-foreground"
      v-html="htmlView.enhancedHtml"
    ></div>
  </div>

  <div v-else-if="markdownView.typing" class="matrix-message-content text-sm">
    <pre
      class="whitespace-pre-wrap break-words m-0 font-inherit text-inherit"
    ><MarkdownMessageTypingEffect :text="markdownView.plainContent" :speed="10" /></pre>
  </div>

  <div v-else class="matrix-message-content text-sm space-y-1">
    <MermaidRenderer
      v-if="markdownView.hasMermaid"
      :content="resolvedContent"
    />
    <MarkdownMessageMarkdown :content="markdownView.plainContent" />
  </div>
</template>
