<script setup lang="ts">
import type { FilesBrowserPanelProps } from './worker-files-panel';

import { computed, ref, useTemplateRef } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useTeamFiles,
  useUploadTeamFile,
  useUploadWorkerFile,
  useWorkerFiles,
} from '@/hooks/use-agentteams-storage';
import { agentteamsApi } from '@/lib/agentteams-api';
import {
  AlertCircle,
  ArrowLeft,
  Download,
  File as FileIcon,
  FileText,
  Folder,
  FolderOpen,
  RefreshCw,
  Upload,
} from '@lucide/vue';

import {
  computeNextPrefix,
  dirName,
  formatSize,
  getFileIcon,
  isSafe,
} from './worker-files-panel';
import FilePreview from './worker-files-panel-file-preview.vue';

// 原版导出名 FilesBrowserPanel；这里是本文件的默认导出。
const props = defineProps<FilesBrowserPanelProps>();

const selectedKey = ref<null | string>(null);
const lastSyncTime = ref<Date | null>(null);
const currentPrefix = ref('');
const fileInputRef = useTemplateRef<HTMLInputElement>('fileInput');

// 两个查询都无条件建立；没选中的那种用空 owner 名禁用，所以只会发一个请求。
const workerQuery = useWorkerFiles(
  () => (props.kind === 'worker' ? props.ownerName : ''),
  () => currentPrefix.value || undefined,
);
const teamQuery = useTeamFiles(
  () => (props.kind === 'team' ? props.ownerName : ''),
  () => currentPrefix.value || undefined,
);
const activeQuery = computed(() =>
  props.kind === 'worker' ? workerQuery : teamQuery,
);
const objects = computed(() => activeQuery.value.data.value);
const isLoading = computed(() => activeQuery.value.isLoading.value);
const error = computed(() => activeQuery.value.error.value);
const workerUpload = useUploadWorkerFile();
const teamUpload = useUploadTeamFile();
const uploadPending = computed(() =>
  props.kind === 'worker'
    ? workerUpload.isPending.value
    : teamUpload.isPending.value,
);

const safeObjects = computed(
  () => objects.value?.filter((obj) => isSafe(obj.key)) ?? [],
);
const dirs = computed(() => safeObjects.value.filter((o) => o.isPrefix));
const files = computed(() =>
  safeObjects.value
    .filter((o) => !o.isPrefix)
    .map((obj) => ({
      icon: getFileIcon(obj.key),
      key: obj.key,
      name: obj.key.split('/').pop() || obj.key,
      size: obj.size,
    })),
);

const rootPathLabel = computed(
  () =>
    `/ ${props.kind === 'team' ? `teams/${props.ownerName}/` : `${props.ownerName}/`}`,
);

async function handleRefresh() {
  await activeQuery.value.refetch();
  lastSyncTime.value = new Date();
}

function navigateInto(prefixKey: string) {
  currentPrefix.value = computeNextPrefix(currentPrefix.value, prefixKey);
  selectedKey.value = null;
}

function navigateUp() {
  const trimmed = currentPrefix.value.endsWith('/')
    ? currentPrefix.value.slice(0, -1)
    : currentPrefix.value;
  const parts = trimmed.split('/');
  parts.pop();
  currentPrefix.value = parts.length > 0 ? `${parts.join('/')}/` : '';
  selectedKey.value = null;
}

async function handleFileUpload(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    await (props.kind === 'worker'
      ? workerUpload.mutateAsync({
          workerName: props.ownerName,
          file,
          prefix: currentPrefix.value || undefined,
        })
      : teamUpload.mutateAsync({
          teamName: props.ownerName,
          file,
          prefix: currentPrefix.value || undefined,
        }));
    lastSyncTime.value = new Date();
  } catch {
    // error handled by mutation state
  }
  if (fileInputRef.value) fileInputRef.value.value = '';
}

function downloadUrl(key: string): string {
  return props.kind === 'worker'
    ? agentteamsApi.downloadWorkerFileUrl(props.ownerName, key)
    : agentteamsApi.downloadTeamFileUrl(props.ownerName, key);
}
</script>

