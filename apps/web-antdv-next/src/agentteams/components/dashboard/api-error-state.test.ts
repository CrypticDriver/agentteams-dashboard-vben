import type { Component } from 'vue';

import { mount } from '@vue/test-utils';

import { cleanup, must, queryAll } from '@/components/ui/_shared/test-helpers';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ApiErrorState from './api-error-state.vue';

const wrappers: Array<{ unmount: () => void }> = [];

function render(template: string, setup?: () => Record<string, unknown>) {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const host: Component = { components: { ApiErrorState }, setup, template };
  wrappers.push(
    mount(host, {
      attachTo: document.body,
      global: { plugins: [[VueQueryPlugin, { queryClient }]] },
    }),
  );
  return { invalidate };
}

function buttonByName(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (el) => el.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  useAgentTeamsStore.setState({ settingsOpen: false });
  cleanup();
});

describe('ApiErrorState', () => {
  it('缺省文案；「连接设置」打开设置；「重试」失效全部查询', () => {
    const { invalidate } = render(`<ApiErrorState />`);
    expect(must('p.text-lg').textContent).toBe(
      '未连接到 AgentTeams Controller',
    );
    expect(must('p.text-sm').textContent?.trim()).toBe(
      '无法连接到 AgentTeams Controller，请检查网络连接和 Controller 地址配置',
    );

    expect(useAgentTeamsStore.getState().settingsOpen).toBe(false);
    buttonByName('连接设置').click();
    expect(useAgentTeamsStore.getState().settingsOpen).toBe(true);

    const retry = buttonByName('重试');
    retry.click();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(retry.disabled).toBe(false);
  });

  it('传了 message 与 retry 监听：显示 message，重试只走监听', () => {
    const onRetry = vi.fn();
    const { invalidate } = render(
      `<ApiErrorState message="Controller 502" @retry="onRetry" />`,
      () => ({ onRetry }),
    );
    expect(must('p.text-sm').textContent?.trim()).toBe('Controller 502');
    buttonByName('重试').click();
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(invalidate).not.toHaveBeenCalled();
  });
});
