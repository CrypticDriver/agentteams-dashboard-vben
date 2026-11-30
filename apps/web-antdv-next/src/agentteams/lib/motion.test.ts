import { cleanup, renderComposable } from '@/hooks/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getSafeTransition,
  MOTION_BUDGET_MS,
  MOTION_BUDGET_SEC,
  useAppReducedMotion,
} from './motion';

describe('motion 预算与全局开关 (A-7)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(cleanup);

  it('时长预算严格约束在 200ms 内', () => {
    expect(MOTION_BUDGET_MS).toBeLessThanOrEqual(200);
    expect(MOTION_BUDGET_SEC).toBeLessThanOrEqual(0.2);
  });

  it('getSafeTransition 在减弱动效时将过渡时间置零', () => {
    const normal = getSafeTransition({ duration: 0.15 });
    expect(normal.duration).toBe(0.15);

    const reduced = getSafeTransition({ duration: 0.15 }, true);
    expect(reduced.duration).toBe(0);
  });

  it('useAppReducedMotion 支持手动覆盖并持久化至 localStorage', () => {
    const { result } = renderComposable(() => useAppReducedMotion());

    result.setOverride(true);

    expect(result.shouldReduceMotion.value).toBe(true);
    expect(result.override.value).toBe(true);
    expect(localStorage.getItem('agentteams_reduced_motion')).toBe('true');

    result.setOverride(false);
    expect(result.shouldReduceMotion.value).toBe(false);
    expect(result.override.value).toBe(false);

    result.setOverride(null);
    expect(result.override.value).toBeNull();
    expect(localStorage.getItem('agentteams_reduced_motion')).toBeNull();
  });
});
