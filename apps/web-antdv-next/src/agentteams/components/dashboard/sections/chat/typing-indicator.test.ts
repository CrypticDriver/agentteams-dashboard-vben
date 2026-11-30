import { cleanup, mountBody, must } from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import TypingIndicator from './typing-indicator.vue';

afterEach(cleanup);

function textOf(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function getByText(text: string): Element {
  const found = [...document.body.querySelectorAll('*')].filter(
    (el) => ownText(el) === text,
  );
  if (found.length !== 1) {
    throw new Error(`文本 ${text} 匹配到 ${found.length} 个`);
  }
  return found[0] as Element;
}

function getByTitle(title: string): Element {
  const found = [...document.body.querySelectorAll('[title]')].filter(
    (el) => el.getAttribute('title') === title,
  );
  if (found.length !== 1) {
    throw new Error(`title ${title} 匹配到 ${found.length} 个`);
  }
  return found[0] as Element;
}

describe('typing status', () => {
  it('keeps an empty status slot without inventing an active sender', async () => {
    const wrapper = mountBody(TypingIndicator, { users: [] });
    const slot = must('[role="status"]');
    expect(textOf(slot)).toMatch(/^$/);
    await wrapper.setProps({
      users: [{ userId: '@manager:test', displayName: 'Manager' }],
    });
    expect(must('[role="status"]')).toBe(slot);
    expect(textOf(slot)).toContain('Manager 正在输入');
  });

  it.each([
    [['Manager'], 'Manager 正在输入'],
    [['Manager', 'Leader'], 'Manager 和 Leader 正在输入'],
    [['Manager', 'Leader', 'Worker'], 'Manager 等 3 人正在输入'],
  ])('announces the actual senders: %s', (names, text) => {
    mountBody(TypingIndicator, {
      users: names.map((displayName) => ({
        userId: `@${displayName}:test`,
        displayName,
      })),
    });
    expect(textOf(must('[role="status"]'))).toContain(text);
    expect(textOf(getByTitle(text))).toContain(text);
    expect(
      document.body.contains(
        getByText(names.length > 2 ? '等 3 人正在输入' : '正在输入'),
      ),
    ).toBe(true);
  });
});
