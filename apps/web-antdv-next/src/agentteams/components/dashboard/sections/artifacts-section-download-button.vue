<script setup lang="ts">
// 下载（fetch→blob，代理透传 controller JSON 错误体→toast 真实原因）。
// 与 projects-section 的 ArtifactLink 同款语义（独立实现避免跨 section 耦合）。
// 原 artifacts-section.tsx 内的 ArtifactDownloadButton。
import { ref } from 'vue';

import { Button } from '@/components/ui/button';
import { atFetch } from '@/core/request';
import { toast } from '@/core/toast';
import { Download, Loader2 } from '@lucide/vue';

import { errorDetailOf } from './artifacts-section';

const props = withDefaults(
  defineProps<{
    filename: string;
    /** 接口路径（`getTaskArtifactUrl()` 的返回值），基址由 atFetch 补。 */
    href: string;
    withLabel?: boolean;
  }>(),
  { withLabel: false },
);

const downloading = ref(false);

async function handleDownload() {
  downloading.value = true;
  try {
    const res = await atFetch(props.href, { cache: 'no-store' });
    if (!res.ok) {
      toast.error(`下载失败：${await errorDetailOf(res)}`);
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = props.filename;
    a.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    toast.error(
      `下载失败：${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    downloading.value = false;
  }
}
</script>

<template>
  <Button
    variant="ghost"
    :size="props.withLabel ? 'sm' : 'icon'"
    :class="props.withLabel ? 'h-7 text-xs' : 'h-7 w-7'"
    title="下载"
    :disabled="downloading"
    @click="void handleDownload()"
  >
    <Loader2
      v-if="downloading"
      class="h-3.5 w-3.5 animate-spin"
      aria-hidden="true"
    />
    <Download v-else class="h-3.5 w-3.5" aria-hidden="true" />
    <template v-if="props.withLabel">下载</template>
  </Button>
</template>
