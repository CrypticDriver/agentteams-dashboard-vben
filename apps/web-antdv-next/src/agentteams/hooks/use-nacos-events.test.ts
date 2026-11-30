import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, renderComposable } from './test-utils';
import { useNacosEvents } from './use-nacos-events';

type Listener = (event: { data: string }) => void;

/**
 * 原版的桩暴露 `onopen` / `onerror` 属性；目标的 hook 用 `addEventListener` 注册，
 * 所以这里的桩记下监听器，由 `emit()` 触发。
 */
class MockEventSource {
  static instances: MockEventSource[] = [];
  closed = false;
  readonly url: string;
  private readonly listeners = new Map<string, Listener[]>();

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.closed = true;
  }

  emit(type: 'error' | 'message' | 'open', data = ''): void {
    for (const listener of this.listeners.get(type) ?? []) listener({ data });
  }
}

const INITIAL_DELAY = 5000;
const MAX_DELAY = 60_000;

function instance(index: number): MockEventSource {
  const found = MockEventSource.instances.at(index);
  if (!found) throw new Error(`没有第 ${index} 个 EventSource`);
  return found;
}

function latest(): MockEventSource {
  return instance(-1);
}

beforeEach(() => {
  vi.useFakeTimers();
  MockEventSource.instances = [];
  vi.stubGlobal('EventSource', MockEventSource);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('useNacosEvents (FUNC-08)', () => {
  it('reconnects with exponential backoff capped at MAX_DELAY', () => {
    renderComposable(() => useNacosEvents());
    expect(MockEventSource.instances).toHaveLength(1);

    // Failure chain: 5s → 10s → 20s → 40s → 60s(capped)
    latest().emit('error');
    vi.advanceTimersByTime(INITIAL_DELAY - 1);
    expect(MockEventSource.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(MockEventSource.instances).toHaveLength(2);

    latest().emit('error');
    vi.advanceTimersByTime(INITIAL_DELAY * 2 - 1);
    expect(MockEventSource.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(MockEventSource.instances).toHaveLength(3);

    latest().emit('error');
    vi.advanceTimersByTime(INITIAL_DELAY * 4 - 1);
    expect(MockEventSource.instances).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(MockEventSource.instances).toHaveLength(4);

    latest().emit('error');
    vi.advanceTimersByTime(INITIAL_DELAY * 8 - 1);
    expect(MockEventSource.instances).toHaveLength(4);
    vi.advanceTimersByTime(1);
    expect(MockEventSource.instances).toHaveLength(5);

    // Fifth failure schedules the 60s cap — 40s is not enough, 60s is.
    latest().emit('error');
    vi.advanceTimersByTime(MAX_DELAY - 1);
    expect(MockEventSource.instances).toHaveLength(5);
    vi.advanceTimersByTime(1);
    expect(MockEventSource.instances).toHaveLength(6);
  });

  it('resets the backoff after a successful open', () => {
    renderComposable(() => useNacosEvents());
    latest().emit('error');
    vi.advanceTimersByTime(INITIAL_DELAY);
    expect(MockEventSource.instances).toHaveLength(2);

    // Successful connection resets the delay to INITIAL_DELAY.
    latest().emit('open');
    latest().emit('error');
    vi.advanceTimersByTime(INITIAL_DELAY);
    expect(MockEventSource.instances).toHaveLength(3);
  });

  it('closes the latest EventSource on unmount and stops pending reconnects', () => {
    const { unmount } = renderComposable(() => useNacosEvents());
    latest().emit('error');
    // Reconnect timer pending; unmount must cancel it and close the closed-on-error source.
    unmount();
    expect(latest().closed).toBe(true);
    vi.advanceTimersByTime(MAX_DELAY * 2);
    expect(MockEventSource.instances).toHaveLength(1);
  });

  it('closes a reconnected instance created before unmount (cleanup race, FUNC-08)', () => {
    const { unmount } = renderComposable(() => useNacosEvents());
    latest().emit('error');
    vi.advanceTimersByTime(INITIAL_DELAY);
    expect(MockEventSource.instances).toHaveLength(2);
    // The second instance (created by the reconnect) must be the one closed.
    unmount();
    expect(instance(1).closed).toBe(true);
    vi.advanceTimersByTime(MAX_DELAY * 2);
    expect(MockEventSource.instances).toHaveLength(2);
  });
});
