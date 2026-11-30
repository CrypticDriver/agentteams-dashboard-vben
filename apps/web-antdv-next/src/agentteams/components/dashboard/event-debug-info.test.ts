import {
  cleanup,
  mountHost,
  must,
  query,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import EventDebugInfo from './event-debug-info.vue';

afterEach(cleanup);

function render(attrs: string): HTMLElement {
  mountHost({
    components: { EventDebugInfo },
    template: `<EventDebugInfo ${attrs} />`,
  });
  return must('[data-testid="event-debug-trigger"]');
}

describe('EventDebugInfo', () => {
  it('缺省只有触发按钮；点开显示完整事件 ID 与复制按钮', async () => {
    const trigger = render('event-id="$abc123:matrix.local"');
    await settle(0);
    expect(trigger.getAttribute('aria-label')).toBe('查看消息详情');
    expect(trigger.getAttribute('title')).toBe('查看消息详情');
    expect(trigger.getAttribute('type')).toBe('button');
    expect(query('[data-testid="event-chain-info"]')).toBeNull();

    userClick(trigger);
    await settle();
    const panel = must('[data-slot="popover-content"]');
    expect(panel.dataset.align).toBe('start');
    expect(panel.className.split(' ')).toContain('w-80');
    expect(panel.className.split(' ')).toContain('p-3');
    expect(panel.querySelector('p')?.textContent).toBe('Matrix 事件 ID');
    expect(must('[data-testid="event-chain-info"]').textContent?.trim()).toBe(
      '$abc123:matrix.local',
    );
    expect(panel.querySelector('button')?.getAttribute('aria-label')).toBe(
      '复制事件 ID',
    );
    expect(panel.querySelectorAll('p')).toHaveLength(1);
  });

  it('revisionCount 为真值时多一行编辑次数；0 不显示', async () => {
    userClick(render('event-id="$e1" :revision-count="3"'));
    await settle();
    const lines = [
      ...must('[data-slot="popover-content"]').querySelectorAll('p'),
    ];
    expect(lines).toHaveLength(2);
    expect(lines[1]?.textContent?.trim()).toBe('编辑 3 次');
    cleanup();

    userClick(render('event-id="$e1" :revision-count="0"'));
    await settle();
    expect(
      must('[data-slot="popover-content"]').querySelectorAll('p'),
    ).toHaveLength(1);
  });
});
