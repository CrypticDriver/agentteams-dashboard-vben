<script setup lang="ts">
import type {
  RoomFile,
  RoomFilesPanelProps,
  RoomFilesResult,
} from './room-files-panel';

import { computed, ref, useTemplateRef } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { useMatrixStore } from '@/lib/matrix-store';
import { matrixProxyFetch } from '@/lib/matrix-write';
import {
  AlertCircle,
  Download,
  File as FileIcon,
  FileText,
  Folder,
  RefreshCw,
  Upload,
} from '@lucide/vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';

import {
  fetchRoomFiles,
  formatSize,
  getFileIcon,
  isSafe,
} from './room-files-panel';
import FilePreview from './room-files-panel-file-preview.vue';

// 原版导出名 RoomFilesPanel；这里是本文件的默认导出。
const props = defineProps<RoomFilesPanelProps>();

const homeserver = useMatrixStore((s) => s.homeserver);
const accessToken = useMatrixStore((s) => s.accessToken);
const selectedFile = ref<null | RoomFile>(null);
const expanded = ref(false);
const lastSyncTime = ref<Date | null>(null);
const fileInputRef = useTemplateRef<HTMLInputElement>('fileInput');

const { data, isLoading, error, refetch } = useQuery<RoomFilesResult>({
  queryKey: computed(() => ['room-files', props.roomId]),
  queryFn: () => {
    if (!homeserver.value || !accessToken.value)
      return Promise.resolve({ files: [], totalSize: 0 });
    return fetchRoomFiles(homeserver.value, props.roomId);
  },
  enabled: () => !!props.roomId && !!homeserver.value && !!accessToken.value,
  retry: 1,
  placeholderData: (previousData) => previousData,
  throwOnError: false,
});

const queryClient = useQueryClient();
const uploadMutation = useMutation({
  mutationFn: async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    const url = `/api/matrix/rooms/${encodeURIComponent(props.roomId)}/upload`;
    const res = await matrixProxyFetch(url, { method: 'POST', body: form });
    if (!res.ok) throw new Error(`上传失败: ${res.status}`);
    return res.json();
  },
  onSuccess: () => {
    queryClient.invalidateQueries({ queryKey: ['room-files', props.roomId] });
    lastSyncTime.value = new Date();
  },
});

const safeFiles = computed(() =>
  (data.value?.files.filter((f) => isSafe(f.filename)) ?? []).map((file) => ({
    file,
    icon: getFileIcon(file.filename),
  })),
);

async function handleRefresh() {
  await refetch();
  lastSyncTime.value = new Date();
}

async function handleFileUpload(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    await uploadMutation.mutateAsync(file);
  } catch {
    // error handled by mutation state
  }
  if (fileInputRef.value) fileInputRef.value.value = '';
}
</script>

