import {
  cleanup,
  mountBody,
  queryAll,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { createPluginApi } from '@/lib/plugins/api';
import { pluginEventBus } from '@/lib/plugins/event-bus';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { activate, deactivate } from './index';
import { manifest } from './manifest';

function json(body: unknown): Response {
  return Response.json(body, { status: 200 });
}

function mockFetch() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('cluster-status')) {
      return json({
        totalWorkers: 5,
        totalTeams: 2,
        totalHumans: 1,
        kubeMode: false,
      });
    }
    if (url.includes('/version')) {
      return json({ controller: '1.2.3', kubeMode: false });
    }
    if (url.includes('/workers')) {
      return json([
        { name: 'w-1', phase: 'Running' },
        { name: 'w-2', phase: 'Sleeping' },
      ]);
    }
    return new Response(null, { status: 404 });
  });
}

/** 有没有一个元素，自身文字恰好是 text（等价于 getByText 的精确匹配）。 */
function hasExactText(text: string): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
}

function bodyText(): string {
  return document.body.textContent ?? '';
}

async function waitFor(check: () => boolean, timeout = 2000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('waitFor 超时');
    await settle(10);
  }
}

describe('monitor-panel rendered components', () => {
  beforeEach(() => {
    useExtensionStore.getState().clear();
    pluginEventBus.clear();
    vi.stubGlobal('fetch', mockFetch());
    const api = createPluginApi({ manifest, trackUnregister: () => {} });
    activate(api);
  });
  afterEach(() => {
    cleanup();
    deactivate();
    vi.unstubAllGlobals();
  });

  it('renders the dashboard widget and loads cluster data via the plugin API', async () => {
    const widget = useExtensionStore.getState().widgets[0];
    if (!widget) throw new Error('widget 未注册');
    expect(widget.contribution.id).toBe('cluster-health');

    mountBody(widget.contribution.component);
    // Loading state first, then data arrives through api.dashboard.getClusterStatus.
    expect(bodyText()).toContain('加载中…');
    await waitFor(() => hasExactText('5'));
    expect(hasExactText('2')).toBe(true);
    expect(hasExactText('1')).toBe(true);
  });

  it('renders the standalone monitor page with stats and worker distribution', async () => {
    const route = useExtensionStore.getState().routes[0];
    if (!route) throw new Error('route 未注册');
    expect(route.contribution.id).toBe('monitor');

    mountBody(route.contribution.component, { pluginId: 'monitor-panel' });
    await waitFor(() => hasExactText('集群监控'));
    // Worker phase distribution comes from api.dashboard.listWorkers.
    await waitFor(() => /Running: 1/.test(bodyText()));
    expect(bodyText()).toMatch(/Sleeping: 1/);
  });
});