<template>
  <Card v-if="!props.ownerName">
    <CardContent class="flex items-center justify-center py-12">
      <div class="text-center text-muted-foreground">
        <Folder class="mx-auto mb-2 h-12 w-12 opacity-50" aria-hidden="true" />
        <p class="text-sm">
          请输入{{ props.kind === 'worker' ? ' Worker' : ' Team' }}名称
        </p>
      </div>
    </CardContent>
  </Card>

  <div v-else class="flex h-full flex-col gap-3">
    <!-- Toolbar -->
    <div class="flex shrink-0 items-center justify-between">
      <div class="flex min-w-0 items-center gap-2">
        <template v-if="currentPrefix">
          <Button
            variant="ghost"
            size="sm"
            class="h-7 shrink-0 px-2"
            title="返回上级"
            @click="navigateUp"
          >
            <ArrowLeft class="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <FolderOpen
            class="h-4 w-4 shrink-0 text-emerald-500"
            aria-hidden="true"
          />
          <span
            class="truncate font-mono text-xs"
            :title="`/${currentPrefix}`"
            v-text="`/ ${currentPrefix}`"
          ></span>
        </template>
        <template v-else>
          <Folder
            class="h-5 w-5 shrink-0 text-emerald-500"
            aria-hidden="true"
          />
          <span class="truncate text-sm font-semibold">{{
            props.ownerName
          }}</span>
          <Badge variant="secondary" class="shrink-0 text-xs">
            {{ props.kind === 'team' ? '团队共享空间' : '工作目录' }}
          </Badge>
          <span
            class="truncate font-mono text-xs text-muted-foreground"
            v-text="rootPathLabel"
          ></span>
        </template>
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
          :disabled="uploadPending"
          title="上传文件"
          @click="fileInputRef?.click()"
        >
          <Upload class="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          class="h-7 w-7"
          :disabled="isLoading"
          aria-label="刷新文件列表"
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
              v-else-if="dirs.length === 0 && files.length === 0"
              class="p-6 text-center text-sm text-muted-foreground"
            >
              <Folder
                class="mx-auto mb-2 h-8 w-8 opacity-50"
                aria-hidden="true"
              />
              <p>该目录为空</p>
              <p class="mt-1 text-xs">
                {{
                  props.kind === 'team' && !currentPrefix
                    ? `团队协作产物将生成于 teams/${props.ownerName}/shared/`
                    : '点击上方上传按钮添加文件'
                }}
              </p>
            </div>
            <div v-else class="py-1">
              <!-- Directories first（原版这些 button 没写 type，照留） -->
              <button
                v-for="obj in dirs"
                :key="obj.key"
                class="flex w-full items-center gap-3 px-3 py-2 text-sm transition-colors hover:bg-accent"
                @click="navigateInto(obj.key)"
              >
                <Folder
                  class="h-4 w-4 shrink-0 text-blue-500"
                  aria-hidden="true"
                />
                <span class="flex-1 truncate text-left font-mono text-xs">
                  {{ dirName(obj.key) }}/
                </span>
              </button>
              <!-- Then files -->
              <div
                v-for="file in files"
                :key="file.key"
                :class="`group flex w-full items-center gap-2 px-3 py-2 text-sm transition-colors hover:bg-accent ${
                  selectedKey === file.key
                    ? 'border-l-2 border-primary bg-accent'
                    : ''
                }`"
              >
                <button
                  class="flex min-w-0 flex-1 items-center gap-3"
                  @click="selectedKey = file.key"
                >
                  <component
                    :is="file.icon.icon"
                    :class="file.icon.class"
                    aria-hidden="true"
                  />
                  <span class="flex-1 truncate text-left font-mono text-xs">
                    {{ file.name }}
                  </span>
                  <span class="shrink-0 text-xs text-muted-foreground">
                    {{ formatSize(file.size) }}
                  </span>
                </button>
                <Button
                  as="a"
                  variant="ghost"
                  size="sm"
                  class="h-6 w-6 shrink-0 p-1 opacity-0 group-hover:opacity-100"
                  :href="downloadUrl(file.key)"
                  download
                  title="下载文件"
                  :aria-label="`下载文件 ${file.name}`"
                  @click.stop
                >
                  <Download class="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </ScrollArea>
        </CardContent>
      </Card>

      <!-- File preview -->
      <Card class="flex min-h-0 flex-1 flex-col">
        <CardHeader class="shrink-0 px-3 py-2">
          <div class="flex items-center justify-between gap-2">
            <CardTitle class="flex min-w-0 items-center gap-2 text-sm">
              <FileText class="h-4 w-4 shrink-0" aria-hidden="true" />
              <span class="truncate">{{
                selectedKey ? selectedKey.split('/').pop() : '预览'
              }}</span>
            </CardTitle>
            <Button
              v-if="selectedKey"
              as="a"
              variant="ghost"
              size="sm"
              class="h-6 shrink-0 px-2 text-xs"
              :href="downloadUrl(selectedKey)"
              download
              :title="`下载 ${selectedKey.split('/').pop() || selectedKey}`"
            >
              <Download class="h-3.5 w-3.5" aria-hidden="true" />
              下载
            </Button>
          </div>
        </CardHeader>
        <CardContent class="min-h-0 flex-1 overflow-hidden p-0">
          <FilePreview
            v-if="selectedKey"
            :key="selectedKey"
            :kind="props.kind"
            :owner-name="props.ownerName"
            :object-key="selectedKey"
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