<template>
  <Card v-if="!props.roomId">
    <CardContent class="flex items-center justify-center py-12">
      <div class="text-center text-muted-foreground">
        <Folder class="mx-auto mb-2 h-12 w-12 opacity-50" aria-hidden="true" />
        <p class="text-sm">请输入房间 ID</p>
      </div>
    </CardContent>
  </Card>

  <div v-else class="flex h-full flex-col gap-3">
    <!-- Toolbar -->
    <div class="flex shrink-0 items-center justify-between">
      <div class="flex min-w-0 items-center gap-2">
        <Folder class="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
        <span class="truncate text-xs font-semibold">房间文件</span>
        <Badge variant="secondary" class="shrink-0 text-xs">
          {{ safeFiles.length }} 个文件
        </Badge>
      </div>
      <div class="flex shrink-0 items-center gap-1">
        <span
          v-if="lastSyncTime"
          class="hidden text-xs text-muted-foreground sm:inline"
        >
          同步于 {{ lastSyncTime.toLocaleTimeString('zh-CN') }}
        </span>
        <input
          ref="fileInput"
          type="file"
          class="hidden"
          @change="handleFileUpload"
        />
        <Button
          variant="ghost"
          size="icon"
          class="h-7 w-7"
          :disabled="uploadMutation.isPending.value"
          title="上传文件"
          @click="fileInputRef?.click()"
        >
          <Upload class="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
        <!-- 原版这个刷新按钮没有 aria-label / title，照留 -->
        <Button
          variant="ghost"
          size="icon"
          class="h-7 w-7"
          :disabled="isLoading"
          @click="handleRefresh"
        >
          <RefreshCw
            :class="`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`"
            aria-hidden="true"
          />
        </Button>
      </div>
    </div>

    <div class="flex min-h-0 flex-1 flex-col gap-3">
      <!-- File list -->
      <Card class="flex min-h-0 flex-col" style="flex: 0 0 45%">
        <CardHeader class="shrink-0 px-3 py-2">
          <CardTitle class="flex items-center gap-2 text-sm">
            <Folder class="h-4 w-4" aria-hidden="true" />
            文件列表
          </CardTitle>
        </CardHeader>
        <CardContent class="min-h-0 flex-1 overflow-hidden p-0">
          <ScrollArea class="h-full">
            <div v-if="isLoading" class="space-y-2 p-3">
              <Skeleton v-for="i in 5" :key="i" class="h-8 w-full" />
            </div>
            <div
              v-else-if="error"
              class="flex items-center justify-center gap-2 p-4 text-center text-sm text-red-500"
            >
              <AlertCircle class="h-4 w-4" aria-hidden="true" />
              加载失败
            </div>
            <div
              v-else-if="safeFiles.length === 0"
              class="p-6 text-center text-sm text-muted-foreground"
            >
              <Folder
                class="mx-auto mb-2 h-8 w-8 opacity-50"
                aria-hidden="true"
              />
              <p>该房间暂无文件</p>
              <p class="mt-1 text-xs">点击上传按钮添加文件</p>
            </div>
            <div v-else class="py-1">
              <div
                v-for="{ file, icon } in safeFiles"
                :key="file.eventId"
                :class="`group flex w-full items-center gap-2 px-3 py-2 text-sm transition-colors hover:bg-accent ${
                  selectedFile?.eventId === file.eventId
                    ? 'border-l-2 border-primary bg-accent'
                    : ''
                }`"
              >
                <!-- 原版这个 button 没写 type，照留 -->
                <button
                  class="flex min-w-0 flex-1 items-center gap-3"
                  @click="selectedFile = file"
                >
                  <component
                    :is="icon.icon"
                    :class="icon.class"
                    aria-hidden="true"
                  />
                  <span class="flex-1 truncate text-left font-mono text-xs">
                    {{ file.filename }}
                  </span>
                  <span class="shrink-0 text-xs text-muted-foreground">
                    {{ formatSize(file.size) }}
                  </span>
                </button>
                <a
                  v-if="file.downloadUrl"
                  :href="file.downloadUrl"
                  download
                  class="shrink-0 rounded p-1 text-muted-foreground opacity-0 transition-all group-hover:opacity-100 hover:bg-background hover:text-foreground"
                  title="下载文件"
                  @click.stop
                >
                  <Download class="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>
          </ScrollArea>
        </CardContent>
      </Card>

      <!-- File preview -->
      <Card class="flex min-h-0 flex-1 flex-col">
        <CardHeader class="shrink-0 px-3 py-2">
          <CardTitle class="flex items-center gap-2 text-sm">
            <FileText class="h-4 w-4" aria-hidden="true" />
            {{ selectedFile ? selectedFile.filename : '预览' }}
          </CardTitle>
        </CardHeader>
        <CardContent class="min-h-0 flex-1 overflow-hidden p-0">
          <!-- expanded 留在本组件（原版如此）：切换文件后「放大」状态不复位。 -->
          <FilePreview
            v-if="selectedFile"
            :key="selectedFile.eventId"
            :file="selectedFile"
            :expanded="expanded"
            @expand-change="expanded = $event"
          />
          <div
            v-else
            class="flex h-full items-center justify-center text-sm text-muted-foreground"
          >
            <div class="text-center">
              <FileIcon
                class="mx-auto mb-2 h-12 w-12 opacity-30"
                aria-hidden="true"
              />
              <p>选择文件查看预览</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  </div>
</template>
