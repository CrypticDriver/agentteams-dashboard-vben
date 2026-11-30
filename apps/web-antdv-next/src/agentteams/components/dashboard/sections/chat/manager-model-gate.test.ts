import { mount } from '@vue/test-utils';
import { h } from 'vue';

import { cleanup } from '@/components/ui/_shared/test-helpers';
import {
  __resetRouterBridgeForTests,
  getHash,
  setHash,
} from '@/core/router-bridge';
import { flushRouter, setupTestRouter } from '@/shell/test-router';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import ManagerModelGate from './manager-model-gate.vue';

const wrappers: Array<{ unmount: () => void }> = [];

// 原版直接读写 `window.location.hash`；这里建内存路由，用路由桥的虚拟 hash 断言。
beforeEach(async () => {
  await setupTestRouter('/');
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
  __resetRouterBridgeForTests();
});

function show(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: status === 200,
      status,
      json: async () => body,
    }),
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = mount(ManagerModelGate, {
    attachTo: document.body,
    props: { name: 'default' },
    slots: {
      default: ({ configured }: { configured: boolean }) =>
        h('button', { disabled: !configured }, '发送消息'),
    },
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  return wrapper;
}

function queryButton(name: string): HTMLButtonElement | null {
  return (
    [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (el) => (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim() === name,
    ) ?? null
  );
}

function getButton(name: string): HTMLButtonElement {
  const el = queryButton(name);
  if (!el) throw new Error(`找不到按钮：${name}`);
  return el;
}

async function waitFor<T>(read: () => T, timeout = 2000): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      return read();
    } catch (error) {
      if (Date.now() - start > timeout) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

function bodyHasText(text: RegExp): boolean {
  return text.test(document.body.textContent ?? '');
}

it('guides an unconfigured manager to model management without sending a message', async () => {
  setHash('#workbench/space');
  await flushRouter();
  expect(getHash()).toBe('#workbench/space');
  show(200, { configured: false });
  const configure = await waitFor(() => getButton('配置模型'));
  configure.click();
  expect(getButton('发送消息').disabled).toBe(true);
  await flushRouter();
  expect(getHash()).toContain('console/resources/models?manager=default');
  expect(getHash()).toContain('returnTo=workbench%2Fspace');
});

it('allows conversation immediately when environment configuration already exists', async () => {
  show(200, { configured: true });
  await waitFor(() => expect(getButton('发送消息').disabled).toBe(false));
  expect(queryButton('配置模型')).toBeNull();
});

it('does not misreport a gateway lookup failure as missing credentials', async () => {
  show(502, {});
  await waitFor(() => expect(bodyHasText(/暂时无法检查模型配置/)).toBe(true));
  expect(queryButton('配置模型')).toBeNull();
});

it('keeps conversation available for members without model management access', async () => {
  show(403, {});
  await waitFor(() => expect(getButton('发送消息').disabled).toBe(false));
  expect(queryButton('配置模型')).toBeNull();
  expect(bodyHasText(/暂时无法检查模型配置/)).toBe(false);
});
