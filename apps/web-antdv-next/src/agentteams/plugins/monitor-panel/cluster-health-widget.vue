<script setup lang="ts">
import type { DashboardPluginApi } from '@/lib/plugins/types';

import type { ClusterStatusSnapshot } from './types';

import { onBeforeUnmount, onMounted, shallowRef } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Activity } from '@lucide/vue';

import { isClusterStatus } from './types';

// ────────────────────────────────────────────
// Overview widget (extension point: dashboard-widget)
// ────────────────────────────────────────────

const props = defineProps<{ api: DashboardPluginApi }>();

const status = shallowRef<ClusterStatusSnapshot | null>(null);

let cancelled = false;

onMounted(() => {
  props.api.dashboard
    .getClusterStatus()
    .then((raw) => {
      if (!cancelled && isClusterStatus(raw)) status.value = raw;
    })
    .catch(() => {
      /* widget must never crash the overview page */
    });
});

onBeforeUnmount(() => {
  cancelled = true;
});
</script>

<template>
  <Card>
    <CardHeader class="pb-2">
      <CardTitle class="text-sm flex items-center gap-1.5">
        <Activity class="w-4 h-4 text-primary" />
        集群健康概览
        <Badge variant="outline" class="text-xs ml-auto">插件</Badge>
      </CardTitle>
    </CardHeader>
    <CardContent class="text-sm">
      <div v-if="status" class="grid grid-cols-3 gap-2 text-center">
        <div>
          <div class="text-xl font-bold">{{ status.totalWorkers }}</div>
          <div class="text-xs text-muted-foreground">Workers</div>
        </div>
        <div>
          <div class="text-xl font-bold">{{ status.totalTeams }}</div>
          <div class="text-xs text-muted-foreground">团队</div>
        </div>
        <div>
          <div class="text-xl font-bold">{{ status.totalHumans }}</div>
          <div class="text-xs text-muted-foreground">Humans</div>
        </div>
      </div>
      <p v-else class="text-muted-foreground text-xs">加载中…</p>
    </CardContent>
  </Card>
</template>
