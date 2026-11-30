<script setup lang="ts">
import { ref, watch } from 'vue';

import HtmlPreview from '@/components/dashboard/html-preview.vue';
import { atFetch } from '@/core/request';
import { Download } from '@lucide/vue';

import { formatFileSize, HTML_INLINE_LIMIT } from './markdown-message';

/** Renders an HTML file attachment inline in the conversation (sandboxed). */
const props = defineProps<{
  downloadUrl?: string;
  filename: string;
  size?: number;
  url: string;
}>();

const html = ref<null | string>(null);
const error = ref<null | string>(null);

watch(
  () => props.url,
  (url, _previous, onCleanup) => {
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });
    atFetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        if (cancelled) return;
        if (text.length > HTML_INLINE_LIMIT) {
          error.value = 'HTML 文件过大，请下载后查看';
          return;
        }
        html.value = text;
      })
      .catch((error_: unknown) => {
        if (!cancelled)
          error.value =
            error_ instanceof Error ? error_.message : '预览加载失败';
      });
  },
  { immediate: true },
);
</script>

<template>
  <div class="matrix-message-content space-y-2">
    <HtmlPreview
      v-if="html"
      :html="html"
      :title="props.filename"
      :base-href="props.url"
    />
    <div
      v-else
      class="flex h-24 items-center justify-center rounded-md border bg-muted/20 text-xs text-muted-foreground"
    >
      {{ error ? `预览失败：${error}` : '加载 HTML 预览…' }}
    </div>
    <a
      v-if="props.downloadUrl"
      :href="props.downloadUrl"
      target="_blank"
      rel="noopener noreferrer"
      class="inline-flex items-center gap-1.5 text-xs text-primary underline underline-offset-2"
      title="下载文件"
    >
      <Download class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      下载 {{ props.filename }}
      <span v-if="props.size" class="text-muted-foreground">{{
        formatFileSize(props.size)
      }}</span>
      <template v-else-if="typeof props.size === 'number'">{{
        props.size
      }}</template>
    </a>
  </div>
</template>
