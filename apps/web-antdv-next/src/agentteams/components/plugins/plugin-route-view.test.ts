import type { RouteContribution } from '@/lib/plugins/types';

import { h } from 'vue';

import {
  cleanup,
  mountBody,
  query,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { pluginSectionId } from '@/lib/plugins/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PluginRouteView from './plugin-route-view.vue';

function makeRoute(id: string, title: string, text: string): RouteContribution {
  return { id, title, component: () => h('div', text) };
}

function bodyText(): string {
  return document.body.textContent ?? '';
}

describe('pluginRouteView', () => {
  beforeEach(() => {
    useExtensionStore.getState().clear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders the registered plugin page', async () => {
    useExtensionStore
      .getState()
      .add('routes', 'demo', makeRoute('home', 'Home', 'page body'));
    mountBody(PluginRouteView, { sectionId: pluginSectionId('demo', 'home') });
    await settle(0);
    expect(query('h1')?.textContent).toBe('Home');
    expect(bodyText()).toContain('page body');
  });

  it('passes the plugin id to the page component', async () => {
    const seen: unknown[] = [];
    const page: RouteContribution = {
      id: 'home',
      title: 'Home',
      component: (props: { pluginId: string }) => {
        seen.push(props.pluginId);
        return h('div', `page of ${props.pluginId}`);
      },
    };
    useExtensionStore.getState().add('routes', 'demo', page);
    mountBody(PluginRouteView, { sectionId: pluginSectionId('demo', 'home') });
    await settle(0);
    expect(seen).toEqual(['demo']);
    expect(bodyText()).toContain('page of demo');
  });

  it('shows a missing-page fallback for an invalid section id', async () => {
    mountBody(PluginRouteView, { sectionId: 'not-a-plugin-section' });
    await settle(0);
    expect(bodyText()).toMatch(/无效的插件页面地址/);
  });

  it('shows a missing-page fallback when the route is not registered', async () => {
    mountBody(PluginRouteView, { sectionId: pluginSectionId('ghost', 'nope') });
    await settle(0);
    expect(bodyText()).toMatch(/插件页面不存在或插件未启用/);
    expect(query('p')?.textContent).toBe(
      '插件页面不存在或插件未启用（ghost/nope）',
    );
  });

  it('isolates a crashing page behind the error boundary', async () => {
    const bad: RouteContribution = {
      id: 'crash',
      title: 'Crash',
      component: () => {
        throw new Error('page exploded');
      },
    };
    useExtensionStore.getState().add('routes', 'demo', bad);
    mountBody(PluginRouteView, { sectionId: pluginSectionId('demo', 'crash') });
    await settle(0);
    expect(bodyText()).toMatch(/page exploded/);
    // 页面标题仍在，只有插件内容换成了失败卡片。
    expect(query('h1')?.textContent).toBe('Crash');
    expect(query('[data-plugin-error="demo"]')).not.toBeNull();
  });

  it('不传 sectionId、也没有路由上下文时按无效地址处理', async () => {
    mountBody(PluginRouteView);
    await settle(0);
    expect(bodyText()).toMatch(/无效的插件页面地址/);
  });
});
