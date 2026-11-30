import type { Component } from 'vue';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  must,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import {
  __resetRouterBridgeForTests,
  getHash,
  setHash,
} from '@/core/router-bridge';
import { configureManagerModel } from '@/lib/configure-manager-model';
import { flushRouter, setupTestRouter } from '@/shell/test-router';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import ManagerModelSetup from './manager-model-setup.vue';

vi.mock('@/hooks/use-model-selection', async () => {
  const { computed } = await import('vue');
  return { useModelSelection: () => ({ options: computed(() => []) }) };
});
vi.mock('@/lib/configure-manager-model', () => ({
  configureManagerModel: vi.fn(),
}));

const wrappers: Array<{ unmount: () => void }> = [];

beforeEach(async () => {
  await setupTestRouter('/');
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.clearAllMocks();
  __resetRouterBridgeForTests();
});

// 原版读写 window.location.hash；这里是路由桥的虚拟 hash（取值与原版一致）。
async function render(hash: string, client = new QueryClient()) {
  setHash(hash);
  await flushRouter();
  wrappers.push(
    mount(ManagerModelSetup as Component, {
      attachTo: document.body,
      global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
    }),
  );
  await settle();
  return client;
}

function saveButton(): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (item) => item.textContent?.trim() === '保存并开始对话',
  );
  if (!found) throw new Error('找不到「保存并开始对话」');
  return found;
}

it('saves the first API key and returns to the originating conversation after validation', async () => {
  const client = await render(
    '#console/resources/models?manager=default&returnTo=workbench%2Fspace',
  );
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  expect(
    queryAll<HTMLLabelElement>('label').find(
      (item) => item.textContent?.trim() === 'API Key',
    )?.htmlFor,
  ).toBe('setup-api-key');
  typeInto(must<HTMLInputElement>('#setup-api-key'), 'synthetic-key');
  await settle();
  userClick(saveButton());
  await vi.waitFor(() =>
    expect(configureManagerModel).toHaveBeenCalledWith(
      'default',
      {
        model: 'qwen3.6-plus',
        baseUrl:
          'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
        apiKey: 'synthetic-key',
      },
      expect.any(Function),
    ),
  );
  await vi.waitFor(() => expect(getHash()).toBe('#workbench/space'));
  // 保存后让依赖模型配置的数据重新读取（原版 submit 里的四个 invalidate）。
  expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
    ['manager-model-status', 'default'],
    ['agentteams-managers'],
    ['agentteams-models'],
    ['agentteams-ai-routes'],
  ]);
});

it('keeps the form open and reports validation failure', async () => {
  vi.mocked(configureManagerModel).mockRejectedValueOnce(
    new Error('API Key 无效'),
  );
  await render('#console/resources/models?manager=default');
  typeInto(must<HTMLInputElement>('#setup-api-key'), 'invalid-key');
  await settle();
  userClick(saveButton());
  await vi.waitFor(() =>
    expect(must('[role="alert"]').textContent?.trim()).toBe('API Key 无效'),
  );
  expect(getHash()).toContain('console/resources/models');
  expect(must<HTMLInputElement>('#setup-api-key').value).toBe('invalid-key');
});

it('renders nothing when the page is opened without ?manager=', async () => {
  await render('#console/resources/models');
  expect(document.querySelector('#setup-provider')).toBeNull();
});

it('falls back to the chat section when returnTo is absent', async () => {
  await render('#console/resources/models?manager=default');
  const back = queryAll<HTMLButtonElement>('button').find(
    (item) => item.textContent?.trim() === '返回对话',
  );
  if (!back) throw new Error('找不到「返回对话」');
  userClick(back);
  await flushRouter();
  expect(getHash()).toBe('#workbench/space');
});
