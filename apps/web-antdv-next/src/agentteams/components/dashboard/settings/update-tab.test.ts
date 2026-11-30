import type { UpdateCheckState } from '@/hooks/use-update-check';

import type { ShallowRef } from 'vue';

import {
  cleanup,
  mountBody,
  must,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import * as updateCheckModule from '@/hooks/use-update-check';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import UpdateTab from './update-tab.vue';

/**
 * 原版没有 update-tab 的单测（检查 / 热更新的流程在 `use-update-check` 的单测里）。
 * 这里补的是 tab 自己的部分：每个阶段显示什么、按钮接到哪个动作、热更新按钮只给 L1。
 */

vi.mock('@/hooks/use-update-check', async () => {
  const { shallowRef } = await import('vue');
  const state = shallowRef<unknown>({ phase: 'idle' });
  const actions = {
    applyUpdate: vi.fn(),
    check: vi.fn(),
    updateContainer: vi.fn(),
  };
  return {
    __actions: actions,
    __state: state,
    useUpdateCheck: () => ({
      ...actions,
      pageBuildId: 'abcdef0123456789-tail-not-shown',
      pageBuiltAt: '2026-01-02T03:04:05.000Z',
      pageVersion: '1.4.1',
      state,
    }),
  };
});

const mocked = updateCheckModule as unknown as {
  __actions: Record<
    'applyUpdate' | 'check' | 'updateContainer',
    ReturnType<typeof vi.fn>
  >;
  __state: ShallowRef<UpdateCheckState>;
};
const state = mocked.__state;
const actions = mocked.__actions;

const text = () =>
  (document.body.textContent ?? '').replaceAll(/\s+/g, ' ').trim();

function buttons(): string[] {
  return queryAll('button').map((b) => (b.textContent ?? '').trim());
}

function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (b) => (b.textContent ?? '').trim() === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

async function show(next: UpdateCheckState): Promise<void> {
  state.value = next;
  await settle(0);
}

beforeEach(() => {
  state.value = { phase: 'idle' };
  useAgentTeamsStore.setState({ userLevel: 3 });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('显示页面自己的版本、构建号（前 16 位）与构建时间', () => {
  mountBody(UpdateTab);
  expect(text()).toContain('当前版本');
  expect(text()).toContain('v1.4.1');
  expect(text()).toContain('abcdef0123456789');
  expect(text()).not.toContain('abcdef0123456789-');
  expect(text()).toContain(
    `构建于 ${new Date('2026-01-02T03:04:05.000Z').toLocaleString('zh-CN')}`,
  );
  // 空闲时只有「检查更新」。
  expect(buttons()).toEqual(['检查更新']);
});

it('检查更新：点击触发检查；检查中按钮禁用并转圈', async () => {
  mountBody(UpdateTab);
  userClick(button('检查更新'));
  expect(actions.check).toHaveBeenCalledTimes(1);

  await show({ phase: 'checking' });
  expect(button('检查更新').disabled).toBe(true);
  expect(button('检查更新').querySelector('.animate-spin')).not.toBeNull();

  await show({ phase: 'uptodate' });
  expect(button('检查更新').disabled).toBe(false);
  expect(button('检查更新').querySelector('.animate-spin')).toBeNull();
  expect(text()).toContain('已是最新版本');
});

it('页面落后于服务器：提示刷新追平，「立即更新」接到 applyUpdate', async () => {
  mountBody(UpdateTab);
  await show({
    builtAt: '2026-02-03T04:05:06.000Z',
    phase: 'update-available',
    serverBuildId: 'fedcba9876543210-tail-not-shown',
    serverVersion: '1.4.2',
  });
  expect(text()).toContain('发现新版本 v1.4.2，页面需要刷新追平');
  expect(text()).toContain(
    `服务器构建号：fedcba9876543210 · ${new Date('2026-02-03T04:05:06.000Z').toLocaleString('zh-CN')}`,
  );
  expect(text()).not.toContain('fedcba9876543210-');
  userClick(button('立即更新'));
  expect(actions.applyUpdate).toHaveBeenCalledTimes(1);
  expect(actions.updateContainer).not.toHaveBeenCalled();

  // 服务器没报版本号 / 构建时间：对应片段不出现。
  await show({
    builtAt: null,
    phase: 'update-available',
    serverBuildId: 'fedcba9876543210',
    serverVersion: '',
  });
  expect(text()).toContain('发现新版本，页面需要刷新追平');
  expect(text()).toContain('服务器构建号：fedcba9876543210');
  expect(text()).not.toContain('·');
});

it('上游有新版本：L1 可点「热更新」，其他人只看到联系管理员的提示', async () => {
  mountBody(UpdateTab);
  await show({ latestVersion: 'v1.5.0', phase: 'upstream-available' });
  expect(text()).toContain('上游有新版本 v1.5.0');
  expect(text()).toContain(
    '可一键热更新：应用内下载最新构建并自动重启（约 1-3 分钟，期间页面会自动等待并刷新）。',
  );
  userClick(button('热更新'));
  expect(actions.updateContainer).toHaveBeenCalledTimes(1);

  useAgentTeamsStore.setState({ userLevel: 2 });
  await settle(0);
  expect(text()).toContain(
    '当前页面与服务器构建一致；请联系管理员（L1）触发热更新。',
  );
  expect(buttons()).toEqual(['检查更新']);
});

it('热更新进行中与出错时的提示', async () => {
  mountBody(UpdateTab);
  await show({ baselineServerVersion: '1.4.1', phase: 'updating' });
  expect(text()).toContain('正在应用热更新，请勿关闭页面');
  expect(text()).toContain(
    '下载补丁包并热替换应用文件，随后服务自动重启（最长约 5 分钟）；完成后页面将自动刷新进入新版本。',
  );
  expect(buttons()).toEqual(['检查更新']);

  await show({ message: '检查更新失败，请稍后重试', phase: 'error' });
  expect(text()).not.toContain('正在应用热更新');
  expect(must('p.text-destructive').textContent?.trim()).toBe(
    '检查更新失败，请稍后重试',
  );
});
