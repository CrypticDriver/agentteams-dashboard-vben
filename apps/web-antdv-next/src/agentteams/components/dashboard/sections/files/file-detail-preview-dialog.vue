<script setup lang="ts">
import type { HumanFileEntry } from '@/lib/human-files-api';

import { ref, watch } from 'vue';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { TEXT_EDIT_MAX_BYTES } from '@/lib/files-model';
import { humanFilesApi } from '@/lib/human-files-api';
import { Loader2 } from '@lucide/vue';

import { isImageName } from './file-views';

type PreviewState =
  | { kind: 'error'; message: string }
  | { kind: 'idle' }
  | { kind: 'image'; url: string }
  | { kind: 'loading' }
  | { kind: 'text'; text: string }
  | { kind: 'unsupported' };

const props = defineProps<{
  entry: HumanFileEntry | null;
  humanName: string;
  open: boolean;
  path: string;
}>();

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();

const TEXT_PREVIEW_EXT = new Set([
  'conf',
  'css',
  'csv',
  'go',
  'html',
  'ini',
  'js',
  'json',
  'jsx',
  'log',
  'markdown',
  'md',
  'py',
  'sh',
  'sql',
  'toml',
  'ts',
  'tsv',
  'tsx',
  'txt',
  'xml',
  'yaml',
  'yml',
]);

const state = ref<PreviewState>({ kind: 'idle' });

watch(
  [
    () => props.open,
    () => props.entry,
    () => props.humanName,
    () => props.path,
  ] as const,
  ([open, entry, humanName, path], _prev, onCleanup) => {
    if (!open || !entry) {
      state.value = { kind: 'idle' };
      return;
    }
    let cancelled = false;
    let objectUrl: null | string = null;
    const run = async () => {
      if (isImageName(entry.name)) {
        state.value = { kind: 'loading' };
        try {
          const blob = await humanFilesApi.download(humanName, path, {
            size: entry.size,
          });
          if (cancelled) return;
          objectUrl = URL.createObjectURL(blob);
          state.value = { kind: 'image', url: objectUrl };
        } catch (error) {
          if (!cancelled) {
            state.value = {
              kind: 'error',
              message: error instanceof Error ? error.message : '预览失败',
            };
          }
        }
        return;
      }
      const ext = entry.name.split('.').pop()?.toLowerCase() ?? '';
      if (
        TEXT_PREVIEW_EXT.has(ext) &&
        (entry.size ?? 0) <= TEXT_EDIT_MAX_BYTES
      ) {
        state.value = { kind: 'loading' };
        try {
          const r = await humanFilesApi.readText(humanName, path);
          if (!cancelled) state.value = { kind: 'text', text: r.text };
        } catch (error) {
          if (!cancelled) {
            state.value = {
              kind: 'error',
              message: error instanceof Error ? error.message : '预览失败',
            };
          }
        }
        return;
      }
      state.value = { kind: 'unsupported' };
    };
    void run();
    onCleanup(() => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    });
  },
  { immediate: true },
);
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent class="flex max-h-[85vh] flex-col sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle class="truncate">
          {{ props.entry?.name ?? '' }}
        </DialogTitle>
        <DialogDescription>{{ props.path }}</DialogDescription>
      </DialogHeader>
      <div
        class="min-h-0 flex-1 overflow-auto rounded-lg border bg-muted/20 p-2"
      >
        <p
          v-if="state.kind === 'loading'"
          class="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground"
        >
          <Loader2 class="size-4 animate-spin" aria-hidden="true" /> 加载中…
        </p>
        <img
          v-if="state.kind === 'image'"
          :src="state.url"
          :alt="props.entry?.name ?? ''"
          class="mx-auto max-h-[60vh] object-contain"
        />
        <!-- prettier-ignore -->
        <pre v-if="state.kind === 'text'" class="whitespace-pre-wrap break-words font-mono text-xs leading-5">{{ state.text }}</pre>
        <p
          v-if="state.kind === 'unsupported'"
          class="py-8 text-center text-xs text-muted-foreground"
          role="status"
        >
          该类型不支持内联预览，请下载查看。
        </p>
        <p
          v-if="state.kind === 'error'"
          role="alert"
          class="py-8 text-center text-xs text-destructive"
        >
          {{ state.message }}
        </p>
      </div>
    </DialogContent>
  </Dialog>
</template>
