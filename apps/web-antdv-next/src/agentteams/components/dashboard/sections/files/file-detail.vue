<script setup lang="ts">
import type { HumanFileEntry } from '@/lib/human-files-api';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  fileTypeLabel,
  fmtBytes,
  fmtTs,
  isEditableText,
  maskEtag,
} from '@/lib/files-model';
import { cn } from '@/lib/utils';
import { Download, Eye, FolderOpen, Pencil, Trash2, X } from '@lucide/vue';

import PreviewDialog from './file-detail-preview-dialog.vue';
import { isImageName } from './file-views';

/** 文件/目录详情卡（外框圆角 10px、不透明、独立滚动）。 */
const props = defineProps<{
  canAdmin: boolean;
  childCount?: number;
  dirPath: string;
  entry: HumanFileEntry | null;
  humanName: string;
  path: string;
}>();

const emit = defineEmits<{
  close: [];
  delete: [entry: HumanFileEntry];
  download: [entry: HumanFileEntry];
  edit: [entry: HumanFileEntry];
  move: [entry: HumanFileEntry];
  openDir: [entry: HumanFileEntry];
  rename: [entry: HumanFileEntry];
}>();

const previewOpen = ref(false);

const isDir = computed(() => props.entry?.type === 'directory');
const editable = computed(
  () =>
    props.entry !== null &&
    !isDir.value &&
    isEditableText(props.entry.name, props.entry.size),
);
const previewable = computed(
  () =>
    props.entry !== null &&
    !isDir.value &&
    (isImageName(props.entry.name) ||
      isEditableText(props.entry.name, props.entry.size)),
);
</script>

<template>
  <div
    v-if="props.entry"
    :class="
      cn(
        'flex h-full min-h-0 flex-col gap-3 overflow-hidden rounded-xl border bg-card p-3',
      )
    "
    data-testid="file-detail-card"
  >
    <div class="flex items-start gap-2">
      <div class="min-w-0 flex-1">
        <p class="truncate text-sm font-medium" :title="props.entry.name">
          {{ props.entry.name }}
        </p>
        <p
          class="truncate text-xs text-muted-foreground"
          :title="props.path || props.dirPath"
        >
          {{ props.path || props.dirPath || '根目录' }}
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon"
        class="size-11 shrink-0 sm:size-8"
        aria-label="关闭详情"
        @click="emit('close')"
      >
        <X class="size-4" aria-hidden="true" />
      </Button>
    </div>

    <div class="min-h-0 flex-1 space-y-2 overflow-y-auto text-xs">
      <dl class="grid grid-cols-[72px_minmax(0,1fr)] gap-y-1.5">
        <dt class="text-muted-foreground">类型</dt>
        <dd>{{ fileTypeLabel(props.entry) }}</dd>
        <dt class="text-muted-foreground">大小</dt>
        <dd>
          {{
            isDir
              ? `${props.childCount ?? 0} 项（已加载）`
              : fmtBytes(props.entry.size)
          }}
        </dd>
        <dt class="text-muted-foreground">修改</dt>
        <dd>{{ fmtTs(props.entry.updatedAt) || '—' }}</dd>
        <dt class="text-muted-foreground">路径</dt>
        <dd class="break-all font-mono">{{ props.path || '/' }}</dd>
        <template v-if="!isDir">
          <dt class="text-muted-foreground">ETag</dt>
          <dd class="font-mono">{{ maskEtag(props.entry.etag) }}</dd>
        </template>
      </dl>
      <!-- prettier-ignore -->
      <p v-if="!props.canAdmin" class="text-xs text-muted-foreground"><Badge variant="outline" class="mr-1 text-xs">只读提示</Badge>无权限的写操作会由服务端拒绝。</p>
    </div>

    <div class="grid grid-cols-2 gap-2">
      <Button
        v-if="isDir"
        class="col-span-2 h-11"
        variant="outline"
        @click="emit('openDir', props.entry)"
      >
        <FolderOpen class="size-4" aria-hidden="true" /> 打开文件夹
      </Button>
      <template v-else>
        <Button
          class="h-11"
          variant="outline"
          @click="emit('download', props.entry)"
        >
          <Download class="size-4" aria-hidden="true" /> 下载
        </Button>
        <Button
          class="h-11"
          variant="outline"
          :disabled="!previewable"
          @click="previewOpen = true"
        >
          <Eye class="size-4" aria-hidden="true" /> 预览
        </Button>
      </template>
      <Button
        class="h-11"
        variant="outline"
        @click="emit('rename', props.entry)"
      >
        <Pencil class="size-4" aria-hidden="true" /> 重命名
      </Button>
      <Button class="h-11" variant="outline" @click="emit('move', props.entry)">
        <FolderOpen class="size-4" aria-hidden="true" /> 移动
      </Button>
      <Button
        v-if="!isDir && editable"
        class="col-span-2 h-11"
        variant="outline"
        @click="emit('edit', props.entry)"
      >
        <Pencil class="size-4" aria-hidden="true" /> 在线编辑
      </Button>
      <Button
        class="col-span-2 h-11 text-destructive"
        variant="outline"
        :disabled="isDir"
        @click="emit('delete', props.entry)"
      >
        <Trash2 class="size-4" aria-hidden="true" />
        {{ isDir ? '暂不支持删除文件夹' : '删除' }}
      </Button>
    </div>

    <PreviewDialog
      v-model:open="previewOpen"
      :human-name="props.humanName"
      :entry="props.entry"
      :path="props.path"
    />
  </div>
</template>
