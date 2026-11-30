<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import { pluginSectionId } from '#/agentteams/lib/plugins/types';
import { isPluginRouteName } from '#/agentteams/routes';
import AtPage from '#/agentteams/shell/at-page.vue';

const route = useRoute();

function first(value: unknown): string {
  const item = Array.isArray(value) ? value[0] : value;
  return typeof item === 'string' ? item : '';
}

function currentSection(): string {
  return pluginSectionId(
    first(route.query.plugin),
    first(route.params.routeId),
  );
}

const section = ref(currentSection());

// 同一条路由在不同插件页之间切换时组件实例复用；离开本路由时保持最后一个值。
watch(
  () => [route.name, route.params.routeId, route.query.plugin],
  () => {
    if (isPluginRouteName(route.name)) section.value = currentSection();
  },
);
</script>

<template>
  <AtPage :section="section" />
</template>
