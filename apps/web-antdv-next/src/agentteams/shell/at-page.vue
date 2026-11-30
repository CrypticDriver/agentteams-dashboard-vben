<script setup lang="ts">
/**
 * 每个 AgentTeams 路由页面的外壳（宿主视图只渲染 `<AtPage section="…" />`）。
 *
 * 对应原版 `agent-teams-dashboard.tsx` 的内容区：按 section 取页面组件，外面套
 * 错误边界与 Suspense。入口鉴权门、横幅、工具栏由后续任务补在这里。
 */
import { computed, watch } from 'vue';

import { useAccess } from '@/core/access';
import { effectiveSection, isKnownSection } from '@/core/router-bridge';
import { useSectionStore } from '@/lib/section-store';
import { pageBySection } from '@/routes';

import SectionErrorBoundary from './section-error-boundary.vue';
import { resolveSection } from './section-registry';
import SectionSkeleton from './section-skeleton.vue';

import '@/styles/index.css';

const props = defineProps<{
  /** section id（`@/routes` 清单里的 id、`replay` 或插件 section id）。 */
  section: string;
}>();

const { level } = useAccess();

/** 等级不足的页面换成「成员与团队」（原版 `levelHidden`）。 */
const active = computed(() => effectiveSection(props.section, level.value));
const resolved = computed(() => resolveSection(active.value));
const sectionName = computed(
  () => pageBySection(active.value)?.title ?? active.value,
);

// 停留在页面上时等级变了（会话信息晚到、被降级）：把 store 也换过去，路由桥
// 随之把地址栏带到「成员与团队」。
watch(active, (section) => {
  if (!isKnownSection(props.section)) return;
  if (useSectionStore.getState().activeSection !== section) {
    useSectionStore.getState().setActiveSection(section);
  }
});
</script>

<template>
  <div
    class="at-root at-page flex flex-col overflow-hidden bg-background"
    :data-section="active"
  >
    <div v-if="resolved.conversation" class="flex-1 flex flex-col min-h-0">
      <SectionErrorBoundary :section-name="sectionName">
        <Suspense>
          <component
            :is="resolved.component"
            :key="active"
            v-bind="resolved.props"
          />
          <template #fallback>
            <SectionSkeleton />
          </template>
        </Suspense>
      </SectionErrorBoundary>
    </div>
    <main
      v-else
      class="flex-1 overflow-y-auto custom-scrollbar p-5 md:px-6 md:pb-6 md:pt-3"
    >
      <div :key="active" class="mx-auto w-full max-w-[1440px] at-section-enter">
        <SectionErrorBoundary :section-name="sectionName">
          <Suspense>
            <component :is="resolved.component" v-bind="resolved.props" />
            <template #fallback>
              <SectionSkeleton />
            </template>
          </Suspense>
        </SectionErrorBoundary>
      </div>
    </main>
  </div>
</template>
