<script setup lang="ts">
/**
 * 每个 AgentTeams 路由页面的入口（宿主视图只渲染 `<AtPage section="…" />`），
 * 对应原版 `app/page.tsx`：
 *
 * 1. 主题（原版每个分支外面都包着 `<ThemeProvider>`）；
 * 2. 入口鉴权门（应用级单例，整个应用只探测一次）。没放行时不渲染页面、不启动
 *    运行时，改为渲染登录页 / 后端配置页 / 首次启动向导 /「后端不可达」卡片
 *    （`entry-gate-view.vue`，盖住整个视口的覆盖层）；
 * 3. 放行后占用应用级运行时（卸载时释放），渲染外壳
 *    `@/components/dashboard/agent-teams-dashboard.vue`。
 *
 * 回放页（原版 `app/replay/[id]`，独立路由、没有外壳）不套外壳、不占用运行时，
 * 也不等鉴权门：原版这个页面不过 middleware，没登录就能看（链接即凭据）。只有
 * 取回放包被拒（401，BFF 没把按 id 读放开）时才显示门，登录后回到回放。
 *
 * 链路追踪演示页（原版 `app/tracing-demo`）同样不套外壳、不占用运行时，但照常
 * 过鉴权门（原版这个页面过 middleware）。
 */
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue';

import AgentTeamsDashboard from '@/components/dashboard/agent-teams-dashboard.vue';
import SectionErrorBoundary from '@/components/dashboard/section-error-boundary.vue';
import SectionSkeleton from '@/components/dashboard/section-skeleton.vue';
import { ensureThemeInstalled } from '@/components/theme/theme-provider';
import { acquireRuntime } from '@/core/runtime';

import { useEntryGate } from './entry-gate';
import EntryGateView from './entry-gate-view.vue';
import {
  isBareSection,
  REPLAY_SECTION,
  resolveSection,
} from './section-registry';

import '@/styles/index.css';

const props = defineProps<{
  /** section id（`@/routes` 清单里的 id、`replay` 或插件 section id）。 */
  section: string;
}>();

ensureThemeInstalled();

const { ready } = useEntryGate();
const bare = computed(() => isBareSection(props.section));
const isReplay = computed(() => props.section === REPLAY_SECTION);
const replayNeedsLogin = shallowRef(false);
const gated = computed(
  () => !ready.value && (!isReplay.value || replayNeedsLogin.value),
);
const barePage = computed(() => resolveSection(props.section));
const bareListeners = computed(() =>
  isReplay.value
    ? {
        unauthorized: () => {
          replayNeedsLogin.value = true;
        },
      }
    : {},
);

let release: (() => void) | null = null;
watch(
  () => ready.value && !bare.value,
  (run) => {
    if (run) {
      release ??= acquireRuntime();
    } else {
      release?.();
      release = null;
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  release?.();
  release = null;
});

// 模板三个分支的根都必须是单个元素（注释也不能和根并列，开发模式下注释会让根
// 变成 Fragment）：宿主布局用 `<Transition mode="out-in">` 包路由页面，根是
// Fragment 时离场不回调 afterLeave（下一页永远不渲染），根是 Teleport 时
// afterLeave 在 patch 中途同步回调（重入更新，抛错）。鉴权门的界面本身传送到
// body，所以未放行的分支用一个空的 `<div>` 当根。
</script>

<template>
  <div v-if="gated" class="at-page-gate">
    <EntryGateView />
  </div>
  <div
    v-else-if="bare"
    class="at-root at-page overflow-y-auto custom-scrollbar bg-background"
    :data-section="section"
  >
    <SectionErrorBoundary :section-name="isReplay ? '回放' : '链路追踪演示'">
      <Suspense>
        <component
          :is="barePage.component"
          v-bind="barePage.props"
          v-on="bareListeners"
        />
        <template #fallback>
          <SectionSkeleton />
        </template>
      </Suspense>
    </SectionErrorBoundary>
  </div>
  <AgentTeamsDashboard v-else :section="section" />
</template>
