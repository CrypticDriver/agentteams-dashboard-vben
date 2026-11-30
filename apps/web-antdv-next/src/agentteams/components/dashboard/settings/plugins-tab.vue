<script setup lang="ts">
import type { ExtensionPointId, PluginRecord } from '@/lib/plugins/types';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { atFetch } from '@/core/request';
import { toast } from '@/core/toast';
import { apiUrl } from '@/lib/api-base';
import { pluginManager } from '@/lib/plugins/manager';
import { selectPluginList, usePluginRegistry } from '@/lib/plugins/registry';
import { EXTENSION_POINT_LABELS } from '@/lib/plugins/types';
import {
  AlertTriangle,
  DownloadCloud,
  FileJson,
  Loader2,
  Puzzle,
  RefreshCw,
  Trash2,
  Upload,
} from '@lucide/vue';

/**
 * Settings → 插件 tab: install / enable / disable / uninstall plugins and
 * inspect their status.
 */

const STATUS_LABELS: Record<PluginRecord['status'], string> = {
  installed: '已安装',
  enabled: '加载中',
  active: '运行中',
  disabled: '已停用',
  error: '错误',
};

const records = usePluginRegistry((s) => s.records);
const disabledIds = usePluginRegistry((s) => s.disabledIds);
const ready = usePluginRegistry((s) => s.ready);
const installUrl = ref('');
const installing = ref(false);
const busyId = ref<null | string>(null);
const fileInputRef = ref<HTMLInputElement | null>(null);

const plugins = computed(() => selectPluginList({ records: records.value }));

function extensionPointLabel(point: string): string {
  return EXTENSION_POINT_LABELS[point as ExtensionPointId] ?? point;
}

async function handleInstall() {
  const url = installUrl.value.trim();
  if (!url) return;
  installing.value = true;
  try {
    const record = await pluginManager.installFromUrl(url);
    toast.success(`插件「${record.manifest.name}」安装成功`);
    installUrl.value = '';
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '插件安装失败');
  } finally {
    installing.value = false;
  }
}

async function handleUploadPackage(file: File) {
  try {
    const form = new FormData();
    form.append('file', file);
    const res = await atFetch(apiUrl('/api/dashboard/plugins'), {
      method: 'POST',
      credentials: 'same-origin',
      body: form,
    });
    const data = (await res.json().catch(() => null)) as null | {
      error?: string;
      manifestUrl?: string;
    };
    if (!res.ok) {
      throw new Error(data?.error || `上传失败: HTTP ${res.status}`);
    }
    if (!data?.manifestUrl) {
      throw new Error('服务端未返回 manifestUrl');
    }
    const record = await pluginManager.installFromUrl(data.manifestUrl, {
      persist: false,
    });
    toast.success(`插件「${record.manifest.name}」上传并安装成功`);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '插件包上传失败');
  }
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) void handleUploadPackage(file);
  input.value = '';
}

