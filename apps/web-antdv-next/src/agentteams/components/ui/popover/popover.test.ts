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
import { Popover, PopoverContent, PopoverTrigger } from './index';

const components = { Popover, PopoverContent, PopoverTrigger };

afterEach(cleanup);

describe('Popover', () => {
  function mountPopover() {
    const open = ref(false);
    mountHost({
      components,
      setup: () => ({ open }),
      template: `
          <div>
            <Popover v-model:open="open">
              <PopoverTrigger>
                <button data-testid="trigger" title="添加">+</button>
              </PopoverTrigger>
              <PopoverContent class="w-56 p-2" align="end" data-testid="panel">
                <button data-testid="inner">选项</button>
              </PopoverContent>
            </Popover>
            <button data-testid="outside">外面</button>
          </div>`,
    });
    return open;
  }

  it('点击触发元素开 / 关；内容带 role=dialog、at-root、调用方 class 覆盖基础类', async () => {
    const open = mountPopover();
    await settle(0);
    const trigger = must('[data-testid="trigger"]');
    expect(trigger.tagName).toBe('BUTTON');
    expect(trigger.dataset.slot).toBe('popover-trigger');
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.dataset.state).toBe('closed');
    expect(query('[data-testid="panel"]')).toBeNull();

    userClick(trigger);
    await settle();
    expect(open.value).toBe(true);
    const panel = must('[data-testid="panel"]');
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.dataset.slot).toBe('popover-content');
    expect(panel.dataset.state).toBe('open');
    expect(panel.dataset.align).toBe('end');
    expect(panel.className.split(' ')).toContain('w-56');
    expect(panel.className.split(' ')).not.toContain('w-72');
    expect(panel.className.split(' ')).toContain('p-2');
    expect(panel.className.split(' ')).not.toContain('p-4');
    expect(panel.closest('.at-root')).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe(panel.id);
    expect(document.activeElement).toBe(must('[data-testid="inner"]'));

    userClick(trigger);
    await settle();
    expect(open.value).toBe(false);
    expect(query('[data-testid="panel"]')).toBeNull();
  });

  it('点里面不关，点外面 / Esc 关闭', async () => {
    const open = mountPopover();
    open.value = true;
    await settle();
    userClick(must('[data-testid="inner"]'));
    await settle();
    expect(open.value).toBe(true);

    userClick(must('[data-testid="outside"]'));
    await settle();
    expect(open.value).toBe(false);

    open.value = true;
    await settle();
    keydown(must('[data-testid="inner"]'), 'Escape');
    await settle();
    expect(open.value).toBe(false);
  });

  it('受控 + 否决：:open 配 @update:open，父级不接受就不变', async () => {
    const requests: boolean[] = [];
    mountHost({
      components,
      setup: () => ({ onRequest: (next: boolean) => requests.push(next) }),
      template: `
          <Popover :open="false" @update:open="onRequest">
            <PopoverTrigger><button data-testid="trigger">+</button></PopoverTrigger>
            <PopoverContent data-testid="panel">内容</PopoverContent>
          </Popover>`,
    });
    await settle(0);
    userClick(must('[data-testid="trigger"]'));
    await settle();

    expect(requests).toEqual([true]);
    expect(query('[data-testid="panel"]')).toBeNull();
  });
});
