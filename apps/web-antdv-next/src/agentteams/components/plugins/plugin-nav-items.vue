<script setup lang="ts">
import type { MenuItemContribution } from '@/lib/plugins/types';

import { computed } from 'vue';

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { usePluginMenuItems } from '@/lib/plugins/extension-store';
import { pluginSectionId } from '@/lib/plugins/types';

import { resolvePluginIcon } from './plugin-icons';

/**
 * Extension point host: sidebar menu items contributed by plugins.
 * Rendered as their own "插件" group at the bottom of the navigation.
 */

const props = defineProps<{
  activeSection: string;
  collapsed: boolean;
}>();

const emit = defineEmits<{
  navClick: [sectionId: string];
}>();

function targetSectionId(
  pluginId: string,
  item: MenuItemContribution,
): null | string {
  if (item.target.type === 'plugin-route') {
    return pluginSectionId(pluginId, item.target.routeId);
  }
  if (item.target.type === 'section') {
    return item.target.sectionId;
  }
  return null;
}

const records = usePluginMenuItems();

const items = computed(() =>
  records.value.map(({ pluginId, contribution }) => {
    const sectionTarget = targetSectionId(pluginId, contribution);
    return {
      contribution,
      icon: resolvePluginIcon(contribution.icon),
      isActive: sectionTarget !== null && props.activeSection === sectionTarget,
      key: `${pluginId}:${contribution.id}`,
      sectionTarget,
    };
  }),
);

function handleClick(
  contribution: MenuItemContribution,
  sectionTarget: null | string,
): void {
  if (contribution.target.type === 'href') {
    window.open(contribution.target.url, '_blank', 'noopener,noreferrer');
    return;
  }
  if (sectionTarget) emit('navClick', sectionTarget);
}

function buttonClass(isActive: boolean): string {
  return `w-full flex items-center gap-3 px-4 py-2.5 text-sm transition-all duration-200 relative ${
    isActive
      ? 'bg-primary/10 text-primary font-medium border-r-2 border-primary'
      : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
  }`;
}
</script>

<template>
  <div v-if="items.length > 0" data-testid="plugin-nav-group">
    <div
      v-if="!props.collapsed"
      class="px-4 py-2 text-xs font-semibold text-muted-foreground/70 uppercase tracking-wider"
    >
      插件
    </div>
    <template v-for="item in items" :key="item.key">
      <Tooltip v-if="props.collapsed">
        <TooltipTrigger>
          <button
            :data-nav-section="item.sectionTarget ?? undefined"
            :data-plugin-menu-item="item.key"
            :class="buttonClass(item.isActive)"
            :title="item.contribution.label"
            @click="handleClick(item.contribution, item.sectionTarget)"
          >
            <component :is="item.icon" class="w-5 h-5 flex-shrink-0" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">
          {{ item.contribution.label }}
        </TooltipContent>
      </Tooltip>
      <div v-else>
        <button
          :data-nav-section="item.sectionTarget ?? undefined"
          :data-plugin-menu-item="item.key"
          :class="buttonClass(item.isActive)"
          @click="handleClick(item.contribution, item.sectionTarget)"
        >
          <component :is="item.icon" class="w-5 h-5 flex-shrink-0" />
          <span class="truncate">{{ item.contribution.label }}</span>
        </button>
      </div>
    </template>
  </div>
</template>
