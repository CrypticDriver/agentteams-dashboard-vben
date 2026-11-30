<script setup lang="ts">
import type { DashboardPluginApi } from '@/lib/plugins/types';

import type { ClusterStatusSnapshot } from './lib/diagnostics';

import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { pluginSectionId } from '@/lib/plugins/types';
import { Stethoscope } from '@lucide/vue';

import { asNumber, isObject } from './lib/diagnostics';

// ────────────────────────────────────────────
// Overview widget (extension point: dashboard-widget)
// ────────────────────────────────────────────

const props = defineProps<{ api: DashboardPluginApi }>();

const cluster = shallowRef<ClusterStatusSnapshot | null>(null);
const loading = ref(false);

let cancelled = false;

async function load(): Promise<void> {
  try {
    const raw = await props.api.dashboard.getClusterStatus();
    if (cancelled) return;
    if (isObject(raw)) {
      cluster.value = {
        totalWorkers: asNumber(raw.totalWorkers) ?? 0,
        totalTeams: asNumber(raw.totalTeams) ?? 0,
        totalHumans: asNumber(raw.totalHumans) ?? 0,
        kubeMode: !!raw.kubeMode,
      };
    }
  } catch {
    /* widget must never crash the overview page */
  } finally {
    if (!cancelled) loading.value = false;
  }
}

onMounted(() => {
  loading.value = true;
  void load();
});

onBeforeUnmount(() => {
  cancelled = true;
});

function openDiagnose(): void {
  props.api.dashboard.navigate(pluginSectionId('wen-tian', 'diagnose'));
}
</script>

<template>
  <Card>
    <CardHeader class="pb-2">
      <CardTitle class="text-sm flex items-center gap-1.5">
        <Stethoscope class="w-4 h-4 text-primary" />
        环境健康概览
        <Badge variant="outline" class="text-xs ml-auto">问天</Badge>
      </CardTitle>
    </CardHeader>
    <CardContent class="text-sm space-y-2">
      <p v-if="loading && !cluster" class="text-muted-foreground text-xs">
        加载中…
      </p>
      <template v-else>
        <div class="grid grid-cols-3 gap-2 text-center">
          <div>
            <div class="text-xl font-bold">
              {{ cluster?.totalWorkers ?? 0 }}
            </div>
            <div class="text-xs text-muted-foreground">Workers</div>
          </div>
          <div>
            <div class="text-xl font-bold">{{ cluster?.totalTeams ?? 0 }}</div>
            <div class="text-xs text-muted-foreground">团队</div>
          </div>
          <div>
            <div class="text-xl font-bold">{{ cluster?.totalHumans ?? 0 }}</div>
            <div class="text-xs text-muted-foreground">Humans</div>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          class="w-full"
          @click="openDiagnose"
        >
          <Stethoscope class="w-3.5 h-3.5 mr-1" />
          打开问天诊断
        </Button>
      </template>
    </CardContent>
  </Card>
</template>
