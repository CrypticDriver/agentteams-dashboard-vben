<script setup lang="ts">
import type { Component } from 'vue';

import { computed } from 'vue';

import { setHash } from '@/core/router-bridge';
import { usePendingTally } from '@/hooks/use-pending-tally';
import { hashForSection } from '@/lib/nav-hash';
import { useSectionStore } from '@/lib/section-store';
import { cn } from '@/lib/utils';
import { Inbox, MessageSquare, Search } from '@lucide/vue';

/**
 * 移动端底部常驻栏（方案 v3 C-6「移动端主路径」）。
 *
 * 窄屏只给三个入口 —— 等我 / 空间 / 搜索，抽屉导航（mobile-sidebar）
 * 仍是完整导航，两者互不替代。计数一律走 `usePendingTally()`：与待办横幅、
 * 我的工作台、抽屉徽标同一个口径（C-1），这里不再另算一套。
 *
 * 导航只写 hash（单一导航路径约定；转写后是 `@/core/router-bridge` 的
 * `setHash()`，等价原版 `window.location.hash = x`）：路由桥统一解析分层 hash
 * 并落到 store，组件自己不调 setter。
 *
 * `search`：打开全局搜索（命令面板）。装配点复用已有机制：聚焦顶栏搜索框 ——
 * `header.vue` 的 focus 会把面板打开，与 ⌘/Ctrl+K 是同一条路径，所以不需要
 * 为它新增 store。
 */
const emit = defineEmits<{ search: [] }>();

const activeSection = useSectionStore((s) => s.activeSection);
const tally = usePendingTally();
const pendingCount = computed(() => tally.value.total);

/** 徽标文案：0 不显示（由调用方判断），>99 收成 99+。 */
function badgeText(count: number): string {
  return count > 99 ? '99+' : String(count);
}

/** 切分区：只写 hash，剩下交给路由桥解析。 */
function goTo(sectionId: string) {
  setHash(`#${hashForSection(sectionId)}`);
}

interface BarButton {
  active: boolean;
  /** 待处理条数；0 或 undefined 时不渲染徽标。 */
  count?: number;
  icon: Component;
  label: string;
  onClick: () => void;
}

/**
 * 单个栏内按钮。点击区整格高（min-h-14 = 56px，≥44px 触控标准），
 * 图标 + 文案竖排；选中态用 primary，未选中用 muted-foreground，
 * 全部走主题变量 —— light / dark / high-contrast 三套主题自动跟随。
 */
const buttons = computed<BarButton[]>(() => [
  {
    active: activeSection.value === 'my-workbench',
    count: pendingCount.value,
    icon: Inbox,
    label: '待处理',
    onClick: () => goTo('my-workbench'),
  },
  {
    active: activeSection.value === 'chat',
    icon: MessageSquare,
    label: '助手',
    onClick: () => goTo('chat'),
  },
  {
    active: false,
    icon: Search,
    label: '搜索',
    onClick: () => emit('search'),
  },
]);
</script>

<template>
  <!--
    z-30 而不是 z-50：抽屉导航（mobile-sidebar）的遮罩是 z-40、面板是 z-50，
    抽屉打开时底部栏要一起被压暗并让点击落到遮罩上，不能浮在遮罩之上。
  -->
  <nav
    aria-label="快捷导航"
    class="fixed inset-x-0 bottom-0 z-30 md:hidden border-t border-border bg-card/95 backdrop-blur-sm pb-[env(safe-area-inset-bottom)]"
  >
    <ul class="flex items-stretch">
      <li v-for="item in buttons" :key="item.label" class="flex-1">
        <button
          type="button"
          :aria-current="item.active ? 'page' : undefined"
          :class="
            cn(
              'relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5',
              'px-1 py-2 text-xs transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
              item.active
                ? 'text-primary font-medium'
                : 'text-muted-foreground hover:text-foreground',
            )
          "
          @click="item.onClick()"
        >
          <!-- 选中态顶部指示条：aria-current 已表达状态，这里只是视觉冗余提示。 -->
          <span
            v-if="item.active"
            aria-hidden="true"
            class="absolute inset-x-5 top-0 h-0.5 rounded-full bg-primary"
          ></span>
          <component :is="item.icon" class="h-5 w-5" aria-hidden="true" />
          <span class="leading-tight">{{ item.label }}</span>
          <span
            v-if="typeof item.count === 'number' && item.count > 0"
            :class="
              cn(
                'absolute right-1/2 top-1 translate-x-[calc(100%+0.6rem)]',
                'min-w-[18px] rounded-full px-1 py-px text-center text-xs font-semibold',
                'bg-status-waiting/15 text-status-waiting',
              )
            "
          >
            {{ badgeText(item.count) }}
          </span>
        </button>
      </li>
    </ul>
  </nav>
</template>
