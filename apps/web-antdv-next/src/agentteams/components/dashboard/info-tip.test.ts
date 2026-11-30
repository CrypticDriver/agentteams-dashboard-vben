import {
  cleanup,
  mountHost,
  must,
  query,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import InfoTip from './info-tip.vue';

afterEach(cleanup);

function hover(el: Element): void {
  for (const type of ['pointerenter', 'mouseenter', 'mouseover']) {
    el.dispatchEvent(new MouseEvent(type, { bubbles: type === 'mouseover' }));
  }
}

describe('InfoTip', () => {
  it('触发元素是带无障碍名的按钮，图标仅装饰；悬停显示默认插槽内容', async () => {
    mountHost({
      components: { InfoTip },
      template: `<InfoTip label="模型别名说明" class="ml-1" icon-class-name="h-4 w-4">别名由网关解析</InfoTip>`,
    });
    await settle(0);
    const trigger = must<HTMLButtonElement>('button');
    expect(trigger.type).toBe('button');
    expect(trigger.getAttribute('aria-label')).toBe('模型别名说明');
    expect(trigger.dataset.slot).toBe('tooltip-trigger');
    expect(trigger.className.split(' ')).toContain('ml-1');
    expect(trigger.className.split(' ')).toContain('rounded-full');
    const svg = trigger.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.classList.contains('h-4')).toBe(true);
    expect(svg?.classList.contains('h-3.5')).toBe(false);
    expect(query('[role="tooltip"]')).toBeNull();

    hover(trigger);
    await settle(60);
    const tip = must('[role="tooltip"]');
    expect(tip.textContent?.trim()).toBe('别名由网关解析');
    expect(tip.className.split(' ')).toContain('max-w-sm');
    expect(tip.className.split(' ')).toContain('leading-relaxed');
  });
});
