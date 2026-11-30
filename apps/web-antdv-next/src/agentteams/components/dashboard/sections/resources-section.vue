<script setup lang="ts">
// Agent 目录（PRD F7.1 资源收敛）：Workers / 团队 / Humans / Managers
// 兼容旧资源容器深链；分类导航统一放在左侧。既有 section 原样挂载（功能零删减：
// 技能指派、运行时配置、频道矩阵、工具审批、环境变量全量保留）；
// 旧深链 #console/resources/<tab> 直达对应 tab。
import type { Component } from 'vue';

import {
  computed,
  defineAsyncComponent,
  h,
  onMounted,
  onUnmounted,
  ref,
} from 'vue';

import { getHash, onHashChange } from '@/core/router-bridge';
import { useAgentTeamsStore } from '@/lib/agentteams-store';

type ResourceTab = 'humans' | 'managers' | 'teams' | 'workers';

interface ResourceTabDef {
  id: ResourceTab;
  /** 管理员可见（与 nav-items 的 minLevel:3 同口径，M19）。 */
  minLevel?: 3;
}

const TABS: ResourceTabDef[] = [
  { id: 'workers' },
  { id: 'teams' },
  { id: 'humans', minLevel: 3 },
  { id: 'managers', minLevel: 3 },
];

// 等价原版 `<Suspense fallback>`：子页 chunk 未到之前立即显示占位。
const LoadingFallback: Component = {
  render: () =>
    h(
      'div',
      { class: 'py-16 text-center text-sm text-muted-foreground' },
      '加载资源视图…',
    ),
};

function lazySection(load: () => Promise<{ default: Component }>) {
  return defineAsyncComponent({
    loader: () => load().then((module) => module.default),
    loadingComponent: LoadingFallback,
    delay: 0,
  });
}

const WorkersSection = lazySection(() => import('./workers-section.vue'));
const TeamsSection = lazySection(() => import('./teams-section.vue'));
const ManagersSection = lazySection(() => import('./managers-section.vue'));
const HumansSection = lazySection(() => import('./humans-section.vue'));

/** 从分层 hash 第三段解析初始 tab（#console/resources/humans → humans）。 */
function tabFromHash(): ResourceTab {
  const segments = (getHash().slice(1).split('?')[0] ?? '')
    .split('/')
    .filter(Boolean);
  const last = segments[2];
  return TABS.some((t) => t.id === last) ? (last as ResourceTab) : 'workers';
}

const userLevel = useAgentTeamsStore((s) => s.userLevel);
const tab = ref<ResourceTab>(tabFromHash());

// 外部深链（浏览器前进/后退）跟随：hashchange 时同步 tab。
let unsubscribe: (() => void) | undefined;
onMounted(() => {
  unsubscribe = onHashChange(() => {
    tab.value = tabFromHash();
  });
});
onUnmounted(() => unsubscribe?.());

const visibleTabs = computed(() =>
  TABS.filter((t) => !t.minLevel || userLevel.value >= t.minLevel),
);

const activeTab = computed<ResourceTab>(() =>
  visibleTabs.value.some((t) => t.id === tab.value) ? tab.value : 'workers',
);
</script>

<template>
  <div class="space-y-4">
    <WorkersSection v-if="activeTab === 'workers'" />
    <TeamsSection v-else-if="activeTab === 'teams'" />
    <HumansSection v-else-if="activeTab === 'humans'" />
    <ManagersSection v-else-if="activeTab === 'managers'" />
  </div>
</template>
