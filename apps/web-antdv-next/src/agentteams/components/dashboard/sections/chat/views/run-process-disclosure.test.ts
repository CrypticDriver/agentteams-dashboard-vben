import type { ParsedA2uiBlock } from '@/lib/a2ui/parser';

import type { Component } from 'vue';

import { mount } from '@vue/test-utils';

import { cleanup } from '@/components/ui/_shared/test-helpers';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it } from 'vitest';

import RunProcessDisclosure from './run-process-disclosure.vue';

const wrappers: Array<{ unmount: () => void }> = [];

/** 等价于 testing-library 的 render：返回 rerender（整份 props 重传）。 */
function render(props: Record<string, unknown>) {
  const queryClient = new QueryClient();
  const wrapper = mount(RunProcessDisclosure as Component, {
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
    props,
  });
  wrappers.push(wrapper);
  return {
    rerender: (next: Record<string, unknown>) => wrapper.setProps(next),
  };
}

function normalize(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim();
}

function ownText(el: Element): string {
  return normalize(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(''),
  );
}

function queryByText(text: string): Element | null {
  return (
    [...document.body.querySelectorAll('*')].find(
      (el) => ownText(el) === text,
    ) ?? null
  );
}

function getByText(text: string): Element {
  const el = queryByText(text);
  if (!el) throw new Error(`找不到文本：${text}`);
  return el;
}

function getByTestId(id: string): HTMLElement {
  const el = document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  if (!el) throw new Error(`找不到 data-testid=${id}`);
  return el;
}

function getButtonByName(name: RegExp): HTMLElement {
  const found = [
    ...document.body.querySelectorAll<HTMLElement>('button'),
  ].filter((el) =>
    name.test(normalize(el.getAttribute('aria-label') ?? el.textContent ?? '')),
  );
  if (found.length !== 1) {
    throw new Error(`button name=${String(name)} 匹配到 ${found.length} 个`);
  }
  return found[0] as HTMLElement;
}

/** 等价于 jest-dom 的 toBeVisible：在文档里，且自身与祖先都没有被隐藏。 */
function isVisible(el: Element): boolean {
  if (!document.body.contains(el)) return false;
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse' ||
      node.hasAttribute('hidden')
    ) {
      return false;
    }
  }
  return true;
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

const thinking = (content: string): ParsedA2uiBlock[] => [
  { type: 'thinking', content },
];

describe('live process preview', () => {
  it('bounds live content and collapses when the turn finishes despite a stale tool status', async () => {
    const blocks: ParsedA2uiBlock[] = [
      {
        type: 'tool_call',
        payload: { tool_name: 'execute_shell_command', status: 'running' },
      },
    ];
    const { rerender } = render({ blocks, active: true });
    const preview = getByTestId('run-process-preview');
    expect(preview.classList.contains('max-h-60')).toBe(true);
    expect(preview.classList.contains('overflow-y-auto')).toBe(true);
    await rerender({ blocks, active: false });
    expect(getByTestId('run-process').dataset.state).toBe('closed');
    expect(queryByText('正在处理')).toBeNull();
  });

  it('resets a manual expansion on completion and lets the user reopen the history', async () => {
    const { rerender } = render({ blocks: thinking('执行中'), active: true });
    const toggle = async () => {
      getButtonByName(/^过程/).click();
      await rerender({});
    };
    await toggle();
    await toggle();
    await rerender({ blocks: thinking('已完成'), active: false });
    expect(getByTestId('run-process').dataset.state).toBe('closed');
    await toggle();
    expect(isVisible(getByText('已完成'))).toBe(true);
  });

  it('follows new content until the user scrolls up to inspect earlier steps', async () => {
    const { rerender } = render({ blocks: thinking('第一步'), active: true });
    const preview = getByTestId('run-process-preview');
    Object.defineProperties(preview, {
      scrollHeight: { configurable: true, value: 600 },
      clientHeight: { value: 240 },
    });
    await rerender({ blocks: thinking('第二步'), active: true });
    expect(preview.scrollTop).toBe(600);
    preview.scrollTop = 100;
    preview.dispatchEvent(new Event('scroll'));
    await rerender({ blocks: thinking('第三步'), active: true });
    expect(preview.scrollTop).toBe(100);
    preview.scrollTop = 360;
    preview.dispatchEvent(new Event('scroll'));
    Object.defineProperty(preview, 'scrollHeight', { value: 800 });
    await rerender({ blocks: thinking('第四步'), active: true });
    expect(preview.scrollTop).toBe(800);
  });
});
