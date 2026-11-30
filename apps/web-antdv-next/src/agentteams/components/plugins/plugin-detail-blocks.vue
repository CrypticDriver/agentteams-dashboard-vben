<script setup lang="ts">
import type { DetailEntityKind } from '@/lib/plugins/types';

import { usePluginDetailBlocks } from '@/lib/plugins/extension-store';
import { usePluginRegistry } from '@/lib/plugins/registry';

import PluginErrorBoundary from './plugin-error-boundary.vue';

/**
 * Extension point host: detail panel blocks.
 * Rendered inside entity detail dialogs (Worker/Team/Manager/Human); each
 * plugin contribution appears as its own labelled section.
 */

const props = defineProps<{
  data: unknown;
  entity: DetailEntityKind;
}>();

const blocks = usePluginDetailBlocks(() => props.entity);
const records = usePluginRegistry((s) => s.records);
</script>

<template>
  <div
    v-if="blocks.length > 0"
    class="space-y-3"
    data-testid="plugin-detail-blocks"
  >
    <div
      v-for="{ pluginId, contribution } in blocks"
      :key="`${pluginId}:${contribution.id}`"
      class="rounded-lg border border-border/60 p-3"
    >
      <PluginErrorBoundary
        :plugin-id="pluginId"
        :plugin-name="records[pluginId]?.manifest.name"
        variant="inline"
      >
        <Suspense>
          <component :is="contribution.component" :entity="props.data" />
          <template #fallback>
            <p class="text-xs text-muted-foreground">加载中…</p>
          </template>
        </Suspense>
      </PluginErrorBoundary>
    </div>
  </div>
</template>
