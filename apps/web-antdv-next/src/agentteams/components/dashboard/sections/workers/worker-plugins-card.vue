<script setup lang="ts">
import type { PluginMetadataEntry } from '@/lib/agentteams-api';

import { ref, watch } from 'vue';

import { Badge } from '@/components/ui/badge';
import { agentteamsApi } from '@/lib/agentteams-api';
import { ApiError } from '@/lib/api-error';
import { Loader2 } from '@lucide/vue';

/** Worker 插件只读表（版本 / 启用状态；不提供安装入口）。 */
const props = defineProps<{
  workerName: string;
}>();

const state = ref<'error' | 'loading' | 'ready' | 'unsupported'>('loading');
const plugins = ref<PluginMetadataEntry[]>([]);

async function load() {
  state.value = 'loading';
  try {
    plugins.value = await agentteamsApi.getWorkerPlugins(props.workerName);
    state.value = 'ready';
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.status === 404 || error.status === 403)
    ) {
      state.value = 'unsupported';
      return;
    }
    state.value = 'error';
  }
}

watch(
  () => props.workerName,
  (_next, _prev, onCleanup) => {
    const timer = setTimeout(() => void load(), 0);
    onCleanup(() => clearTimeout(timer));
  },
  { immediate: true },
);
</script>

<template>
  <div
    v-if="state === 'loading'"
    class="flex items-center gap-2 p-2.5 text-xs text-muted-foreground"
  >
    <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
    插件信息加载中…
  </div>
  <p
    v-else-if="state === 'unsupported'"
    class="rounded-lg border border-dashed p-2.5 text-xs text-muted-foreground"
  >
    该 Worker 未提供插件信息。
  </p>
  <p v-else-if="state === 'error'" class="p-2.5 text-xs text-muted-foreground">
    插件信息读取失败，稍后重试。
  </p>
  <p
    v-else-if="plugins.length === 0"
    class="p-2.5 text-xs text-muted-foreground"
  >
    未安装 Worker 插件。
  </p>
  <ul v-else class="space-y-1 text-xs">
    <li
      v-for="(plugin, index) in plugins"
      :key="plugin.id || plugin.name || index"
      class="flex items-center gap-2"
    >
      <span class="min-w-0 flex-1 truncate" :title="plugin.description">
        {{ plugin.name || plugin.id || '-' }}
      </span>
      <span class="shrink-0 font-mono text-muted-foreground">
        {{ plugin.version || '-' }}
      </span>
      <Badge
        :variant="plugin.enabled ? 'secondary' : 'outline'"
        class="shrink-0 text-xs"
      >
        {{ plugin.enabled ? '已启用' : '未启用' }}
      </Badge>
    </li>
  </ul>
</template>
