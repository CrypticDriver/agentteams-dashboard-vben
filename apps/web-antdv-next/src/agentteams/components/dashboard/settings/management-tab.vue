<script setup lang="ts">
import { computed } from 'vue';

import { isNavItemVisible, navItems } from '@/components/dashboard/nav-items';
import { workspaceMenuFor } from '@/components/dashboard/workspace-navigation';
import PluginNavItems from '@/components/plugins/plugin-nav-items.vue';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useSectionStore } from '@/lib/section-store';

import { navigateFromSettings } from './management-tab';

const userLevel = useAgentTeamsStore((state) => state.userLevel);
const activeSection = useSectionStore((state) => state.activeSection);

const items = computed(() =>
  navItems.filter(
    (item) =>
      (!workspaceMenuFor(item.id) || item.id === 'tracing') &&
      isNavItemVisible(item, undefined, true, userLevel.value),
  ),
);
</script>

<template>
  <div class="space-y-5">
    <div class="space-y-2">
      <h3 class="text-sm font-medium">运行与治理</h3>
      <p class="text-xs text-muted-foreground">查看系统运行情况与操作记录。</p>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="item in items"
          :key="item.id"
          type="button"
          class="flex min-h-11 items-center gap-2 rounded-lg border border-border px-4 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"
          @click="navigateFromSettings(item.id)"
        >
          <component :is="item.icon" class="size-4" aria-hidden="true" />{{
            item.label
          }}
        </button>
      </div>
    </div>
    <PluginNavItems
      :active-section="activeSection"
      :collapsed="false"
      @nav-click="navigateFromSettings"
    />
  </div>
</template>
