import { ref } from 'vue';

import { afterEach, describe, expect, it } from 'vitest';

import {
  cleanup,
  mountBody,
  mountHost,
  must,
  settle,
} from '../_shared/test-helpers';
import { Button, buttonVariants } from './index';

afterEach(cleanup);

describe('Button', () => {
  it('默认：真正的 button[type=button]，default 变体 + default 尺寸', () => {
    mountHost({
      components: { Button },
      template: `<Button data-testid="b">保存</Button>`,
    });
    const el = must<HTMLButtonElement>('[data-testid="b"]');
    expect(el.tagName).toBe('BUTTON');
    expect(el.type).toBe('button');
    expect(el.dataset.slot).toBe('button');
    expect(el.textContent).toBe('保存');
    for (const token of [
      'bg-primary',
      'text-primary-foreground',
      'h-9',
      'px-4',
    ]) {
      expect(el.className.split(' ')).toContain(token);
    }
  });

  it.each([
    ['destructive', 'bg-destructive'],
    ['outline', 'bg-background'],
    ['secondary', 'bg-secondary'],
    ['ghost', 'hover:bg-accent'],
    ['link', 'underline-offset-4'],
  ] as const)('variant=%s 带 %s', (variant, token) => {
    mountBody(Button, { variant });
    const el = must('[data-slot="button"]');
    expect(el.className.split(' ')).toContain(token);
    expect(el.className.split(' ')).not.toContain('bg-primary');
  });

  it.each([
    ['sm', 'h-8'],
    ['lg', 'h-10'],
    ['icon', 'size-9'],
  ] as const)('size=%s 带 %s', (size, token) => {
    mountBody(Button, { size });
    const el = must('[data-slot="button"]');
    expect(el.className.split(' ')).toContain(token);
    expect(el.className.split(' ')).not.toContain('h-9');
  });

  it('调用方 class 覆盖冲突的基础类；type / disabled / aria 透传；click 触发', async () => {
    const clicks = ref(0);
    mountHost({
      components: { Button },
      setup: () => ({ clicks }),
      template: `
          <form>
            <Button data-testid="b" type="submit" size="sm" class="h-7 text-xs"
              aria-label="提交" title="提交" @click.prevent="clicks += 1">提交</Button>
            <Button data-testid="off" disabled @click="clicks += 100">禁用</Button>
          </form>`,
    });
    const el = must<HTMLButtonElement>('[data-testid="b"]');
    expect(el.type).toBe('submit');
    expect(el.getAttribute('aria-label')).toBe('提交');
    expect(el.title).toBe('提交');
    expect(el.className.split(' ')).toContain('h-7');
    expect(el.className.split(' ')).not.toContain('h-8');
    expect(el.className.split(' ')).toContain('text-xs');
    expect(el.className.split(' ')).not.toContain('text-sm');

    el.click();
    must<HTMLButtonElement>('[data-testid="off"]').click();
    await settle(0);
    expect(clicks.value).toBe(1);
    expect(must<HTMLButtonElement>('[data-testid="off"]').disabled).toBe(true);
  });

  it('as="a" 渲染成链接（原版 asChild + <a>），不带 type', () => {
    mountHost({
      components: { Button },
      template: `<Button as="a" href="/x" variant="outline" data-testid="link">去</Button>`,
    });
    const el = must('[data-testid="link"]');
    expect(el.tagName).toBe('A');
    expect(el.getAttribute('href')).toBe('/x');
    expect(el.hasAttribute('type')).toBe(false);
    expect(el.className.split(' ')).toContain('bg-background');
  });

  it('buttonVariants 与原版 cva 一致可单独使用', () => {
    const cls = buttonVariants({ size: 'icon', variant: 'ghost' }).split(' ');
    expect(cls).toContain('size-9');
    expect(cls).toContain('hover:bg-accent');
    expect(cls).toContain('inline-flex');
    expect(buttonVariants().split(' ')).toContain('bg-primary');
  });
});
