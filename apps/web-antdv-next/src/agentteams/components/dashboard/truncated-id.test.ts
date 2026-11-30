import {
  cleanup,
  mountHost,
  must,
  query,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import TruncatedId from './truncated-id.vue';

afterEach(cleanup);

function hover(el: Element): void {
  for (const type of ['pointerenter', 'mouseenter', 'mouseover']) {
    el.dispatchEvent(new MouseEvent(type, { bubbles: type === 'mouseover' }));
  }
}

function render(value: string): HTMLElement {
  mountHost({
    components: { TruncatedId },
    setup: () => ({ value }),
    template: `<div data-testid="host"><TruncatedId :value="value" label="Room ID" /></div>`,
  });
  return must('[data-testid="host"]');
}

describe('TruncatedId', () => {
  it('空值或 "-"：只显示占位横线，没有复制按钮', () => {
    const empty = render('');
    expect(empty.textContent?.trim()).toBe('-');
    expect(empty.querySelector('button')).toBeNull();
    expect(empty.querySelector('span')?.className).toBe(
      'text-xs text-muted-foreground',
    );
    cleanup();

    const dash = render('-');
    expect(dash.textContent?.trim()).toBe('-');
    expect(dash.querySelector('button')).toBeNull();
  });

  it('不超过 16 个字符：原样显示', () => {
    const host = render('1234567890abcdef');
    expect(host.querySelector('span.font-mono')?.textContent?.trim()).toBe(
      '1234567890abcdef',
    );
  });

  it('超过 16 个字符：前 8 + ... + 后 4；提示里是完整值；带复制按钮', async () => {
    const value = '!abcdefghijklmnopqrstuvwxyz:matrix.local';
    const host = render(value);
    await settle(0);
    const text = must('span.font-mono');
    expect(text.textContent?.trim()).toBe('!abcdefg...ocal');
    expect(text.dataset.slot).toBe('tooltip-trigger');
    expect(host.querySelector('button')?.getAttribute('aria-label')).toBe(
      '复制',
    );
    expect(query('[role="tooltip"]')).toBeNull();

    hover(text);
    await settle(60);
    const paragraphs = [...must('[role="tooltip"]').querySelectorAll('p')];
    expect(paragraphs[0]?.textContent).toBe(value);
    expect(paragraphs[1]?.textContent?.trim()).toBe(
      '点击复制按钮复制完整 Room ID',
    );
  });
});
