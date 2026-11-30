import type { HumanResponse } from '@/lib/agentteams-api';

import type { Component } from 'vue';

import { mount } from '@vue/test-utils';
import { ref } from 'vue';

import { cleanup, must, queryAll } from '@/components/ui/_shared/test-helpers';
import { agentteamsApi } from '@/lib/agentteams-api';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, expect, it, vi } from 'vitest';

import HumanDetailDialog from './human-detail-dialog.vue';

const summary: HumanResponse = {
  name: 'alice',
  displayName: 'Alice',
  phase: 'Active',
  permissionLevel: 2,
  matrixUserID: '@alice:owned.test',
  initialPassword: '',
  rooms: [],
  message: '',
};

const wrappers: Array<{ unmount: () => void }> = [];

function render(client: QueryClient, initial: HumanResponse | null) {
  const human = ref<HumanResponse | null>(initial);
  const host: Component = {
    components: { HumanDetailDialog },
    setup: () => ({ human }),
    template: `<HumanDetailDialog :human="human" />`,
  };
  wrappers.push(
    mount(host, {
      attachTo: document.body,
      global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
    }),
  );
  return human;
}

function hasText(text: string): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.restoreAllMocks();
});

it('loads the individual record when list responses omit the credential and drops it on close', async () => {
  const getHuman = vi
    .spyOn(agentteamsApi, 'getHuman')
    .mockResolvedValue({ ...summary, initialPassword: 'owned-detail-fixture' });
  const client = new QueryClient();
  const human = render(client, summary);
  await vi.waitFor(() => expect(hasText('owned-detail-fixture')).toBe(true));
  expect(getHuman).toHaveBeenCalledWith('alice');
  human.value = null;
  await vi.waitFor(() =>
    expect(
      client.getQueryData(['agentteams-human-detail', 'alice']),
    ).toBeUndefined(),
  );
  client.clear();
});

it('reports a denied detail read without exposing a credential from another request', async () => {
  vi.spyOn(agentteamsApi, 'getHuman').mockRejectedValue(new Error('forbidden'));
  const client = new QueryClient();
  render(client, summary);
  await vi.waitFor(() =>
    expect(must('[role="alert"]').textContent).toContain('详情加载失败'),
  );
  expect(hasText('owned-detail-fixture')).toBe(false);
  client.clear();
});