function handleDownloadManifest(record: PluginRecord) {
  const manifest = record.manifest;
  const blob = new Blob([JSON.stringify(manifest, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${manifest.id}-${manifest.version}.plugin.json`;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast.success(`已下载「${manifest.name}」的清单`);
}

async function handleToggle(record: PluginRecord, nextEnabled: boolean) {
  busyId.value = record.manifest.id;
  try {
    if (nextEnabled) {
      await pluginManager.enable(record.manifest.id);
      const after = usePluginRegistry.getState().records[record.manifest.id];
      if (after?.status === 'error') {
        toast.error(`插件激活失败: ${after.error ?? '未知错误'}`);
      } else {
        toast.success(`插件「${record.manifest.name}」已启用`);
      }
    } else {
      await pluginManager.disable(record.manifest.id);
      toast.success(`插件「${record.manifest.name}」已停用`);
    }
  } finally {
    busyId.value = null;
  }
}

async function handleUninstall(record: PluginRecord) {
  busyId.value = record.manifest.id;
  try {
    await pluginManager.uninstall(record.manifest.id);
    toast.success(`插件「${record.manifest.name}」已卸载`);
  } finally {
    busyId.value = null;
  }
}

async function handleReload(record: PluginRecord) {
  busyId.value = record.manifest.id;
  try {
    await pluginManager.reload(record.manifest.id);
    toast.success(`插件「${record.manifest.name}」已重新加载`);
  } finally {
    busyId.value = null;
  }
}
</script>

<template>
  <div class="space-y-5">
    <!-- Install from URL -->
    <div class="space-y-2">
      <Label class="flex items-center gap-2">
        <DownloadCloud class="w-3.5 h-3.5" aria-hidden="true" />
        从 URL 安装插件
      </Label>
      <div class="flex gap-2">
        <Input
          v-model:value="installUrl"
          placeholder="https://example.com/my-plugin/plugin.json"
          class="flex-1"
        />
        <Button
          :disabled="installing || !installUrl.trim()"
          @click="handleInstall()"
        >
          <Loader2
            v-if="installing"
            class="w-4 h-4 mr-1 animate-spin"
            aria-hidden="true"
          />
          安装
        </Button>
      </div>
      <p class="text-xs text-muted-foreground">
        指向插件的 plugin.json 清单文件。开发模式下可用 create-dashboard-plugin
        脚手架启动本地开发服务器后,将其地址填入此处联调。
      </p>
    </div>

    <!-- Upload plugin package (zip) -->
    <div class="space-y-2">
      <Label class="flex items-center gap-2">
        <Upload class="w-3.5 h-3.5" aria-hidden="true" />
        上传插件包
      </Label>
      <div class="flex gap-2">
        <input
          ref="fileInputRef"
          type="file"
          accept=".zip,application/zip"
          class="hidden"
          @change="onFileChange"
        />
        <Button variant="outline" class="flex-1" @click="fileInputRef?.click()">
          <FileJson class="w-3.5 h-3.5 mr-1" aria-hidden="true" />
          选择插件包（zip）并安装
        </Button>
      </div>
      <p class="text-xs text-muted-foreground">
        选择包含 plugin.json 和构建产物的 zip 包（先执行 vite build 再打包 dist/
        与 plugin.json）。服务端解压到 public/plugins
        后自动发现并激活，刷新后保留。
      </p>
    </div>

    <!-- Plugin list -->
    <div class="space-y-2">
      <Label class="flex items-center gap-2">
        <Puzzle class="w-3.5 h-3.5" aria-hidden="true" />
        已安装插件（{{ plugins.length }}）
      </Label>

      <p
        v-if="!ready"
        class="text-xs text-muted-foreground flex items-center gap-1.5"
      >
        <Loader2 class="w-3 h-3 animate-spin" aria-hidden="true" />
        正在发现并加载插件…
      </p>

      <p
        v-if="plugins.length === 0 && ready"
        class="text-xs text-muted-foreground"
      >
        暂无插件
      </p>

      <div
        v-for="record in plugins"
        :key="record.manifest.id"
        class="rounded-lg border p-3 space-y-2"
        :data-testid="`plugin-row-${record.manifest.id}`"
      >
        <div class="flex items-center gap-2">
          <span class="font-medium text-sm flex-1 truncate">
            {{ record.manifest.name }}
            <span class="text-xs text-muted-foreground ml-2">
              v{{ record.manifest.version }}
            </span>
          </span>
          <Badge
            :variant="record.status === 'error' ? 'destructive' : 'outline'"
            class="text-xs"
          >
            {{ STATUS_LABELS[record.status] }}
          </Badge>
          <Badge variant="secondary" class="text-xs">
            {{ record.source.kind === 'bundled' ? '内置' : 'URL' }}
          </Badge>
          <Switch
            :checked="!disabledIds.includes(record.manifest.id)"
            :disabled="busyId === record.manifest.id"
            :aria-label="`启用插件 ${record.manifest.name}`"
            @update:checked="handleToggle(record, $event)"
          />
        </div>

        <p
          v-if="record.manifest.description"
          class="text-xs text-muted-foreground"
        >
          {{ record.manifest.description }}
        </p>

        <div class="flex flex-wrap items-center gap-1">
          <Badge
            v-for="point in record.manifest.extensionPoints ?? []"
            :key="point"
            variant="outline"
            class="text-xs px-1 h-4"
          >
            {{ extensionPointLabel(point) }}
          </Badge>
          <span class="ml-auto flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              class="h-7 w-7"
              title="下载 plugin.json"
              @click="handleDownloadManifest(record)"
            >
              <DownloadCloud class="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
            <Button
              v-if="record.source.kind === 'url'"
              variant="ghost"
              size="icon"
              class="h-7 w-7"
              :disabled="busyId === record.manifest.id"
              title="重新加载"
              @click="handleReload(record)"
            >
              <Loader2
                v-if="busyId === record.manifest.id"
                class="w-3.5 h-3.5 animate-spin"
                aria-hidden="true"
              />
              <RefreshCw v-else class="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
            <Button
              v-if="record.source.kind === 'url'"
              variant="ghost"
              size="icon"
              class="h-7 w-7 text-destructive"
              :disabled="busyId === record.manifest.id"
              title="卸载"
              @click="handleUninstall(record)"
            >
              <Trash2 class="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          </span>
        </div>

        <p
          v-if="record.status === 'error' && record.error"
          class="text-xs text-destructive flex items-start gap-1"
        >
          <AlertTriangle class="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
          <span class="break-all">{{ record.error }}</span>
        </p>
      </div>
    </div>
  </div>
</template>
