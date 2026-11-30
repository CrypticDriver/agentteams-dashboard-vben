import { mount } from '@vue/test-utils';

import { cleanup } from '@/components/ui/_shared/test-helpers';
import { afterEach, expect, it, vi } from 'vitest';

import RoomContextTabs from './RoomContextTabs.vue';

afterEach(cleanup);

function render(props: Record<string, unknown>) {
  return mount(RoomContextTabs, {
    attachTo: document.body,
    props: { activeTab: null, ...props },
  });
}

/** 无障碍名：aria-label 优先，否则是文本内容（同 testing-library 的 name 匹配）。 */
function accessibleName(el: Element): string {
  return (
    el.getAttribute('aria-label') ??
    (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim()
  );
}

function queryButton(name: RegExp | string): HTMLElement | null {
  const matched = [
    ...document.body.querySelectorAll<HTMLElement>('button'),
  ].filter((el) => {
    const actual = accessibleName(el);
    return typeof name === 'string' ? actual === name : name.test(actual);
  });
  if (matched.length > 1) {
    throw new Error(
      `button ${String(name)} 应至多 1 个，实际 ${matched.length}`,
    );
  }
  return matched[0] ?? null;
}

function getButton(name: RegExp | string): HTMLElement {
  const el = queryButton(name);
  if (!el) throw new Error(`找不到 button ${String(name)}`);
  return el;
}

it('keeps notes and counted context entries together on the right', () => {
  const change = vi.fn();
  render({ activeTab: null, memberCount: 2, onTabChange: change });
  expect(queryButton('任务便签')).toBeNull();
  expect(queryButton('概览')).toBeNull();
  getButton('成员 2').click();
  expect(change).toHaveBeenCalledWith('members');
  getButton('文件').click();
  expect(change).toHaveBeenCalledWith('files');
});

it('keeps icon shortcuts accessible when the right sidebar is collapsed', () => {
  const change = vi.fn();
  render({ vertical: true, activeTab: null, onTabChange: change });
  getButton('话题').click();
  expect(change).toHaveBeenCalledWith('thread');
});

it('hides members for assistants while retaining task, file and topic entries', () => {
  render({ activeTab: null, showMembers: false, onTabChange: vi.fn() });
  expect(queryButton(/成员/)).toBeNull();
  for (const name of ['任务', '文件', '话题']) {
    expect(document.body.contains(getButton(name))).toBe(true);
  }
});
