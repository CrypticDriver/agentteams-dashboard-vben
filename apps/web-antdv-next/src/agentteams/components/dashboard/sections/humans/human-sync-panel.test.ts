import type { Component } from 'vue';

import { mount } from '@vue/test-utils';

import { cleanup, query, queryAll } from '@/components/ui/_shared/test-helpers';
import { agentteamsApi } from '@/lib/agentteams-api';
import { ApiError } from '@/lib/api-error';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, expect, it, vi } from 'vitest';

import HumanSyncPanel from './human-sync-panel.vue';

const wrappers: Array<{ unmount: () => void }> = [];

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.restoreAllMocks();
});

function renderPanel() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const host: Component = {
    components: { HumanSyncPanel },
    template: `<HumanSyncPanel human-name="alice" />`,
  };
  wrappers.push(
    mount(host, {
      attachTo: document.body,
      global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
    }),
  );
  return client;
}

function hasText(text: string): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
}

function hasTextMatching(pattern: RegExp): boolean {
  return pattern.test(
    query('[data-testid="human-sync-panel"]')?.textContent ?? '',
  );
}

it('renders generation, entry count and the manifest ETag', async () => {
  vi.spyOn(agentteamsApi, 'getHumanSyncStatus').mockResolvedValue({
    entries: 12,
    tombstones: 2,
    generation: 7,
    updatedAt: '2026-11-06T09:30:00Z',
    updatedBy: 'alice',
  });
  vi.spyOn(agentteamsApi, 'getHumanSyncManifest').mockResolvedValue({
    manifest: {
      version: 1,
      generation: 7,
      entries: {},
      tombstones: [],
      updatedAt: '2026-11-06T09:30:00Z',
      updatedBy: 'alice',
    },
    etag: 'W/"etag-1"',
  });

  renderPanel();

  await vi.waitFor(() => expect(hasText('代次')).toBe(true));
  expect(hasText('7')).toBe(true);
  expect(hasTextMatching(/12（墓碑 2）/)).toBe(true);
  expect(hasText('W/"etag-1"')).toBe(true);
});

it('degrades a 405 sync read to an empty state', async () => {
  vi.spyOn(agentteamsApi, 'getHumanSyncStatus').mockRejectedValue(
    new ApiError('API Error 405', 405, '/humans/alice/sync/status'),
  );
  const manifestSpy = vi.spyOn(agentteamsApi, 'getHumanSyncManifest');

  renderPanel();

  await vi.waitFor(() =>
    expect(hasTextMatching(/当前 Controller 不支持同步状态接口（405）/)).toBe(
      true,
    ),
  );
  expect(query('[role="alert"]')).toBeNull();
  expect(manifestSpy).not.toHaveBeenCalled();
});

it('shows the empty manifest state for a zero summary', async () => {
  vi.spyOn(agentteamsApi, 'getHumanSyncStatus').mockResolvedValue({
    entries: 0,
    tombstones: 0,
    generation: 0,
    updatedAt: '',
    updatedBy: '',
  });
  vi.spyOn(agentteamsApi, 'getHumanSyncManifest').mockRejectedValue(
    new ApiError('API Error 404', 404, '/humans/alice/sync/manifest'),
  );

  renderPanel();

  await vi.waitFor(() => expect(hasTextMatching(/暂无同步记录/)).toBe(true));
});
