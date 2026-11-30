import { effectScope } from 'vue';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSessionTick } from './use-worker-session-state';

const scopes = new Set<ReturnType<typeof effectScope>>();

function renderTick() {
  const scope = effectScope();
  scopes.add(scope);
  const result = scope.run(() => useSessionTick())!;
  return {
    result,
    unmount: () => {
      if (scopes.delete(scope)) scope.stop();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const scope of scopes) scope.stop();
  scopes.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useSessionTick (FUNC-09 shared ticker)', () => {
  it('creates a single module-level interval shared by all consumers', () => {
    const si = vi.spyOn(globalThis, 'setInterval');
    const a = renderTick();
    const b = renderTick();
    const intervalCalls = si.mock.calls.filter(([, ms]) => ms === 60_000);
    expect(intervalCalls).toHaveLength(1);
    a.unmount();
    b.unmount();
  });

  it('updates all consumers on the shared tick', () => {
    const a = renderTick();
    const b = renderTick();
    const before = a.result.value;
    expect(b.result.value).toBe(before);
    vi.advanceTimersByTime(60_000);
    expect(a.result.value).toBeGreaterThan(before);
    expect(b.result.value).toBe(a.result.value);
    a.unmount();
    b.unmount();
  });

  it('keeps ticking for remaining consumers after one unmounts', () => {
    const a = renderTick();
    const b = renderTick();
    a.unmount();
    const before = b.result.value;
    vi.advanceTimersByTime(60_000);
    expect(b.result.value).toBeGreaterThan(before);
    b.unmount();
  });

  it('clears the interval once the last consumer unmounts', () => {
    const ci = vi.spyOn(globalThis, 'clearInterval');
    const a = renderTick();
    const b = renderTick();
    a.unmount();
    expect(ci).not.toHaveBeenCalled();
    b.unmount();
    expect(ci).toHaveBeenCalled();
  });
});
