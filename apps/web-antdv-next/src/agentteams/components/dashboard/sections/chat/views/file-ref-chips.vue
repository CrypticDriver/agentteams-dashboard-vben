<script setup lang="ts">
import type { FileRef } from '@/lib/file-refs';

import { FileIcon } from '@lucide/vue';

/** Chips showing the workspace files referenced by a chat message (#87). */
const props = defineProps<{ class?: string; refs: FileRef[] }>();

function formatSize(size?: number): null | string {
  if (size === undefined) return null;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function describe(fileRef: FileRef): string {
  return [
    fileRef.workspace
      ? `${fileRef.workspace.kind === 'team' ? '团队' : 'Worker'} · ${fileRef.workspace.ownerName}`
      : '工作空间引用',
    formatSize(fileRef.size),
  ]
    .filter(Boolean)
    .join(' · ');
}
</script>

<template>
  <div
    v-if="props.refs.length > 0"
    :class="`flex flex-col gap-2 ${props.class ?? ''}`"
  >
    <div
      v-for="fileRef in props.refs"
      :key="fileRef.key"
      class="flex w-fit max-w-full items-start gap-2 rounded-lg border border-border/60 bg-card/70 px-3 py-2 text-sm"
      :title="fileRef.key"
    >
      <FileIcon
        class="mt-0.5 size-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <div class="min-w-0">
        <p class="break-all font-medium">{{ fileRef.name }}</p>
        <p class="mt-0.5 text-xs text-muted-foreground">
          {{ describe(fileRef) }}
        </p>
        <details class="mt-1 text-xs text-muted-foreground">
          <summary class="cursor-pointer">查看路径</summary>
          <p class="mt-1 break-all font-mono">{{ fileRef.key }}</p>
        </details>
      </div>
    </div>
  </div>
</template>
