import type { ToolbarButtonContribution } from '@/lib/plugins/types';

import { h } from 'vue';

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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PluginToolbarButtons from './plugin-toolbar-buttons.vue';

function mountToolbar(): void {
  mountHost({
    components: { PluginToolbarButtons, TooltipProvider },
    template: `<TooltipProvider><PluginToolbarButtons /></TooltipProvider>`,
  });
}

describe('pluginToolbarButtons', () => {
  beforeEach(() => {
    useExtensionStore.getState().clear();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders nothing when no toolbar buttons are registered', async () => {
    mountToolbar();
    await settle(0);
    expect(query('[data-testid="plugin-toolbar"]')).toBeNull();
  });

  it('renders an icon button and fires onClick', async () => {
    const onClick = vi.fn();
    const button: ToolbarButtonContribution = {
      id: 'ping',
      label: 'Ping',
      icon: 'zap',
      onClick,
    };
    useExtensionStore.getState().add('toolbarButtons', 'demo', button);

    mountToolbar();
    await settle(0);
    expect(queryAll('button')).toHaveLength(1);
    const btn = must('button');
    expect(btn.dataset.pluginToolbarButton).toBe('demo:ping');
    btn.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('renders a custom component when provided', async () => {
    const button: ToolbarButtonContribution = {
      id: 'custom',
      label: 'Custom',
      component: () => h('div', 'custom toolbar node'),
    };
    useExtensionStore.getState().add('toolbarButtons', 'demo', button);

    mountToolbar();
    await settle(0);
    expect(document.body.textContent).toContain('custom toolbar node');
    expect(query('[data-plugin-toolbar-button]')).toBeNull();
  });

  it('isolates a crashing custom component with the inline fallback', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    useExtensionStore.getState().add('toolbarButtons', 'bad', {
      id: 'boom',
      label: 'Boom',
      component: () => {
        throw new Error('toolbar exploded');
      },
    });
    useExtensionStore
      .getState()
      .add('toolbarButtons', 'good', { id: 'ok', label: 'Ok', icon: 'zap' });

    mountToolbar();
    await settle(0);
    expect(document.body.textContent).toContain('插件「bad」加载失败');
    expect(query('[data-plugin-toolbar-button="good:ok"]')).not.toBeNull();
  });
});
