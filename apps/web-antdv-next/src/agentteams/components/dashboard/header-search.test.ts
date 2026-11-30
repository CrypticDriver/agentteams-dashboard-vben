import { defineComponent, h, ref } from 'vue';

import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  typeInto,
} from '@/components/ui/_shared/test-helpers';
import { TooltipProvider } from '@/components/ui/tooltip';
import { __resetRouterBridgeForTests } from '@/core/router-bridge';
import { setupTestRouter } from '@/shell/test-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import DashboardHeader from './header.vue';
import MobileQuickBar from './mobile-quick-bar.vue';

vi.mock('@/components/theme/theme-provider', async () => {
  const { computed } = await import('vue');
  return {
    useTheme: () => ({
      locked: computed(() => false),
      resolvedTheme: computed(() => ({ id: 'light', base: 'light' })),
      setTheme: vi.fn(),
    }),
  };
});
vi.mock('@/hooks/use-assistant-task-feed', async () => {
  const { computed } = await import('vue');
  return {
    useAssistantTaskFeed: () => ({
      degraded: computed(() => false),
      loading: computed(() => false),
      partialError: computed(() => false),
      workflows: computed(() => []),
    }),
  };
});
vi.mock('./notification-popover.vue', () => ({ default: () => null }));
vi.mock('@/components/plugins/plugin-toolbar-buttons.vue', () => ({
  default: () => null,
}));
vi.mock('./command-palette', async () => {
  const { computed } = await import('vue');
  return { useGlobalSearch: () => computed(() => []) };
});
vi.mock('./command-palette.vue', () => ({ default: () => null }));

beforeEach(async () => {
  await setupTestRouter('/');
});

afterEach(() => {
  cleanup();
  __resetRouterBridgeForTests();
});

it('opens the shared search field from the mobile bar and forwards the query', async () => {
  const onSearchChange = vi.fn();
  const Harness = defineComponent({
    setup() {
      const header = ref<InstanceType<typeof DashboardHeader> | null>(null);
      return () =>
        h(TooltipProvider, null, () => [
          h(DashboardHeader, {
            ref: header,
            isConnected: true,
            workerCount: 0,
            teamCount: 0,
            managerCount: 0,
            versionString: undefined,
            isRefreshingAll: false,
            searchQuery: '',
            onSearchChange,
            onNavClick: vi.fn(),
            onRefreshAll: vi.fn(),
            onOpenMobileMenu: vi.fn(),
            onOpenSettings: vi.fn(),
          }),
          h(MobileQuickBar, { onSearch: () => header.value?.focusSearch() }),
        ]);
    },
  });
  mountBody(Harness);

  expect(query('[role="group"][aria-label="资源数量"]')).toBeNull();
  expect(query('[role="group"][aria-label="工作状态"]')).not.toBeNull();
  // 原版 `getByRole('button', { name: '搜索' })`：可访问名取自按钮文案。
  const searchButton = queryAll('button').find(
    (el) => el.textContent?.trim() === '搜索',
  );
  expect(searchButton).toBeDefined();
  searchButton?.click();
  const input = must<HTMLInputElement>('input[aria-label="搜索工作区"]');
  expect(document.activeElement).toBe(input);
  await typeInto(input, '团队');
  await settle(400);
  expect(onSearchChange).toHaveBeenLastCalledWith('团队');
});
