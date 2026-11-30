<script setup lang="ts">
import type { HumanSyncView } from '@/lib/human-sync';

import { computed } from 'vue';

import CopyButton from '@/components/dashboard/copy-button.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { agentteamsApi } from '@/lib/agentteams-api';
import { ApiError, formatErrorMessage } from '@/lib/api-error';
import {
  classifyHumanSyncError,
  humanSyncEtagLabel,
  mapHumanSyncStatus,
} from '@/lib/human-sync';
import { AlertCircle, RefreshCcw, RefreshCw } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';

import SyncRow from './human-sync-panel-row.vue';

/**
 * 「Human 详情 → 同步」read-only section (#1499).
 *
 * Shows the server-owned manifest state: generation, last update, entry count
 * and the manifest ETag. The file-sync client owns the manifest write; the
 * dashboard only reads. A 404/405 (no manifest yet / older Controller) is an
 * empty state, not an error.
 */
const props = defineProps<{
  humanName: string;
}>();

function formatTimestamp(value: string): string {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleString('zh-CN');
}

async function loadHumanSync(name: string): Promise<HumanSyncView> {
  try {
    const status = await agentteamsApi.getHumanSyncStatus(name);
    let etag: null | string = null;
    try {
      const manifest = await agentteamsApi.getHumanSyncManifest(name);
      etag = manifest.etag;
    } catch (error) {
      // A missing manifest is the normal "nothing synced yet" state; the
      // status summary still decides the view. A real failure propagates.
      if (
        !(error instanceof ApiError) ||
        classifyHumanSyncError(error.status) === 'error'
      )
        throw error;
    }
    return mapHumanSyncStatus(status, etag);
  } catch (error) {
    if (error instanceof ApiError) {
      const degradation = classifyHumanSyncError(error.status);
      if (degradation !== 'error') {
        return { kind: 'empty', reason: degradation };
      }
      return {
        kind: 'error',
        message: formatErrorMessage(error, '同步状态加载失败'),
      };
    }
    return {
      kind: 'error',
      message: formatErrorMessage(error, '同步状态加载失败'),
    };
  }
}

const { data, isFetching, refetch } = useQuery<HumanSyncView>({
  queryKey: computed(() => ['agentteams-human-sync', props.humanName]),
  queryFn: () => loadHumanSync(props.humanName),
  retry: false,
  gcTime: 0,
});
</script>

<template>
  <div class="pt-3" data-testid="human-sync-panel">
    <div class="flex items-center gap-2 mb-2">
      <p class="text-muted-foreground">同步</p>
      <Badge variant="outline" class="text-xs h-4 px-1">只读</Badge>
      <Button
        variant="ghost"
        size="sm"
        class="ml-auto h-6 px-2 text-xs"
        :disabled="isFetching"
        @click="void refetch()"
      >
        <RefreshCw
          :class="`w-3 h-3 mr-1 ${isFetching ? 'animate-spin' : ''}`"
          aria-hidden="true"
        />
        刷新
      </Button>
    </div>

    <p v-if="!data" class="text-xs text-muted-foreground">同步状态加载中…</p>

    <div v-if="data?.kind === 'ready'" class="text-sm">
      <SyncRow label="代次">{{ data.generation }}</SyncRow>
      <SyncRow label="更新时间">{{ formatTimestamp(data.updatedAt) }}</SyncRow>
      <SyncRow label="条目">
        {{ data.entries
        }}{{ data.tombstones > 0 ? `（墓碑 ${data.tombstones}）` : '' }}
      </SyncRow>
      <SyncRow v-if="data.updatedBy" label="更新者">
        {{ data.updatedBy }}
      </SyncRow>
      <div class="flex justify-between gap-3 py-1 border-b border-border/50">
        <span class="text-muted-foreground shrink-0">Manifest ETag</span>
        <div class="flex items-center gap-1 min-w-0 max-w-[65%]">
          <span class="font-mono text-xs truncate">
            {{ humanSyncEtagLabel(data.etag) }}
          </span>
          <CopyButton v-if="data.etag" :text="data.etag" />
        </div>
      </div>
    </div>

    <p
      v-if="data?.kind === 'empty'"
      class="flex items-center gap-1.5 text-xs text-muted-foreground"
    >
      <RefreshCcw class="w-3 h-3 shrink-0" aria-hidden="true" />
      {{
        data.reason === 'unsupported'
          ? '当前 Controller 不支持同步状态接口（405），请升级后再查看'
          : '暂无同步记录（客户端尚未写入 manifest）'
      }}
    </p>

    <div
      v-if="data?.kind === 'error'"
      class="flex items-center gap-2 text-xs text-destructive"
      role="alert"
    >
      <AlertCircle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span class="break-all">{{ data.message }}</span>
      <Button variant="ghost" size="sm" @click="void refetch()">重试</Button>
    </div>
  </div>
</template>
