<script setup lang="ts">
import { computed } from 'vue';

import SectionEmptyState from '@/components/dashboard/section-empty-state.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { pluginSectionId } from '@/lib/plugins/types';
import { useSectionStore } from '@/lib/section-store';
import { BUNDLED_PLUGINS } from '@/plugins';
import {
  ExternalLink,
  LayoutDashboard,
  Menu,
  Puzzle,
  Route,
} from '@lucide/vue';

interface PluginCardData {
  author?: string;
  contributionCount: number;
  description?: string;
  extensionPoints: string[];
  firstRouteId?: string;
  id: string;
  name: string;
  version: string;
}

/**
 * Plugin gallery MVP (D1 17.4): an exposure slot for plugins registered with
 * the Dashboard plugin system. Bundled plugins come from BUNDLED_PLUGINS
 * (manifest metadata); URL-loaded external plugins appear from their
 * extension-store contributions even without a bundled manifest.
 */
const props = defineProps<{
  /** 传了（`@navigate`）就交给调用方跳转，不传走 section store。 */
  onNavigate?: (section: string) => void;
}>();

const menuItems = useExtensionStore((s) => s.menuItems);
const routes = useExtensionStore((s) => s.routes);
const widgets = useExtensionStore((s) => s.widgets);

const cards = computed<PluginCardData[]>(() => {
  const countByPlugin = new Map<string, number>();
  const routeByPlugin = new Map<string, string>();
  for (const record of [
    ...menuItems.value,
    ...routes.value,
    ...widgets.value,
  ]) {
    countByPlugin.set(
      record.pluginId,
      (countByPlugin.get(record.pluginId) ?? 0) + 1,
    );
  }
  for (const record of routes.value) {
    if (!routeByPlugin.has(record.pluginId)) {
      routeByPlugin.set(record.pluginId, record.contribution.id);
    }
  }

  const bundled: PluginCardData[] = BUNDLED_PLUGINS.map((plugin) => ({
    id: plugin.manifest.id,
    name: plugin.manifest.name,
    version: plugin.manifest.version,
    description: plugin.manifest.description,
    author: plugin.manifest.author,
    extensionPoints: [...(plugin.manifest.extensionPoints ?? [])],
    contributionCount: countByPlugin.get(plugin.manifest.id) ?? 0,
    firstRouteId: routeByPlugin.get(plugin.manifest.id),
  }));

  const bundledIds = new Set(bundled.map((c) => c.id));
  const external: PluginCardData[] = [...countByPlugin.keys()]
    .filter((id) => !bundledIds.has(id))
    .map((id) => ({
      id,
      name: id,
      version: '',
      description: undefined,
      author: undefined,
      extensionPoints: [],
      contributionCount: countByPlugin.get(id) ?? 0,
      firstRouteId: routeByPlugin.get(id),
    }));

  return [...bundled, ...external];
});

function openRoute(pluginId: string, routeId: string) {
  const section = pluginSectionId(pluginId, routeId);
  if (props.onNavigate) props.onNavigate(section);
  else useSectionStore.getState().setActiveSection(section);
}
</script>

<template>
  <div class="space-y-3">
    <p class="text-xs text-muted-foreground">
      已注册插件与外部插件曝光位。外部插件经插件系统加载后在此展示其贡献（路由 /
      小部件 / 菜单项）。
    </p>
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Card v-for="card in cards" :key="card.id" class="glass-card">
        <CardHeader class="pb-2">
          <CardTitle class="flex items-center gap-2 text-sm">
            <Puzzle class="h-4 w-4 shrink-0 text-primary" />
            <span class="truncate">{{ card.name }}</span>
            <Badge
              v-if="card.version"
              variant="outline"
              class="shrink-0 text-xs"
            >
              v{{ card.version }}
            </Badge>
          </CardTitle>
        </CardHeader>
        <CardContent class="space-y-2">
          <p
            v-if="card.description"
            class="line-clamp-2 text-xs text-muted-foreground"
          >
            {{ card.description }}
          </p>
          <div
            class="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
          >
            <Badge
              v-for="point in card.extensionPoints"
              :key="point"
              variant="secondary"
              class="text-xs"
            >
              {{ point }}
            </Badge>
            <Badge
              v-if="card.contributionCount > 0"
              variant="outline"
              class="text-xs"
            >
              {{ card.contributionCount }} 项贡献
            </Badge>
            <Badge
              v-if="card.contributionCount === 0"
              variant="outline"
              class="text-xs"
            >
              未激活
            </Badge>
          </div>
          <div class="flex flex-wrap gap-1.5 text-xs text-muted-foreground">
            <span
              v-if="card.firstRouteId"
              class="inline-flex items-center gap-1"
            >
              <Route class="h-3 w-3" /> 路由 {{ card.firstRouteId }}
            </span>
            <span
              v-if="menuItems.some((r) => r.pluginId === card.id)"
              class="inline-flex items-center gap-1"
            >
              <Menu class="h-3 w-3" /> 菜单项
            </span>
            <span
              v-if="widgets.some((r) => r.pluginId === card.id)"
              class="inline-flex items-center gap-1"
            >
              <LayoutDashboard class="h-3 w-3" /> 小部件
            </span>
          </div>
          <Button
            v-if="card.firstRouteId"
            variant="outline"
            size="sm"
            class="h-7 px-2 text-xs"
            @click="openRoute(card.id, card.firstRouteId)"
          >
            <ExternalLink class="mr-1 h-3 w-3" />
            打开
          </Button>
        </CardContent>
      </Card>
    </div>
    <SectionEmptyState
      v-if="cards.length === 0"
      :icon="Puzzle"
      title="暂无已注册插件"
      class="py-8"
    />
  </div>
</template>
