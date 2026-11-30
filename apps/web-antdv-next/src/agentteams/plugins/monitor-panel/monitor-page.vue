<script setup lang="ts">
import type { DashboardPluginApi } from '@/lib/plugins/types';

import type {
  ClusterStatusSnapshot,
  VersionSnapshot,
  WorkerRow,
} from './types';

import { computed, onMounted, ref, shallowRef } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Activity, Bot, RefreshCw, UserCheck, Users } from '@lucide/vue';

import StatCard from './stat-card.vue';
import { isClusterStatus } from './types';

// ────────────────────────────────────────────
// Standalone page (extension point: route)
// ────────────────────────────────────────────

const props = defineProps<{ api: DashboardPluginApi }>();

const status = shallowRef<ClusterStatusSnapshot | null>(null);
const version = shallowRef<null | VersionSnapshot>(null);
const workers = shallowRef<WorkerRow[]>([]);
const error = ref<null | string>(null);
const loading = ref(false);

async function refresh(): Promise<void> {
  const api = props.api;
  loading.value = true;
  error.value = null;
  try {
    const [rawStatus, rawVersion, rawWorkers] = await Promise.all([
      api.dashboard.getClusterStatus(),
      api.dashboard.getVersion(),
      api.dashboard.listWorkers(),
    ]);
    if (isClusterStatus(rawStatus)) status.value = rawStatus;
    version.value = (rawVersion as VersionSnapshot) ?? null;
    workers.value = Array.isArray(rawWorkers)
      ? (rawWorkers as WorkerRow[])
      : [];
    api.events.emit('monitor-panel:refreshed', { at: Date.now() });
  } catch (error_) {
    error.value = error_ instanceof Error ? error_.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void refresh();
});

const deployMode = computed(() => {
  if (!status.value) return '--';
  return status.value.kubeMode ? 'Kubernetes' : 'Embedded';
});

const phaseCounts = computed(() => {
  const acc: Record<string, number> = {};
  for (const w of workers.value) {
    const key = w.phase ?? 'Unknown';
    acc[key] = (acc[key] ?? 0) + 1;
  }
  return Object.entries(acc);
});
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between">
      <div class="flex items-center gap-2">
        <Activity class="w-5 h-5 text-primary" />
        <h2 class="text-lg font-semibold">集群监控</h2>
        <Badge variant="outline" class="text-xs">示例插件</Badge>
      </div>
      <Button
        variant="outline"
        size="sm"
        :disabled="loading"
        @click="void refresh()"
      >
        <RefreshCw
          :class="`w-3.5 h-3.5 mr-1 ${loading ? 'animate-spin' : ''}`"
        />
        刷新
      </Button>
    </div>

    <div
      v-if="error"
      class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
    >
      数据加载失败：{{ error }}
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <StatCard
        :icon="Bot"
        label="Workers"
        :value="status ? String(status.totalWorkers) : '--'"
      />
      <StatCard
        :icon="Users"
        label="团队"
        :value="status ? String(status.totalTeams) : '--'"
      />
      <StatCard
        :icon="UserCheck"
        label="Humans"
        :value="status ? String(status.totalHumans) : '--'"
      />
    </div>

    <Card>
      <CardHeader class="pb-2">
        <CardTitle class="text-sm">运行环境</CardTitle>
      </CardHeader>
      <CardContent class="text-sm space-y-1.5">
        <div class="flex justify-between">
          <span class="text-muted-foreground">部署模式</span>
          <span>{{ deployMode }}</span>
        </div>
        <div class="flex justify-between">
          <span class="text-muted-foreground">Controller 版本</span>
          <span class="font-mono text-xs">{{
            version?.controller ?? '--'
          }}</span>
        </div>
      </CardContent>
    </Card>

    <Card>
      <CardHeader class="pb-2">
        <CardTitle class="text-sm">Worker 状态分布</CardTitle>
      </CardHeader>
      <CardContent>
        <p v-if="workers.length === 0" class="text-sm text-muted-foreground">
          暂无 Worker 数据
        </p>
        <div v-else class="flex flex-wrap gap-1.5">
          <Badge
            v-for="[phase, count] in phaseCounts"
            :key="phase"
            variant="secondary"
            class="text-xs"
          >
            {{ phase }}: {{ count }}
          </Badge>
        </div>
      </CardContent>
    </Card>
  </div>
</template>
