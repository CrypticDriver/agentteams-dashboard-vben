import {
  cleanup,
  mountHost,
  must,
  query,
  settle,
} from '@/components/ui/_shared/test-helpers';
import {
  RUNTIME_LABELS,
  WORKER_PHASE_BADGE_CLASSES,
  WORKER_PHASE_LABELS,
} from '@/lib/phase-colors';
import { getRuntimeMeta } from '@/lib/runtime-meta';
import { afterEach, describe, expect, it } from 'vitest';

import PhaseBadgeRuntime from './phase-badge-runtime.vue';
import PhaseBadge from './phase-badge.vue';

afterEach(cleanup);

describe('PhaseBadge', () => {
  it('已知 phase：显示映射后的标签并带上对应配色类', () => {
    mountHost({
      components: { PhaseBadge },
      template: `<PhaseBadge kind="worker" phase="Running" data-testid="b" />`,
    });
    const badge = must('[data-testid="b"]');
    expect(badge.textContent?.trim()).toBe(WORKER_PHASE_LABELS.Running);
    const tokens = badge.className.split(' ');
    for (const token of (WORKER_PHASE_BADGE_CLASSES.Running ?? '').split(' ')) {
      expect(tokens).toContain(token);
    }
  });

  it('未知 phase：原样显示，不加配色类；class 透传', () => {
    mountHost({
      components: { PhaseBadge },
      template: `<PhaseBadge kind="team" phase="Mystery" class="ml-2" data-testid="b" />`,
    });
    const badge = must('[data-testid="b"]');
    expect(badge.textContent?.trim()).toBe('Mystery');
    expect(badge.className.split(' ')).toContain('ml-2');
  });
});

function hover(el: Element): void {
  for (const type of ['pointerenter', 'mouseenter', 'mouseover']) {
    el.dispatchEvent(new MouseEvent(type, { bubbles: type === 'mouseover' }));
  }
}

function renderRuntime(attrs: string): HTMLElement {
  mountHost({
    components: { PhaseBadgeRuntime },
    template: `<div data-testid="host"><PhaseBadgeRuntime ${attrs} /></div>`,
  });
  return must('[data-testid="host"] > [data-slot]');
}

describe('RuntimeBadge', () => {
  it('已知运行时：标签 + 图标 + 配色；默认尺寸图标不带尺寸类', () => {
    const badge = renderRuntime('runtime="openclaw"');
    expect(badge.dataset.slot).toBe('badge');
    expect(badge.textContent?.trim()).toBe(RUNTIME_LABELS.openclaw);
    const svg = badge.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.classList.contains('w-2.5')).toBe(false);
    const tokens = badge.className.split(' ');
    expect(tokens).toContain('text-xs');
    for (const token of (getRuntimeMeta('openclaw')?.badgeClass ?? '').split(
      ' ',
    )) {
      expect(tokens).toContain(token);
    }
  });

  it('size="sm"：紧凑类 + 图标 w-2.5 h-2.5；class 透传', () => {
    const badge = renderRuntime('runtime="openclaw" size="sm" class="ml-1"');
    const tokens = badge.className.split(' ');
    expect(tokens).toContain('px-1.5');
    expect(tokens).toContain('py-0');
    expect(tokens).toContain('gap-0.5');
    expect(tokens).toContain('ml-1');
    const svg = badge.querySelector('svg');
    expect(svg?.classList.contains('w-2.5')).toBe(true);
    expect(svg?.classList.contains('h-2.5')).toBe(true);
  });

  it('未知运行时：原样显示名称，无图标；withTooltip 也不包提示', async () => {
    const badge = renderRuntime('runtime="mystery" with-tooltip');
    expect(badge.textContent?.trim()).toBe('mystery');
    expect(badge.querySelector('svg')).toBeNull();
    expect(badge.dataset.slot).toBe('badge');
    hover(badge);
    await settle(60);
    expect(query('[role="tooltip"]')).toBeNull();
  });

  it('withTooltip：徽标成为提示触发元素，悬停显示能力说明', async () => {
    const badge = renderRuntime('runtime="openclaw" with-tooltip');
    await settle(0);
    expect(badge.dataset.slot).toBe('tooltip-trigger');
    expect(badge.textContent?.trim()).toBe(RUNTIME_LABELS.openclaw);
    hover(badge);
    await settle(60);
    expect(query('[role="tooltip"]')?.textContent?.trim()).toBe(
      getRuntimeMeta('openclaw')?.description,
    );
  });
});
