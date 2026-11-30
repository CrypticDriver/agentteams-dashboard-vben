import {
  cleanup,
  mountBody,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ChatAuthBadge from './chat-auth-badge.vue';

vi.mock('./matrix-login-form.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return { default: defineComponent({ render: () => h('div') }) };
});

afterEach(cleanup);

const base = {
  onLogout: vi.fn(),
  onLoginClick: vi.fn(),
  showLoginDialog: false,
  'onUpdate:showLoginDialog': vi.fn(),
};

function accName(el: Element): string {
  return (el.getAttribute('aria-label') ?? el.textContent ?? '')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function getButton(name: string): HTMLElement {
  const matched = [...document.querySelectorAll<HTMLElement>('button')].filter(
    (el) => accName(el) === name,
  );
  if (matched.length !== 1) {
    throw new Error(`按钮「${name}」应恰有 1 个，实际 ${matched.length}`);
  }
  return matched[0] as HTMLElement;
}

/** testing-library `getByText` 的等价物：自身文本精确匹配且唯一。 */
function getByText(text: string): HTMLElement {
  const matched = [...document.body.querySelectorAll<HTMLElement>('*')].filter(
    (el) =>
      [...el.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join('')
        .replaceAll(/\s+/g, ' ')
        .trim() === text,
  );
  if (matched.length !== 1) {
    throw new Error(`文本「${text}」应恰有 1 处，实际 ${matched.length}`);
  }
  return matched[0] as HTMLElement;
}

describe('ChatAuthBadge compact', () => {
  it('shows one-line connection state, the local part and an icon-only logout', () => {
    mountBody(ChatAuthBadge, {
      ...base,
      isLoggedIn: true,
      userId: '@admin:matrix-local.test',
      compact: true,
    });

    expect(getByText('对话已连接')).not.toBeNull();
    expect(getByText('admin').getAttribute('title')).toBe('admin');
    expect(getButton('断开对话连接')).not.toBeNull();
  });

  it('logs out from the compact icon button', () => {
    const onLogout = vi.fn();
    mountBody(ChatAuthBadge, {
      ...base,
      onLogout,
      isLoggedIn: true,
      userId: '@admin:t',
      compact: true,
    });

    userClick(getButton('断开对话连接'));
    expect(onLogout).toHaveBeenCalledOnce();
  });

  it('keeps the login dialog trigger when logged out', () => {
    mountBody(ChatAuthBadge, {
      ...base,
      isLoggedIn: false,
      userId: null,
      compact: true,
    });

    expect(getButton('连接对话')).not.toBeNull();
  });
});
