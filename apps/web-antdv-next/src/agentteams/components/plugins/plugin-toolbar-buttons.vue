<script setup lang="ts">
import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { usePluginToolbarButtons } from '@/lib/plugins/extension-store';
import { usePluginRegistry } from '@/lib/plugins/registry';

import PluginErrorBoundary from './plugin-error-boundary.vue';
import { resolvePluginIcon } from './plugin-icons';

/**
 * Extension point host: toolbar buttons in the dashboard header.
 */

const records = usePluginToolbarButtons();
const plugins = usePluginRegistry((s) => s.records);

const buttons = computed(() =>
  records.value.map(({ pluginId, contribution }) => ({
    contribution,
    icon: resolvePluginIcon(contribution.icon),
    key: `${pluginId}:${contribution.id}`,
    pluginId,
    pluginName: plugins.value[pluginId]?.manifest.name,
  })),
);
</script>

<template>
  <div
    v-if="buttons.length > 0"
    class="flex items-center gap-1"
    data-testid="plugin-toolbar"
  >
    <template v-for="button in buttons" :key="button.key">
      <PluginErrorBoundary
        v-if="button.contribution.component"
        :plugin-id="button.pluginId"
        :plugin-name="button.pluginName"
        variant="inline"
      >
        <Suspense>
          <component :is="button.contribution.component" />
        </Suspense>
      </PluginErrorBoundary>
      <Tooltip v-else>
        <TooltipTrigger>
          <Button
            variant="ghost"
            size="icon"
            class="h-9 w-9"
            :data-plugin-toolbar-button="button.key"
            @click="button.contribution.onClick?.()"
          >
            <component :is="button.icon" class="h-4 w-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{{ button.contribution.label }}</TooltipContent>
      </Tooltip>
    </template>
  </div>
</template>
