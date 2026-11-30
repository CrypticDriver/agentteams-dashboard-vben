import { nextTick } from 'vue';

import { cleanup, mountHost, must } from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CopyButton from './copy-button.vue';

describe('CopyButton', () => {
  const writeText = vi.fn<(text: string) => Promise<void>>();

  beforeEach(() => {
    vi.useFakeTimers();
    writeText.mockReset();
    writeText.mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, 'clipboard');
    cleanup();
  });

  it('点击复制 text；成功后图标与无障碍名切到成功态，2s 后复原', async () => {
    mountHost({
      components: { CopyButton },
      template: `<CopyButton text="evt-123" class="ml-1" />`,
    });
    const button = must<HTMLButtonElement>('button');
    expect(button.getAttribute('aria-label')).toBe('复制');
    expect(button.getAttribute('title')).toBe('复制');
    expect(button.disabled).toBe(false);
    const tokens = button.className.split(' ');
    expect(tokens).toContain('h-6');
    expect(tokens).toContain('w-6');
    expect(tokens).toContain('p-0');
    expect(tokens).toContain('ml-1');
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    expect(button.querySelector('svg.text-emerald-500')).toBeNull();

    button.click();
    await vi.advanceTimersByTimeAsync(0);
    await nextTick();

    expect(writeText).toHaveBeenCalledWith('evt-123');
    expect(button.getAttribute('aria-label')).toBe('已复制');
    expect(button.getAttribute('title')).toBe('已复制');
    expect(button.querySelector('svg.text-emerald-500')).not.toBeNull();

    await vi.advanceTimersByTimeAsync(2000);
    await nextTick();
    expect(button.getAttribute('aria-label')).toBe('复制');
    expect(button.querySelector('svg.text-emerald-500')).toBeNull();
  });

  it('label / successLabel 可改；disabled 时不可点', async () => {
    mountHost({
      components: { CopyButton },
      template: `<CopyButton text="x" label="复制事件 ID" success-label="好了" disabled />`,
    });
    const button = must<HTMLButtonElement>('button');
    expect(button.getAttribute('aria-label')).toBe('复制事件 ID');
    expect(button.disabled).toBe(true);
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('写剪贴板失败：保持未复制态', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    mountHost({
      components: { CopyButton },
      template: `<CopyButton text="x" />`,
    });
    const button = must<HTMLButtonElement>('button');
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    await nextTick();
    expect(button.getAttribute('aria-label')).toBe('复制');
  });
});
