import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import {
  cleanup,
  mountHost,
  query,
  queryAll,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SectionErrorBoundary from './section-error-boundary.vue';

function Boom(props: { error: Error }): never {
  throw props.error;
}

class ChunkLoadErrorShaped extends Error {
  override name = 'ChunkLoadError';
}

function hasText(text: string): boolean {
  return queryAll('p').some((el) => el.textContent?.trim() === text);
}

function stubReload(): ReturnType<typeof vi.fn> {
  const reload = vi.fn();
  Object.defineProperty(window, 'location', {
    writable: true,
    value: { ...window.location, reload },
  });
  return reload;
}

describe('SectionErrorBoundary chunk self-heal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.sessionStorage.clear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.sessionStorage.clear();
    cleanup();
  });

  it('schedules exactly one reload for a chunk failure (session-first)', () => {
    const reload = stubReload();

    mountHost({
      components: { Boom, SectionErrorBoundary },
      setup: () => ({
        error: new Error('Failed to fetch dynamically imported module'),
      }),
      template: `
        <SectionErrorBoundary section-name="任务看板">
          <Boom :error="error" />
        </SectionErrorBoundary>`,
    });

    expect(window.sessionStorage.getItem('agentteams-chunk-heal')).toBe('1');
    expect(reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1500);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('stays on the error card when this session already self-healed', () => {
    window.sessionStorage.setItem('agentteams-chunk-heal', '1');
    const reload = stubReload();

    mountHost({
      components: { Boom, SectionErrorBoundary },
      setup: () => ({ error: new ChunkLoadErrorShaped() }),
      template: `
        <SectionErrorBoundary>
          <Boom :error="error" />
        </SectionErrorBoundary>`,
    });

    vi.advanceTimersByTime(5000);
    expect(reload).not.toHaveBeenCalled();
  });

  it('keeps the plain error card for non-chunk errors', async () => {
    const reload = stubReload();

    mountHost({
      components: { Boom, SectionErrorBoundary },
      setup: () => ({
        error: new TypeError('Cannot read properties of undefined'),
      }),
      template: `
        <SectionErrorBoundary section-name="任务看板">
          <Boom :error="error" />
        </SectionErrorBoundary>`,
    });
    await nextTick();

    expect(hasText('该模块遇到了问题')).toBe(true);
    expect(hasText('"任务看板" 渲染时发生错误')).toBe(true);
    expect(hasText('Cannot read properties of undefined')).toBe(true);
    expect(window.sessionStorage.getItem('agentteams-chunk-heal')).toBeNull();
    vi.advanceTimersByTime(5000);
    expect(reload).not.toHaveBeenCalled();
  });

  it('重试：清掉错误并重新挂载子树', async () => {
    let attempts = 0;
    function Flaky() {
      attempts += 1;
      if (attempts === 1) throw new Error('first render fails');
      return 'recovered';
    }

    mountHost({
      components: { Flaky, SectionErrorBoundary },
      template: `
        <SectionErrorBoundary>
          <div data-testid="child"><Flaky /></div>
        </SectionErrorBoundary>`,
    });
    await nextTick();

    expect(hasText('该模块遇到了问题')).toBe(true);
    expect(hasText('渲染时发生错误')).toBe(true);
    expect(query('[data-testid="child"]')).toBeNull();

    queryAll('button')
      .find((el) => el.textContent?.trim() === '重试')
      ?.click();
    await nextTick();

    expect(hasText('该模块遇到了问题')).toBe(false);
    expect(query('[data-testid="child"]')?.textContent).toBe('recovered');
    expect(attempts).toBe(2);
  });

  it('事件处理函数里抛的错误不归边界管（与 React 错误边界一致）', async () => {
    const errorHandler = vi.fn();
    const wrapper = mount(
      {
        components: { SectionErrorBoundary },
        setup: () => ({
          fail: () => {
            throw new Error('handler failed');
          },
        }),
        template: `
          <SectionErrorBoundary>
            <button data-testid="fail" @click="fail">fail</button>
          </SectionErrorBoundary>`,
      },
      { attachTo: document.body, global: { config: { errorHandler } } },
    );

    query('[data-testid="fail"]')?.click();
    await nextTick();

    expect(errorHandler).toHaveBeenCalledTimes(1);
    expect(hasText('该模块遇到了问题')).toBe(false);
    expect(query('[data-testid="fail"]')).not.toBeNull();
    wrapper.unmount();
  });
});
