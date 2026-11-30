import {
  cleanup,
  mountHost,
  must,
  query,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import StatusDot from './status-dot.vue';

afterEach(cleanup);

function renderDot(phase: string): HTMLElement {
  mountHost({
    components: { StatusDot },
    template: `<div data-testid="${phase}"><StatusDot phase="${phase}" /></div>`,
  });
  return must(`[data-testid="${phase}"]`);
}

describe('StatusDot v2 (color + shape double encoding, AC-T3)', () => {
  it('renders a circle for green phases', () => {
    const container = renderDot('Running');
    expect(query('[role="img"][aria-label="Running"]')).not.toBeNull();
    expect(
      container.querySelector('span.rounded-full.bg-current'),
    ).not.toBeNull();
  });

  it('renders a triangle for amber phases', () => {
    const container = renderDot('Sleeping');
    expect(
      container.querySelector('svg path[fill="currentColor"]'),
    ).not.toBeNull();
  });

  it('renders an X for red phases', () => {
    const container = renderDot('Failed');
    expect(
      container.querySelector('svg path[stroke="currentColor"]'),
    ).not.toBeNull();
  });

  it('renders a square for stopped', () => {
    const container = renderDot('Stopped');
    expect(container.querySelector('svg rect')).not.toBeNull();
  });

  it('uses per-phase animation timing classes', () => {
    const running = renderDot('Running');
    expect(running.querySelector('.status-dot-green')).not.toBeNull();
    const sleeping = renderDot('Sleeping');
    expect(sleeping.querySelector('.status-dot-amber-slow')).not.toBeNull();
    const pending = renderDot('Pending');
    expect(pending.querySelector('.status-dot-amber-fast')).not.toBeNull();
    const failed = renderDot('Failed');
    expect(failed.querySelector('.status-dot-red-fast')).not.toBeNull();
    const stopped = renderDot('Stopped');
    expect(stopped.querySelector('[class*="status-dot"]')).toBeNull();
  });
});
