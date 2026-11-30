<script setup lang="ts">
import { computed, ref } from 'vue';

import { Button } from '@/components/ui/button';
import { agentteamsApi } from '@/lib/agentteams-api';
import { File as FileIcon, Maximize2, Minimize2 } from '@lucide/vue';

import TextViewer from './worker-files-panel-text-viewer.vue';

// 原版 worker-files-panel.tsx 里的 FilePreview（文件内私有组件）。
const props = defineProps<{
  kind: 'team' | 'worker';
  objectKey: string;
  ownerName: string;
}>();

const TEXT_EXTS = new Set([
  'bash',
  'csv',
  'htm',
  'html',
  'js',
  'json',
  'jsx',
  'log',
  'markdown',
  'md',
  'mermaid',
  'mm',
  'mmd',
  'py',
  'sh',
  'toml',
  'ts',
  'tsx',
  'txt',
  'xml',
  'yaml',
  'yml',
]);
const IMAGE_EXTS = new Set(['gif', 'jpeg', 'jpg', 'png', 'webp']);

const expanded = ref(false);
const ext = computed(() => props.objectKey.split('.').pop()?.toLowerCase());
const isTextFile = computed(() => TEXT_EXTS.has(ext.value || ''));
const isImage = computed(() => IMAGE_EXTS.has(ext.value || ''));
const url = computed(() =>
  props.kind === 'worker'
    ? agentteamsApi.downloadWorkerFileUrl(props.ownerName, props.objectKey)
    : agentteamsApi.downloadTeamFileUrl(props.ownerName, props.objectKey),
);
</script>

<template>
  <div v-if="isImage" class="p-4">
    <img
      :src="url"
      :alt="props.objectKey"
      :class="`max-w-full rounded border ${expanded ? 'max-h-none' : 'max-h-[400px] object-contain'}`"
    />
    <Button
      variant="ghost"
      size="sm"
      class="mt-2 text-xs"
      @click="expanded = !expanded"
    >
      <Minimize2 v-if="expanded" class="mr-1 h-3 w-3" aria-hidden="true" />
      <Maximize2 v-else class="mr-1 h-3 w-3" aria-hidden="true" />
      {{ expanded ? '缩小' : '放大' }}
    </Button>
  </div>

  <iframe
    v-else-if="ext === 'svg'"
    :src="url"
    sandbox=""
    referrerpolicy="no-referrer"
    class="h-[400px] w-full rounded border"
    :title="props.objectKey"
  ></iframe>

  <div v-else-if="!isTextFile" class="p-4">
    <a
      :href="url"
      download
      class="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary/90"
    >
      <FileIcon class="h-4 w-4" aria-hidden="true" />
      下载文件
    </a>
  </div>

  <TextViewer
    v-else
    :kind="props.kind"
    :owner-name="props.ownerName"
    :object-key="props.objectKey"
    :ext="ext"
  />
</template>
