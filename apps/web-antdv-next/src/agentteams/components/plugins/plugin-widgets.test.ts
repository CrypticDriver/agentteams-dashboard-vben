import type { WidgetContribution } from '@/lib/plugins/types';

import { h } from 'vue';

import {
  cleanup,
  mountBody,
  must,
  query,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { usePluginRegistry } from '@/lib/plugins/registry';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PluginWidgetsGrid from './plugin-widgets.vue';

function makeWidget(id: string, label: string): WidgetContribution {
  const component = () => h('div', { 'data-widget': id }, label);
  return { id, title: label, component, size: 'md' };
}

const ThrowingWidget: WidgetContribution['component'] = () => {
  throw new Error('widget crashed');
};

describe('pluginWidgetsGrid', () => {
  beforeEach(() => {
    useExtensionStore.getState().clear();
    usePluginRegistry.setState({
      records: {},
      installedUrls: [],
      disabledIds: [],
      ready: true,
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders nothing when no widgets are registered', async () => {
    mountBody(PluginWidgetsGrid);
    await settle(0);
    expect(query('[data-testid="plugin-widgets"]')).toBeNull();
  });

  it('renders widgets from multiple plugins', async () => {
    useExtensionStore
      .getState()
      .add('widgets', 'plugin-a', makeWidget('w1', 'Widget One'));
    useExtensionStore
      .getState()
      .add('widgets', 'plugin-b', makeWidget('w2', 'Widget Two'));

    mountBody(PluginWidgetsGrid);
    await settle(0);

    expect(must('[data-widget="w1"]').textContent).toBe('Widget One');
    expect(must('[data-widget="w2"]').textContent).toBe('Widget Two');
  });

  it('isolates a crashing widget with the error boundary', async () => {
    useExtensionStore
      .getState()
      .add('widgets', 'good', makeWidget('ok', 'Healthy Widget'));
    useExtensionStore.getState().add('widgets', 'bad', {
      id: 'bad-w',
      title: 'Bad',
      component: ThrowingWidget,
    });

    mountBody(PluginWidgetsGrid);
    await settle(0);

    // The healthy widget still renders; the bad one shows its error card.
    expect(must('[data-widget="ok"]').textContent).toBe('Healthy Widget');
    expect(must('[data-plugin-error="bad"]').textContent).toMatch(
      /widget crashed/,
    );
  });

  it('lg 尺寸的组件占满整行，其余不加跨列类', async () => {
    useExtensionStore
      .getState()
      .add('widgets', 'p', { ...makeWidget('wide', 'Wide'), size: 'lg' });
    useExtensionStore.getState().add('widgets', 'p', makeWidget('mid', 'Mid'));

    mountBody(PluginWidgetsGrid);
    await settle(0);

    expect(must('[data-widget="wide"]').parentElement?.className).toBe(
      'md:col-span-2 xl:col-span-3',
    );
    expect(must('[data-widget="mid"]').parentElement?.className).toBe('');
  });
});
