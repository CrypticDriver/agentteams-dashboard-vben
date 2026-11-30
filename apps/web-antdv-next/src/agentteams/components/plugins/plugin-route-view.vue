<script setup lang="ts">
import { computed, inject } from 'vue';
import { routeLocationKey } from 'vue-router';

import SectionSkeleton from '@/components/dashboard/section-skeleton.vue';
import { usePluginRoutes } from '@/lib/plugins/extension-store';
import { usePluginRegistry } from '@/lib/plugins/registry';
import { parsePluginSectionId, pluginSectionId } from '@/lib/plugins/types';
import { Puzzle } from '@lucide/vue';

import PluginErrorBoundary from './plugin-error-boundary.vue';

/**
 * Extension point host: standalone plugin pages.
 * The dashboard shell routes section ids of the form
 * `plugin-route:<pluginId>/<routeId>` here.
 *
 * 不传 `sectionId` 时从当前路由取：`/agentteams/plugin/:routeId?plugin=<pluginId>`。
 */

const props = withDefaults(defineProps<{ sectionId?: string }>(), {
  sectionId: undefined,
});

const route = inject(routeLocationKey, null);
const routes = usePluginRoutes();
const records = usePluginRegistry((s) => s.records);

function first(value: unknown): string {
  const item: unknown = Array.isArray(value) ? value[0] : value;
  return typeof item === 'string' ? item : '';
}

const sectionId = computed(
  () =>
    props.sectionId ??
    pluginSectionId(first(route?.query.plugin), first(route?.params.routeId)),
);

const parsed = computed(() => parsePluginSectionId(sectionId.value));

const record = computed(() => {
  const target = parsed.value;
  if (!target) return undefined;
  return routes.value.find(
    (r) =>
      r.pluginId === target.pluginId && r.contribution.id === target.routeId,
  );
});

const missingMessage = computed(() => {
  const target = parsed.value;
  if (!target) return '无效的插件页面地址';
  return `插件页面不存在或插件未启用（${target.pluginId}/${target.routeId}）`;
});

// 用对象形式传参：页面组件可能是没声明 props 的函数组件，模板里写 `:plugin-id`
// 会让它收到 `plugin-id` 而不是契约里的 `pluginId`。
const pageProps = computed(() => ({ pluginId: parsed.value?.pluginId ?? '' }));

const pluginName = computed(() =>
  parsed.value
    ? records.value[parsed.value.pluginId]?.manifest.name
    : undefined,
);
</script>

<template>
  <div v-if="parsed && record" class="space-y-3">
    <div class="flex items-center gap-2">
      <h1 class="text-lg font-semibold">{{ record.contribution.title }}</h1>
    </div>
    <PluginErrorBoundary :plugin-id="parsed.pluginId" :plugin-name="pluginName">
      <Suspense>
        <component :is="record.contribution.component" v-bind="pageProps" />
        <template #fallback>
          <SectionSkeleton />
        </template>
      </Suspense>
    </PluginErrorBoundary>
  </div>
  <div
    v-else
    class="flex flex-col items-center justify-center py-16 text-center"
  >
    <div
      class="w-14 h-14 rounded-full bg-muted flex items-center justify-center mb-4"
    >
      <Puzzle class="w-7 h-7 text-muted-foreground" />
    </div>
    <p class="text-sm text-muted-foreground">{{ missingMessage }}</p>
  </div>
</template>
