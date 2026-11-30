import { afterEach, describe, expect, it } from 'vitest';

import { cleanup, mountBody, mountHost, must } from '../_shared/test-helpers';
import { Badge, badgeVariants } from './index';

afterEach(cleanup);

describe('Badge', () => {
  it('默认渲染 span[data-slot=badge]，default 变体', () => {
    mountHost({
      components: { Badge },
      template: `<Badge data-testid="b">Ready</Badge>`,
    });
    const el = must('[data-testid="b"]');
    expect(el.tagName).toBe('SPAN');
    expect(el.dataset.slot).toBe('badge');
    expect(el.textContent).toBe('Ready');
    for (const token of [
      'bg-primary',
      'text-primary-foreground',
      'rounded-md',
    ]) {
      expect(el.className.split(' ')).toContain(token);
    }
  });

  it.each([
    ['secondary', 'bg-secondary'],
    ['destructive', 'bg-destructive'],
    ['outline', 'text-foreground'],
  ] as const)('variant=%s 带 %s', (variant, token) => {
    mountBody(Badge, { variant });
    const el = must('[data-slot="badge"]');
    expect(el.className.split(' ')).toContain(token);
    expect(el.className.split(' ')).not.toContain('bg-primary');
  });

  it('调用方 class 覆盖冲突项；as 可换标签', () => {
    mountHost({
      components: { Badge },
      template: `<Badge as="a" href="/x" variant="outline" class="px-1 text-[10px]" data-testid="b">x</Badge>`,
    });
    const el = must('[data-testid="b"]');
    expect(el.tagName).toBe('A');
    expect(el.className.split(' ')).toContain('px-1');
    expect(el.className.split(' ')).not.toContain('px-2');
    expect(el.className.split(' ')).toContain('text-[10px]');
    expect(el.className.split(' ')).not.toContain('text-xs');
  });

  it('badgeVariants 可单独使用', () => {
    expect(badgeVariants({ variant: 'outline' }).split(' ')).toContain(
      'text-foreground',
    );
    expect(badgeVariants().split(' ')).toContain('bg-primary');
  });
});
