import { mount } from '@vue/test-utils';

import { cleanup, settle } from '@/components/ui/_shared/test-helpers';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WelcomeSteps from './welcome-steps.vue';

const wrappers: Array<{ unmount: () => void }> = [];

function renderWithClient(props: { visible: boolean }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = mount(WelcomeSteps, {
    attachTo: document.body,
    props,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  // 等价于 testing-library 的 container：test-utils 建的挂载点（div[data-v-app]）。
  const container = wrapper.element.parentElement as HTMLElement;
  return { container, unmount: () => wrapper.unmount() };
}

// —— testing-library 等价查询 ——

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function queryAllByText(text: RegExp | string): HTMLElement[] {
  return [...document.body.querySelectorAll<HTMLElement>('*')].filter((el) => {
    const own = ownText(el);
    if (own === '') return false;
    return typeof text === 'string' ? own === text : text.test(own);
  });
}

function queryByText(text: RegExp | string): HTMLElement | null {
  return queryAllByText(text)[0] ?? null;
}

function getByText(text: RegExp | string): HTMLElement {
  const el = queryByText(text);
  if (!el) throw new Error(`找不到文本：${String(text)}`);
  return el;
}

function getByLabelText(label: string): HTMLElement {
  const el = [
    ...document.body.querySelectorAll<HTMLElement>('[aria-label]'),
  ].find((node) => node.getAttribute('aria-label') === label);
  if (!el) throw new Error(`找不到 aria-label：${label}`);
  return el;
}

describe('WelcomeSteps: 三步引导与示例闭环 (C-7)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    while (wrappers.length > 0) wrappers.pop()?.unmount();
    cleanup();
  });

  it('visible 为 true 时渲染三步引导与离线体验按钮', () => {
    renderWithClient({ visible: true });

    expect(getByText('三步跑通第一个闭环')).toBeTruthy();
    expect(getByText('① 打开协作空间')).toBeTruthy();
    expect(getByText('② 挑一个模板循环')).toBeTruthy();
    expect(getByText('③ 发第一条任务消息')).toBeTruthy();
    expect(getByText('离线体验示例闭环 (免后端)')).toBeTruthy();
  });

  it('允许独立勾选步骤完成态，并持久化到本地存储', async () => {
    renderWithClient({ visible: true });

    const step1CheckBtn = getByLabelText('标记第 1 步为已完成');
    step1CheckBtn.click();
    await settle();

    // 步骤 1 应显示已完成标识
    expect(getByText('已完成')).toBeTruthy();
    expect(getByText('再次前往')).toBeTruthy();
    // 标题里的「持久化到本地存储」：原版只在标题里说、没有断言，这里补上读回。
    expect(
      JSON.parse(
        localStorage.getItem('agentteams-welcome-steps-done_progress') ?? '{}',
      ),
    ).toEqual({ 0: true });

    // 再次点击取消勾选
    const step1UncheckBtn = getByLabelText('标记第 1 步为未完成');
    step1UncheckBtn.click();
    await settle();
    expect(queryByText('已完成')).toBeNull();
  });

  it('点击跳过按钮后持久化 dismissed 状态', async () => {
    const { unmount } = renderWithClient({ visible: true });

    const skipBtn = getByText('跳过（不再显示）');
    skipBtn.click();
    await settle();

    unmount();
    wrappers.length = 0;
    cleanup();
    const { container } = renderWithClient({ visible: true });
    // toBeEmptyDOMElement：没有元素子节点、没有文本（注释节点不算）。
    expect(container.children).toHaveLength(0);
    expect(container.textContent).toBe('');
  });

  it('打开离线示例空间全闭环对话框，完成演练可一键打勾全部步骤', async () => {
    renderWithClient({ visible: true });

    const demoBtn = getByText('离线体验示例闭环 (免后端)');
    demoBtn.click();
    await settle();

    // 对话框应弹出并展示三张核心卡片标题
    expect(getByText('示例空间 · 离线全闭环演练')).toBeTruthy();
    expect(getByText(/① 任务流转（接力卡 Workflow Card）/)).toBeTruthy();
    expect(
      getByText(/② 质量与安全门禁（审查报告卡 Review Report）/),
    ).toBeTruthy();
    expect(
      getByText(/③ 人机回路（人工介入确认卡 HITL Intervention）/),
    ).toBeTruthy();

    // 点击完成演练
    const finishBtn = getByText('完成演练并打勾所有步骤');
    finishBtn.click();
    await settle();

    // 退出对话框后所有 3 步均应标记为已完成
    expect(getByText('（已全部完成，棒！）')).toBeTruthy();
    expect(queryAllByText('已完成')).toHaveLength(3);
  });
});
