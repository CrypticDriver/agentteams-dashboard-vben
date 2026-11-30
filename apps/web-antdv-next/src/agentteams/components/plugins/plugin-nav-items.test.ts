import type { MenuItemContribution } from '@/lib/plugins/types';

import {
  cleanup,
  mountHost,
  must,
  query,
  queryAll,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { pluginSectionId } from '@/lib/plugins/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PluginNavItems from './plugin-nav-items.vue';

function makeItem(id: string, label: string): MenuItemContribution {
  return {
    id,
    label,
    icon: 'star',
    target: { type: 'plugin-route', routeId: id },
  };
}

function mountNav(
  options: {
    activeSection?: string;
    collapsed?: boolean;
    onNavClick?: (sectionId: string) => void;
  } = {},
): void {
  mountHost({
    components: { PluginNavItems, TooltipProvider },
    setup: () => ({
      activeSection: options.activeSection ?? '',
      collapsed: options.collapsed ?? false,
      onNavClick: options.onNavClick ?? (() => {}),
    }),
    template: `
      <TooltipProvider>
        <PluginNavItems
          :active-section="activeSection"
          :collapsed="collapsed"
          @nav-click="onNavClick"
        />
      </TooltipProvider>`,
  });
}

function buttonByText(text: string): HTMLElement {
  const el = queryAll('button').find((b) => b.textContent?.trim() === text);
  if (!el) throw new Error(`找不到按钮：${text}`);
  return el;
}

describe('pluginNavItems', () => {
  beforeEach(() => {
    useExtensionStore.getState().clear();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders nothing without menu contributions', async () => {
    mountNav();
    await settle(0);
    expect(query('[data-testid="plugin-nav-group"]')).toBeNull();
  });

  it('renders menu items from multiple plugins', async () => {
    useExtensionStore
      .getState()
      .add('menuItems', 'p1', makeItem('home', 'First Plugin'));
    useExtensionStore
      .getState()
      .add('menuItems', 'p2', makeItem('dash', 'Second Plugin'));

    mountNav();
    await settle(0);

    expect(buttonByText('First Plugin')).toBeTruthy();
    expect(buttonByText('Second Plugin')).toBeTruthy();
    // 展开态有「插件」分组标题。
    expect(must('[data-testid="plugin-nav-group"]').textContent).toContain(
      '插件',
    );
  });

  it('navigates to the plugin route section id on click', async () => {
    useExtensionStore
      .getState()
      .add('menuItems', 'p1', makeItem('home', 'My Page'));
    const onNavClick = vi.fn();

    mountNav({ onNavClick });
    await settle(0);
    buttonByText('My Page').click();

    expect(onNavClick).toHaveBeenCalledWith(pluginSectionId('p1', 'home'));
  });

  it('marks the active plugin section', async () => {
    useExtensionStore
      .getState()
      .add('menuItems', 'p1', makeItem('home', 'My Page'));
    const active = pluginSectionId('p1', 'home');
    mountNav({ activeSection: active });
    await settle(0);

    const item = must('[data-plugin-menu-item="p1:home"]');
    expect(item.dataset.navSection).toBe(active);
    expect(item.className).toContain('bg-primary/10');
    expect(item.hasAttribute('title')).toBe(false);
  });

  it('section 目标直接跳内置版块；href 目标新窗口打开且不触发导航', async () => {
    useExtensionStore.getState().add('menuItems', 'p1', {
      id: 'to-section',
      label: 'Go Section',
      target: { type: 'section', sectionId: 'workers' },
    });
    useExtensionStore.getState().add('menuItems', 'p1', {
      id: 'to-href',
      label: 'Go Link',
      target: { type: 'href', url: 'https://example.com/docs' },
    });
    const onNavClick = vi.fn();
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);

    mountNav({ onNavClick });
    await settle(0);

    buttonByText('Go Section').click();
    expect(onNavClick).toHaveBeenCalledWith('workers');

    onNavClick.mockClear();
    const link = buttonByText('Go Link');
    expect(link.dataset.navSection).toBeUndefined();
    link.click();
    expect(open).toHaveBeenCalledWith(
      'https://example.com/docs',
      '_blank',
      'noopener,noreferrer',
    );
    expect(onNavClick).not.toHaveBeenCalled();
  });

  it('收起态只留图标：无分组标题、无文字，按钮带 title', async () => {
    useExtensionStore
      .getState()
      .add('menuItems', 'p1', makeItem('home', 'My Page'));
    const onNavClick = vi.fn();

    mountNav({ collapsed: true, onNavClick });
    await settle(0);

    const group = must('[data-testid="plugin-nav-group"]');
    expect(group.textContent).not.toContain('插件');
    const item = must('[data-plugin-menu-item="p1:home"]');
    expect(item.getAttribute('title')).toBe('My Page');
    expect(item.querySelector('span.truncate')).toBeNull();
    expect(item.querySelector('svg')).not.toBeNull();

    item.click();
    expect(onNavClick).toHaveBeenCalledWith(pluginSectionId('p1', 'home'));
  });
});
