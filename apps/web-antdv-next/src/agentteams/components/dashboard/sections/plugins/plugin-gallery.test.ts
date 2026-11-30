import {
  cleanup,
  mountHost,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PluginGallery from './plugin-gallery.vue';

const { setSectionSpy } = vi.hoisted(() => ({
  setSectionSpy: vi.fn(),
}));

vi.mock('@/lib/section-store', () => ({
  useSectionStore: { getState: () => ({ setActiveSection: setSectionSpy }) },
}));

// BUNDLED_PLUGINS pulls the real manifests; stub the registry so the test
// does not depend on which plugins are bundled.
vi.mock('@/plugins', () => ({
  BUNDLED_PLUGINS: [
    {
      manifest: {
        id: 'wen-tian',
        name: '问天诊断',
        version: '1.2.0',
        description: '运行时诊断助手',
        author: 'AgentTeams',
        extensionPoints: ['sidebar-menu', 'route', 'dashboard-widget'],
        entry: {},
      },
      load: async () => ({
        activate: () => undefined,
        deactivate: () => undefined,
      }),
    },
    {
      manifest: {
        id: 'monitor-panel',
        name: '监控面板',
        version: '1.0.0',
        description: '集群监控',
        extensionPoints: ['dashboard-widget'],
        entry: {},
      },
      load: async () => ({
        activate: () => undefined,
        deactivate: () => undefined,
      }),
    },
  ],
}));

function seedStore(state: {
  menuItems: Array<{ pluginId: string }>;
  routes: Array<{ contribution: { id: string }; pluginId: string }>;
  widgets: Array<{ pluginId: string }>;
}) {
  useExtensionStore.setState(
    state as unknown as Partial<ReturnType<typeof useExtensionStore.getState>>,
  );
}

function hasText(text: string): boolean {
  return countText(text) > 0;
}

function countText(text: string): number {
  return queryAll('*').filter(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  ).length;
}

function openButton(): HTMLElement {
  const button = queryAll('button').find(
    (el) => el.textContent?.trim() === '打开',
  );
  if (!button) throw new Error('「打开」按钮不存在');
  return button;
}

describe('PluginGallery (D1 17.4 MVP)', () => {
  beforeEach(() => {
    setSectionSpy.mockReset();
  });

  afterEach(() => {
    cleanup();
    useExtensionStore.getState().clear();
  });

  it('renders bundled plugins with manifest metadata and contribution counts', () => {
    seedStore({
      menuItems: [{ pluginId: 'wen-tian' }],
      routes: [{ pluginId: 'wen-tian', contribution: { id: 'diagnose' } }],
      widgets: [{ pluginId: 'wen-tian' }, { pluginId: 'monitor-panel' }],
    });
    mountHost({
      components: { PluginGallery },
      template: `<PluginGallery />`,
    });

    expect(hasText('问天诊断')).toBe(true);
    expect(hasText('v1.2.0')).toBe(true);
    expect(hasText('监控面板')).toBe(true);
    // wen-tian contributes 1 menu + 1 route + 1 widget = 3.
    expect(hasText('3 项贡献')).toBe(true);
    // monitor-panel only has a widget.
    expect(hasText('1 项贡献')).toBe(true);
  });

  it('surfaces external URL-loaded plugins that are absent from the bundled registry', () => {
    seedStore({
      menuItems: [],
      routes: [
        { pluginId: 'external-cool-tool', contribution: { id: 'main' } },
      ],
      widgets: [],
    });
    mountHost({
      components: { PluginGallery },
      template: `<PluginGallery />`,
    });

    expect(hasText('external-cool-tool')).toBe(true);
    expect(openButton()).toBeTruthy();
  });

  it('marks bundled plugins without contributions as inactive', () => {
    seedStore({ menuItems: [], routes: [], widgets: [] });
    mountHost({
      components: { PluginGallery },
      template: `<PluginGallery />`,
    });
    expect(countText('未激活')).toBe(2);
  });

  it('opens the plugin route through the section store', () => {
    seedStore({
      menuItems: [],
      routes: [{ pluginId: 'wen-tian', contribution: { id: 'diagnose' } }],
      widgets: [],
    });
    mountHost({
      components: { PluginGallery },
      template: `<PluginGallery />`,
    });
    userClick(openButton());
    expect(setSectionSpy).toHaveBeenCalledWith(
      'plugin-route:wen-tian/diagnose',
    );
  });

  it('uses the settings navigation callback when hosted inside settings', () => {
    seedStore({
      menuItems: [],
      routes: [{ pluginId: 'wen-tian', contribution: { id: 'diagnose' } }],
      widgets: [],
    });
    const navigate = vi.fn();
    mountHost({
      components: { PluginGallery },
      setup: () => ({ navigate }),
      template: `<PluginGallery @navigate="navigate" />`,
    });
    userClick(openButton());
    expect(navigate).toHaveBeenCalledWith('plugin-route:wen-tian/diagnose');
    expect(setSectionSpy).not.toHaveBeenCalled();
  });
});
