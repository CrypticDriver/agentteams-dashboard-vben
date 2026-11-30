import { afterEach, describe, expect, it } from 'vitest';

import {
  cleanup,
  mountHost,
  must,
  query,
  settle,
} from '../_shared/test-helpers';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from './index';

const components = { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };

function hover(el: Element): void {
  for (const type of ['pointerenter', 'mouseenter', 'mouseover']) {
    el.dispatchEvent(new MouseEvent(type, { bubbles: type === 'mouseover' }));
  }
}

function leave(el: Element): void {
  for (const type of ['pointerleave', 'mouseleave', 'mouseout']) {
    el.dispatchEvent(new MouseEvent(type, { bubbles: type === 'mouseout' }));
  }
}

afterEach(cleanup);

describe('Tooltip', () => {
  it('悬停显示、移开隐藏；触发元素就是插槽里的元素本身', async () => {
    mountHost({
      components,
      template: `
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger>
                <span data-testid="trigger" class="cursor-help">leader</span>
              </TooltipTrigger>
              <TooltipContent side="bottom" class="max-w-xs" data-testid="tip">
                <p>Leader: alice</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>`,
    });
    await settle(0);

    const trigger = must('[data-testid="trigger"]');
    expect(trigger.tagName).toBe('SPAN');
    expect(trigger.dataset.slot).toBe('tooltip-trigger');
    expect(trigger.dataset.state).toBe('closed');
    expect(trigger.className).toContain('cursor-help');
    expect(query('[role="tooltip"]')).toBeNull();

    hover(trigger);
    await settle(60);

    const tip = must('[role="tooltip"]');
    expect(tip.dataset.slot).toBe('tooltip-content');
    expect(tip.dataset.testid).toBe('tip');
    expect(tip.dataset.side).toBe('bottom');
    expect(tip.dataset.state).toBe('instant-open');
    expect(tip.textContent?.trim()).toBe('Leader: alice');
    expect(tip.className).toContain('max-w-xs');
    expect(tip.className).toContain('bg-primary');
    expect(tip.closest('.at-root')).not.toBeNull();
    expect(trigger.dataset.state).toBe('instant-open');
    expect(trigger.getAttribute('aria-describedby')).toBe(tip.id);

    leave(trigger);
    await settle(250);
    expect(query('[role="tooltip"]')).toBeNull();
    expect(trigger.dataset.state).toBe('closed');
    expect(trigger.getAttribute('aria-describedby')).toBeNull();
  });

  it('v-model:open 受控显示；delayDuration>0 时 data-state=delayed-open', async () => {
    mountHost({
      components,
      template: `
          <Tooltip :open="true" :delay-duration="300">
            <TooltipTrigger><button data-testid="trigger">i</button></TooltipTrigger>
            <TooltipContent>说明</TooltipContent>
          </Tooltip>`,
    });
    await settle(60);

    const tip = must('[role="tooltip"]');
    expect(tip.textContent?.trim()).toBe('说明');
    expect(tip.dataset.side).toBe('top');
    expect(tip.dataset.state).toBe('delayed-open');
  });

  it('按下触发元素时收起（与 Radix 一致）', async () => {
    mountHost({
      components,
      template: `
          <Tooltip>
            <TooltipTrigger><button data-testid="trigger">i</button></TooltipTrigger>
            <TooltipContent>说明</TooltipContent>
          </Tooltip>`,
    });
    await settle(0);
    const trigger = must('[data-testid="trigger"]');
    hover(trigger);
    await settle(60);
    expect(query('[role="tooltip"]')).not.toBeNull();

    trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await settle(0);
    expect(query('[role="tooltip"]')).toBeNull();
  });
});
