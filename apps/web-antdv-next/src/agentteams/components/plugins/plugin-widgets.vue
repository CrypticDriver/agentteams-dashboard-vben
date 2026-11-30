<script setup lang="ts">
import SectionSkeleton from '@/components/dashboard/section-skeleton.vue';
import { usePluginWidgets } from '@/lib/plugins/extension-store';
import { usePluginRegistry } from '@/lib/plugins/registry';

import PluginErrorBoundary from './plugin-error-boundary.vue';

/**
 * Extension point host: dashboard widgets (rendered on the overview page).
 * Renders nothing when no plugin contributes widgets.
 */

const widgets = usePluginWidgets();
const records = usePluginRegistry((s) => s.records);
</script>

<template>
  <div
    v-if="widgets.length > 0"
    class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
    data-testid="plugin-widgets"
  >
    <div
      v-for="{ pluginId, contribution } in widgets"
      :key="`${pluginId}:${contribution.id}`"
      :class="contribution.size === 'lg' ? 'md:col-span-2 xl:col-span-3' : ''"
    >
      <PluginErrorBoundary
        :plugin-id="pluginId"
        :plugin-name="records[pluginId]?.manifest.name"
      >
        <Suspense>
          <component :is="contribution.component" />
          <template #fallback>
            <SectionSkeleton />
          </template>
        </Suspense>
      </PluginErrorBoundary>
    </div>
  </div>
</template>
