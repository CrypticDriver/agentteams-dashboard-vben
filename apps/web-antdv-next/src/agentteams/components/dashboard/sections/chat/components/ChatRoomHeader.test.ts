import { mount } from '@vue/test-utils';
import { h } from 'vue';

import { cleanup } from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ChatRoomHeader from './ChatRoomHeader.vue';

afterEach(cleanup);

function render(
  props: Record<string, unknown>,
  slots: Record<string, () => unknown> = {},
) {
  return mount(ChatRoomHeader, {
    attachTo: document.body,
    props: {
      roomName: '',
      sessionDot: { state: 'idle', runningOnly: false },
      memberCount: 0,
      threadCount: 0,
      activePanel: null,
      ...props,
    },
    slots,
  });
}

/** 无障碍名：aria-label 优先，否则是文本内容（同 testing-library 的 name 匹配）。 */
function accessibleName(el: Element): string {
  return (
    el.getAttribute('aria-label') ??
    (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim()
  );
}

function queryAllByRole(
  role: 'button' | 'heading',
  name: RegExp | string,
): HTMLElement[] {
  const selector = role === 'button' ? 'button' : 'h1, h2, h3, h4, h5, h6';
  return [...document.body.querySelectorAll<HTMLElement>(selector)].filter(
    (el) => {
      const actual = accessibleName(el);
      return typeof name === 'string' ? actual === name : name.test(actual);
    },
  );
}

function queryByRole(
  role: 'button' | 'heading',
  name: RegExp | string,
): HTMLElement | null {
  const matched = queryAllByRole(role, name);
  if (matched.length > 1) {
    throw new Error(
      `${role} ${String(name)} 应至多 1 个，实际 ${matched.length}`,
    );
  }
  return matched[0] ?? null;
}

function getByRole(
  role: 'button' | 'heading',
  name: RegExp | string,
): HTMLElement {
  const el = queryByRole(role, name);
  if (!el) throw new Error(`找不到 ${role} ${String(name)}`);
  return el;
}

describe('assistant context controls', () => {
  it('keeps the compact assistant header clear of context chips', () => {
    render(
      {
        compact: true,
        agentRole: 'operations',
        roomName: '平台助手',
        sessionDot: { state: 'idle', runningOnly: false },
        memberCount: 2,
        threadCount: 0,
        activePanel: null,
        onTogglePanel: vi.fn(),
      },
      { headerActions: () => h('button', '待我处理 · 2') },
    );
    expect(document.body.contains(getByRole('heading', '平台助手'))).toBe(true);
    expect(queryByRole('button', '显示成员')).toBeNull();
    expect(queryByRole('button', '显示任务')).toBeNull();
    expect(queryByRole('button', /空间概览/)).toBeNull();
    expect(document.body.contains(getByRole('button', '待我处理 · 2'))).toBe(
      true,
    );
  });

  it('uses the conversation switcher as the sole title with a list entry in the same header', () => {
    render(
      {
        compact: true,
        roomName: '平台助手',
        sessionDot: { state: 'idle', runningOnly: false },
        memberCount: 2,
        threadCount: 0,
        activePanel: null,
        onTogglePanel: vi.fn(),
      },
      {
        headerTitle: () => h('button', '切换会话'),
        headerLeading: () => h('button', '打开空间列表'),
      },
    );
    expect(queryByRole('heading', '平台助手')).toBeNull();
    expect(document.body.contains(getByRole('button', '切换会话'))).toBe(true);
    expect(document.body.contains(getByRole('button', '打开空间列表'))).toBe(
      true,
    );
  });

  it('names counted controls by their purpose and opens the corresponding panel', () => {
    const onTogglePanel = vi.fn();
    render({
      roomName: '设计团队助手',
      sessionDot: { state: 'idle', runningOnly: false },
      memberCount: 2,
      threadCount: 7,
      activePanel: null,
      onTogglePanel,
    });
    getByRole('button', '显示成员').click();
    expect(onTogglePanel).toHaveBeenLastCalledWith('members');
    getByRole('button', '显示话题').click();
    expect(onTogglePanel).toHaveBeenLastCalledWith('thread');
  });

  it('announces the active panel and supports closing it', () => {
    const onTogglePanel = vi.fn();
    render({
      roomName: '平台助手',
      sessionDot: { state: 'idle', runningOnly: false },
      memberCount: 2,
      threadCount: 0,
      activePanel: 'members',
      onTogglePanel,
    });
    const members = getByRole('button', '隐藏成员');
    expect(members.getAttribute('aria-pressed')).toBe('true');
    members.click();
    expect(onTogglePanel).toHaveBeenCalledWith('members');
  });
});
