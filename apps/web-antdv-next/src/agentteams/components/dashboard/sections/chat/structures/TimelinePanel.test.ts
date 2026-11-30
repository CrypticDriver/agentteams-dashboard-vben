import type { VueWrapper } from '@vue/test-utils';

import type { GroupedMessage } from '../grouper/MainGrouper';
import type { ScrollPanelHandle } from './ScrollPanel';

import { mount } from '@vue/test-utils';
import { h, nextTick } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import TimelinePanel from './TimelinePanel.vue';

const virtuosoMock = vi.hoisted(() => ({
  scrollToIndex: vi.fn(),
  props: null as null | Record<string, unknown>,
}));

// 原版 mock 的是 react-virtuoso 的 `Virtuoso`；这里 mock 同接口的适配层
// `ScrollPanel-virtual-list.vue`（同 ScrollPanel.test.ts）。与原版这份 mock 一致：
// 插槽下标直接用数据下标（不加 firstItemIndex）。
vi.mock('./ScrollPanel-virtual-list.vue', async () => {
  const vue = await import('vue');
  return {
    default: vue.defineComponent({
      name: 'VirtuosoMock',
      inheritAttrs: false,
      props: {
        data: { type: Array, required: true },
        firstItemIndex: { type: Number, default: undefined },
        computeItemKey: { type: Function, default: undefined },
        increaseViewportBy: { type: Number, default: undefined },
        atBottomThreshold: { type: Number, default: undefined },
        followOutput: { type: Function, default: undefined },
      },
      setup(props, { expose, slots }) {
        expose({ scrollToIndex: virtuosoMock.scrollToIndex });
        return () => {
          virtuosoMock.props = { ...props };
          return vue.h(
            'div',
            { 'data-testid': 'virtuoso' },
            props.data.map((item, index) =>
              slots.itemContent?.({ index, item }),
            ),
          );
        };
      },
    }),
  };
});

function message(id: string, eventId?: string): GroupedMessage {
  return {
    message: {
      id,
      eventId,
      sender: '@user:example.com',
      senderShort: 'user',
      content: id,
      timestamp: 0,
      type: 'm.text',
      isMe: false,
    },
    showSender: true,
    isContinuation: false,
  };
}

const wrappers: VueWrapper[] = [];

function renderPanel(
  items: GroupedMessage[],
  readEventId?: null | string,
): VueWrapper {
  const wrapper = mount(TimelinePanel, {
    attachTo: document.body,
    props: {
      items,
      readEventId,
      hasNextPage: false,
      isFetchingNextPage: false,
      onLoadMore: () => {},
    },
    slots: {
      itemContent: ({ item }: { item: GroupedMessage }) =>
        h('span', item.message.content),
    },
  });
  wrappers.push(wrapper);
  return wrapper;
}

/** 原版 `screen.getAllByRole('generic')`：没有语义角色的容器（div / span）。 */
function getAllGeneric(): HTMLElement[] {
  return [
    ...document.body.querySelectorAll<HTMLElement>(
      'div:not([role]), span:not([role])',
    ),
  ];
}

function queryByRole(role: string): HTMLElement | null {
  const matched = document.body.querySelectorAll<HTMLElement>(
    `[role="${role}"]`,
  );
  if (matched.length > 1) {
    throw new Error(`role=${role} 应至多 1 个，实际 ${matched.length}`);
  }
  return matched[0] ?? null;
}

function getByRole(role: string): HTMLElement {
  const el = queryByRole(role);
  if (!el) throw new Error(`找不到 role=${role}`);
  return el;
}

/** 原版 `screen.getAllByText(regex)`：自身文本节点拼起来匹配的元素。 */
function getAllByText(pattern: RegExp): HTMLElement[] {
  return [...document.body.querySelectorAll<HTMLElement>('*')].filter((el) =>
    pattern.test(
      [...el.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join('')
        .trim(),
    ),
  );
}

describe('TimelinePanel', () => {
  afterEach(() => {
    while (wrappers.length > 0) wrappers.pop()?.unmount();
    document.body.innerHTML = '';
    virtuosoMock.scrollToIndex.mockReset();
    virtuosoMock.props = null;
  });

  it('renders messages in order when there is no read anchor', () => {
    renderPanel([message('a'), message('b')], null);

    const text = getAllGeneric()
      .map((el) => el.textContent)
      .join(' ');
    expect(text).toContain('a');
    expect(text).toContain('b');
    expect(queryByRole('separator')).toBeNull();
  });

  it('anchors the unread divider after the read marker event and shows the unread count', () => {
    renderPanel([message('a'), message('b', '$b'), message('c')], '$b');

    const separator = getByRole('separator');
    // The divider sits between b and c: the timeline order is a, b, divider, c.
    const bubbles = getAllByText(/^[abc]$/);
    expect(document.body.contains(separator)).toBe(true);
    expect(separator.textContent).toContain('未读消息');
    expect(separator.textContent).toContain('1');
    // a and b come before the divider, c after it.
    expect(bubbles.length).toBe(3);
  });

  it('renders no divider when the anchor is the latest message', () => {
    renderPanel([message('a'), message('b'), message('c', '$c')], '$c');

    expect(queryByRole('separator')).toBeNull();
  });

  it('counts every message after the anchor in the divider label', () => {
    renderPanel(
      [message('a', '$a'), message('b'), message('c'), message('d')],
      '$a',
    );

    const separator = getByRole('separator');
    expect(separator.textContent).toContain('3');
  });

  it('matches a read anchor folded into a worker turn', () => {
    const turn = message('turn');
    turn.message.sourceEventIds = ['root', 'step-2'];
    renderPanel([turn, message('later')], 'step-2');

    const separator = getByRole('separator');
    expect(document.body.contains(separator)).toBe(true);
    expect(separator.textContent).toContain('1');
  });

  it('lands on the divider instead of the latest message when unread exists', () => {
    renderPanel([message('a', '$a'), message('b')], '$a');

    // The initial mount scrolls to the divider index (1), not the last item.
    expect(virtuosoMock.scrollToIndex).toHaveBeenCalledWith({
      index: 1,
      align: 'start',
    });
  });

  it('lands on the latest message when the anchor equals the latest message', () => {
    renderPanel([message('a'), message('b', '$b')], '$b');

    expect(virtuosoMock.scrollToIndex).toHaveBeenCalledWith({
      index: 1,
      align: 'end',
    });
  });

  it('exposes scrollToItem to locate a read-marker divider by key', async () => {
    const wrapper = renderPanel([message('a', '$a'), message('b')], '$a');

    (wrapper.vm as unknown as ScrollPanelHandle).scrollToItem('read-marker-$a');
    await nextTick();

    expect(virtuosoMock.scrollToIndex).toHaveBeenCalledWith({
      index: 1,
      align: 'center',
      behavior: 'smooth',
    });
  });
});
