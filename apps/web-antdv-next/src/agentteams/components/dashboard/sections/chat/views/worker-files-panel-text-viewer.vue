<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import HtmlPreview from '@/components/dashboard/html-preview.vue';
import { atFetch } from '@/core/request';
import { agentteamsApi } from '@/lib/agentteams-api';
import { AlertCircle } from '@lucide/vue';

import MarkdownMessage from '../markdown-message.vue';
import MermaidRenderer from '../mermaid-renderer.vue';

// 原版 worker-files-panel.tsx 里的 TextViewer（文件内私有组件）。
const props = defineProps<{
  ext?: string;
  kind: 'team' | 'worker';
  objectKey: string;
  ownerName: string;
}>();

const content = ref<null | string>(null);
const error = ref<null | string>(null);

const fileUrl = computed(() =>
  props.kind === 'worker'
    ? agentteamsApi.downloadWorkerFileUrl(props.ownerName, props.objectKey)
    : agentteamsApi.downloadTeamFileUrl(props.ownerName, props.objectKey),
);

// 原版 useEffect([kind, ownerName, objectKey])。原版是裸 fetch，这里按工程
// 规则走 atFetch（同签名）。
watch(
  [() => props.kind, () => props.ownerName, () => props.objectKey],
  (_value, _previous, onCleanup) => {
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });
    atFetch(fileUrl.value)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        if (!cancelled) {
          content.value = text;
          error.value = null;
        }
      })
      .catch((error_: unknown) => {
        if (!cancelled) {
          error.value =
            error_ instanceof Error ? error_.message : String(error_);
          content.value = null;
        }
      });
  },
  { immediate: true },
);

const jsonContent = computed(() => {
  const raw = content.value ?? '';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
});
</script>

<template>
  <div v-if="error" class="flex items-center gap-2 p-4 text-sm text-red-500">
    <AlertCircle class="h-4 w-4" aria-hidden="true" />
    加载失败: {{ error }}
  </div>

  <!-- 原版判断是 `!content`：空文件也会一直停在「加载中...」，照留。 -->
  <div v-else-if="!content" class="p-4 text-sm text-muted-foreground">
    加载中...
  </div>

  <div v-else-if="props.ext === 'html' || props.ext === 'htm'" class="p-2">
    <HtmlPreview
      :html="content"
      :title="props.objectKey"
      :base-href="fileUrl"
      class="h-[560px] min-h-[320px] w-full rounded-md border bg-white"
    />
  </div>

  <div
    v-else-if="props.ext === 'md' || props.ext === 'markdown'"
    class="max-h-[500px] overflow-auto p-4"
  >
    <MarkdownMessage :content="content" :formatted-content="undefined" />
  </div>

  <div
    v-else-if="
      props.ext === 'mermaid' || props.ext === 'mmd' || props.ext === 'mm'
    "
    class="max-h-[500px] overflow-auto p-4"
  >
    <MermaidRenderer :content="content" />
  </div>

  <pre
    v-else-if="props.ext === 'json'"
    class="max-h-[500px] overflow-auto rounded bg-muted p-4 font-mono text-xs"
    v-text="jsonContent"
  ></pre>

  <pre
    v-else
    class="max-h-[500px] overflow-auto rounded bg-muted p-4 font-mono text-xs whitespace-pre-wrap"
    v-text="content"
  ></pre>
</template>
