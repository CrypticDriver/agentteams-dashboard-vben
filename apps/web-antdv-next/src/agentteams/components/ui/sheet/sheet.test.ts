import { ref } from 'vue';

import { afterEach, describe, expect, it } from 'vitest';

import {
  cleanup,
  keydown,
  mountHost,
  must,
  query,
  settle,
  userClick,
} from '../_shared/test-helpers';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from './index';

const components = {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
};

afterEach(cleanup);

describe('Sheet', () => {
  it('Trigger 打开；默认从右侧滑出，带关闭按钮；Esc / 关闭按钮关闭', async () => {
    const open = ref(false);
    mountHost({
      components,
      setup: () => ({ open }),
      template: `
          <Sheet v-model:open="open">
            <SheetTrigger><button data-testid="trigger">详情</button></SheetTrigger>
            <SheetContent data-testid="content" class="sm:max-w-[640px]">
              <SheetHeader>
                <SheetTitle>详情</SheetTitle>
                <SheetDescription>说明</SheetDescription>
              </SheetHeader>
            </SheetContent>
          </Sheet>`,
    });
    userClick(must('[data-testid="trigger"]'));
    await settle();

    expect(open.value).toBe(true);
    const content = must('[data-testid="content"]');
    expect(content.getAttribute('role')).toBe('dialog');
    expect(content.dataset.slot).toBe('sheet-content');
    expect(content.dataset.state).toBe('open');
    expect(content.className.split(' ')).toContain('right-0');
    expect(content.className.split(' ')).toContain('border-l');
    expect(content.className.split(' ')).toContain('sm:max-w-[640px]');
    expect(content.className.split(' ')).not.toContain('sm:max-w-[480px]');
    expect(content.closest('.at-root')).not.toBeNull();
    expect(content.getAttribute('aria-labelledby')).toBe(
      must('[data-slot="sheet-title"]').id,
    );

    const close = must('[data-slot="sheet-close"]');
    expect(close.textContent).toContain('关闭');
    userClick(close);
    await settle();
    expect(open.value).toBe(false);
    expect(query('[data-testid="content"]')).toBeNull();

    open.value = true;
    await settle();
    keydown(must('[data-testid="content"]'), 'Escape');
    await settle();
    expect(open.value).toBe(false);
  });

  it('side=left 使用左侧定位类', async () => {
    mountHost({
      components,
      template: `
          <Sheet default-open>
            <SheetContent side="left" data-testid="content" :show-close-button="false">
              <SheetTitle>菜单</SheetTitle>
            </SheetContent>
          </Sheet>`,
    });
    await settle();
    const content = must('[data-testid="content"]');
    expect(content.className.split(' ')).toContain('left-0');
    expect(content.className.split(' ')).toContain('border-r');
    expect(content.className.split(' ')).not.toContain('right-0');
    expect(query('[data-slot="sheet-close"]')).toBeNull();
  });
});
