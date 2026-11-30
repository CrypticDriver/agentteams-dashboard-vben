import type { GroupedMessage } from '../grouper/MainGrouper';
import type { TimelineRailHandle } from './TimelineRail';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { tickLimitFor } from './TimelineRail';
import TimelineRail from './TimelineRail.vue';

const wrappers: Array<{ unmount: () => void }> = [];

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  document.body.innerHTML = '';
});

function item(id: string, minute: number): GroupedMessage {
  return {
    message: {
      id,
      sender: '@worker:example.com',
      senderShort: 'worker',
      content: id,
      timestamp: new Date(2026, 9, 26, 10, minute).getTime(),
      type: 'm.text',
      isMe: false,
    },
    showSender: true,
    isContinuation: false,
  };
}

function items(count: number): GroupedMessage[] {
  return Array.from({ length: count }, (_entry, index) =>
    item(`$${index}`, index),
  );
}

function readMarker(): GroupedMessage {
  return {
    kind: 'read-marker',
    key: 'read-marker-$1',
    unreadCount: 3,
  } as unknown as GroupedMessage;
}

/** 原版 `render(<TimelineRail items onJump />)`：`onJump` → `jump` 事件。 */
function renderRail(list: GroupedMessage[], onJump: (index: number) => void) {
  const wrapper = mount(TimelineRail, {
    attachTo: document.body,
    props: { items: list, onJump },
  });
  wrappers.push(wrapper);
  return wrapper;
}

function getByTestId(id: string): HTMLElement {
  const matched = document.querySelectorAll<HTMLElement>(
    `[data-testid="${id}"]`,
  );
  if (matched.length !== 1) {
    throw new Error(`data-testid=${id} 应恰有 1 个，实际 ${matched.length}`);
  }
  return matched[0] as HTMLElement;
}

function queryByTestId(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
}

function allTicks(): HTMLElement[] {
  return [
    ...document.querySelectorAll<HTMLElement>('[data-testid^="rail-tick-"]'),
  ];
}

function getTooltip(): HTMLElement {
  const matched = document.querySelectorAll<HTMLElement>('[role="tooltip"]');
  if (matched.length !== 1) {
    throw new Error(`tooltip 应恰有 1 个，实际 ${matched.length}`);
  }
  return matched[0] as HTMLElement;
}

function queryTooltip(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="tooltip"]');
}

/** 对应 testing-library 的 fireEvent：同步派发后等一次 Vue 刷新。 */
async function fire(el: Element, type: string): Promise<void> {
  const event =
    type === 'focus' || type === 'blur'
      ? new FocusEvent(type)
      : new MouseEvent(type, { bubbles: type === 'click', cancelable: true });
  el.dispatchEvent(event);
  await nextTick();
}

describe('TimelineRail', () => {
  it('previews message content and its timestamp without jumping until clicked', async () => {
    const onJump = vi.fn();
    renderRail(items(8), onJump);
    const tick = getByTestId('rail-tick-5');
    await fire(tick, 'mouseenter');
    const preview = getTooltip();
    expect(preview.textContent).toContain('$5');
    expect(preview.textContent).toContain('worker');
    expect(preview.querySelector('time')?.getAttribute('datetime')).toBe(
      new Date(2026, 9, 26, 10, 5).toISOString(),
    );
    expect(preview.querySelector('time')?.textContent).toContain('10:05:00');
    expect(onJump).not.toHaveBeenCalled();
    await fire(tick, 'click');
    expect(onJump).toHaveBeenCalledWith(5);
    await fire(tick, 'mouseleave');
    expect(queryTooltip()).toBeNull();
  });

  it('previews the same first message that a bucket targets, including keyboard focus', async () => {
    const onJump = vi.fn();
    renderRail(items(500), onJump);
    const tick = getByTestId('rail-tick-38');
    await fire(tick, 'focus');
    expect(getTooltip().textContent).toContain('$494');
    expect(getTooltip().textContent).toContain('此处包含 6 条');
    await fire(tick, 'click');
    expect(onJump).toHaveBeenCalledWith(494);
    await fire(tick, 'blur');
    expect(queryTooltip()).toBeNull();
  });

  it('stays hidden for a short conversation', () => {
    renderRail(items(5), () => {});
    expect(queryByTestId('timeline-rail')).toBeNull();
  });

  it('renders one dash per message and jumps to it on click', async () => {
    const onJump = vi.fn();
    renderRail(items(8), onJump);

    expect(allTicks()).toHaveLength(8);
    await fire(getByTestId('rail-tick-5'), 'click');
    expect(onJump).toHaveBeenCalledWith(5);
  });

  it('buckets long rooms so the dash count stays bounded', async () => {
    const onJump = vi.fn();
    renderRail(items(500), onJump);

    const ticks = allTicks();
    // ceil(500 / 40) = 13 messages per dash → 39 dashes, none past the end.
    expect(ticks).toHaveLength(39);
    expect(ticks[0]?.getAttribute('aria-label')).toBe(
      'worker · 10:00（13 条）',
    );
    expect(ticks[38]?.getAttribute('aria-label')).toBe(
      'worker · 18:14（6 条）',
    );

    await fire(ticks[38] as HTMLElement, 'click');
    expect(onJump).toHaveBeenCalledWith(494);
  });

  it('widens the dashes covering the reported viewport range', async () => {
    const wrapper = renderRail(items(10), () => {});
    const handle = wrapper.vm as unknown as TimelineRailHandle;

    expect(getByTestId('rail-tick-4').classList.contains('w-2')).toBe(true);
    handle.setRange(3, 5);
    await nextTick();

    expect(getByTestId('rail-tick-3').classList.contains('w-3.5')).toBe(true);
    expect(getByTestId('rail-tick-5').classList.contains('w-3.5')).toBe(true);
    expect(getByTestId('rail-tick-6').classList.contains('w-2')).toBe(true);
  });

  it('densifies the map once the rail reports its height', async () => {
    const original = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'clientHeight',
    );
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      value: 250,
    });
    try {
      renderRail(items(500), () => {});
      // 测高发生在挂载后的 post watcher，再触发一次重渲染（原版是 effect + setState）。
      await nextTick();
      await nextTick();
      // floor((250 + 10) / 12) = 21 dashes → ceil(500 / 21) = 24 messages each.
      expect(allTicks()).toHaveLength(21);
    } finally {
      if (original) {
        Object.defineProperty(HTMLElement.prototype, 'clientHeight', original);
      } else {
        // jsdom 的 clientHeight 定义在 Element.prototype 上；删掉覆盖即还原。
        delete (HTMLElement.prototype as unknown as Record<string, unknown>)
          .clientHeight;
      }
    }
  });

  it('marks the dash that holds the unread divider', () => {
    const withMarker = items(8);
    withMarker.splice(2, 0, readMarker());
    renderRail(withMarker, () => {});

    const unread = getByTestId('rail-tick-2');
    expect(unread.getAttribute('aria-label')).toBe('未读消息');
    expect(unread.classList.contains('bg-primary/45')).toBe(true);
  });
});

describe('tickLimitFor', () => {
  it('keeps a constant dash pitch and bounds the map', () => {
    expect(tickLimitFor(0)).toBe(40); // unmeasured (SSR / first paint)
    expect(tickLimitFor(100)).toBe(9);
    expect(tickLimitFor(250)).toBe(21);
    expect(tickLimitFor(2000)).toBe(120);
  });
});
