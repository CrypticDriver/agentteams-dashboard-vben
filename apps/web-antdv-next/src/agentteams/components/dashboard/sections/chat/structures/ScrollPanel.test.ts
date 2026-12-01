import type { VueWrapper } from '@vue/test-utils';

import type { GroupedMessage } from '../grouper/MainGrouper';
import type { ScrollPanelHandle } from './ScrollPanel';

import { mount } from '@vue/test-utils';
import { h, nextTick } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import ScrollPanel from './ScrollPanel.vue';

const virtuosoMock = vi.hoisted(() => ({
  scrollToIndex: vi.fn(),
  props: null as null | Record<string, unknown>,
}));

// 原版 mock 的是 react-virtuoso 的 `Virtuoso`；这里 mock 同接口的适配层
// `ScrollPanel-virtual-list.vue`（props 同名；`atBottomStateChange` /
// `rangeChanged` / `startReached` 在 Vue 里是事件，监听器从 attrs 里取出来，
// 按原版的名字放回 `virtuosoMock.props`，断言因此可以逐条照搬）。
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
      setup(props, { attrs, expose, slots }) {
        expose({ scrollToIndex: virtuosoMock.scrollToIndex });
        return () => {
          virtuosoMock.props = {
            ...props,
            atBottomStateChange: attrs.onAtBottomStateChange,
            rangeChanged: attrs.onRangeChanged,
            startReached: attrs.onStartReached,
            landed: attrs.onLanded,
          };
          const data = props.data as GroupedMessage[];
          // Mirror Virtuoso: itemContent indices live in the shifted space.
          const firstItemIndex = props.firstItemIndex ?? 0;
          return vue.h(
            'div',
            { 'data-testid': 'virtuoso' },
            data.map((item, index) =>
              slots.itemContent?.({ index: index + firstItemIndex, item }),
            ),
          );
        };
      },
    }),
  };
});

function message(id: string): GroupedMessage {
  return {
    message: {
      id,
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

/** 原版 `render(<ScrollPanel … itemContent={(_i, item) => <span>{content}</span>} />)`。 */
function renderPanel(props: Record<string, unknown>): VueWrapper {
  const wrapper = mount(ScrollPanel, {
    attachTo: document.body,
    props: { onLoadMore: () => {}, ...props },
    slots: {
      itemContent: ({ item }: { item: GroupedMessage }) =>
        h('span', item.message.content),
    },
  });
  wrappers.push(wrapper);
  return wrapper;
}

function handleOf(wrapper: VueWrapper): ScrollPanelHandle {
  return wrapper.vm as unknown as ScrollPanelHandle;
}

function getByText(text: string): HTMLElement {
  const matched = [...document.body.querySelectorAll<HTMLElement>('*')].filter(
    (el) =>
      [...el.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join('')
        .trim() === text,
  );
  if (matched.length !== 1) {
    throw new Error(`文本 ${text} 应恰有 1 处，实际 ${matched.length}`);
  }
  return matched[0] as HTMLElement;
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

describe('ScrollPanel', () => {
  afterEach(() => {
    while (wrappers.length > 0) wrappers.pop()?.unmount();
    document.body.innerHTML = '';
    vi.useRealTimers();
    virtuosoMock.scrollToIndex.mockReset();
    virtuosoMock.props = null;
  });

  it('centers a requested item and announces a temporary highlight', async () => {
    vi.useFakeTimers();
    const wrapper = renderPanel({
      items: [message('first'), message('second')],
      hasNextPage: false,
      isFetchingNextPage: false,
    });

    handleOf(wrapper).scrollToIndex(1);
    await nextTick();

    expect(virtuosoMock.scrollToIndex).toHaveBeenCalledWith({
      index: 1,
      align: 'center',
      behavior: 'smooth',
    });
    expect(
      getByText('second').parentElement?.classList.contains('bg-primary/10'),
    ).toBe(true);
    expect(getByText('second').parentElement?.dataset.timelineIndex).toBe('1');
    expect(getByText('已定位到第 2 条消息')).toBeTruthy();

    vi.advanceTimersByTime(1800);
    await nextTick();
    expect(
      getByText('second').parentElement?.classList.contains('bg-primary/10'),
    ).toBe(false);
  });

  it('（补充）定位落定时高亮重新计时：远距离跳转到达后仍能看到 1.8s', async () => {
    vi.useFakeTimers();
    const wrapper = renderPanel({
      items: [message('first'), message('second')],
      hasNextPage: false,
      isFetchingNextPage: false,
    });

    handleOf(wrapper).scrollToIndex(1);
    vi.advanceTimersByTime(1500);
    const landed = virtuosoMock.props?.landed as (_index: number) => void;
    landed(1);
    vi.advanceTimersByTime(1500);
    await nextTick();
    expect(
      getByText('second').parentElement?.classList.contains('bg-primary/10'),
    ).toBe(true);

    vi.advanceTimersByTime(300);
    await nextTick();
    expect(
      getByText('second').parentElement?.classList.contains('bg-primary/10'),
    ).toBe(false);
  });

  it('keeps an in-flight jump from being re-pinned to the latest message', async () => {
    vi.useFakeTimers();
    const onAtBottomChange = vi.fn();
    const wrapper = renderPanel({
      items: [message('first'), message('second')],
      hasNextPage: false,
      isFetchingNextPage: false,
      onAtBottomChange,
    });

    const props = virtuosoMock.props as {
      followOutput: (_atBottom: boolean) => 'auto' | false;
    };
    expect(props.followOutput(true)).toBe('auto');

    handleOf(wrapper).scrollToIndex(0);
    await nextTick();

    expect(onAtBottomChange).toHaveBeenCalledWith(false);
    expect(props.followOutput(true)).toBe(false);

    vi.advanceTimersByTime(900);
    await nextTick();
    expect(props.followOutput(true)).toBe('auto');
  });

  it('resumes bottom following as soon as the user returns to the latest message', async () => {
    vi.useFakeTimers();
    const wrapper = renderPanel({
      items: [message('first'), message('second')],
      hasNextPage: false,
      isFetchingNextPage: false,
    });

    const props = virtuosoMock.props as {
      followOutput: (_atBottom: boolean) => 'auto' | false;
    };
    handleOf(wrapper).scrollToIndex(0);
    await nextTick();
    expect(props.followOutput(true)).toBe(false);

    handleOf(wrapper).scrollToBottom({ smooth: false });
    await nextTick();
    expect(props.followOutput(true)).toBe('auto');
  });

  it('requests older messages from the top edge and reports bottom state changes', async () => {
    const onLoadMore = vi.fn();
    const onAtBottomChange = vi.fn();
    renderPanel({
      items: [message('only')],
      hasNextPage: true,
      isFetchingNextPage: false,
      onLoadMore,
      onAtBottomChange,
    });

    const props = virtuosoMock.props as {
      atBottomStateChange: (_atBottom: boolean) => void;
      startReached: () => void;
    };
    props.atBottomStateChange(false);
    await nextTick();
    props.startReached();
    await nextTick();

    expect(onAtBottomChange).toHaveBeenCalledWith(false);
    expect(onLoadMore).toHaveBeenCalledOnce();
  });

  it('does not request another page while a top-edge request is pending', async () => {
    const onLoadMore = vi.fn();
    renderPanel({
      items: [message('only')],
      hasNextPage: true,
      isFetchingNextPage: true,
      onLoadMore,
    });

    const props = virtuosoMock.props as { startReached: () => void };
    props.startReached();
    await nextTick();

    expect(onLoadMore).not.toHaveBeenCalled();
  });

  it('shifts firstItemIndex when older pages are prepended and keeps it on append', async () => {
    const props = () => virtuosoMock.props as { firstItemIndex: number };
    const wrapper = renderPanel({
      items: [message('b'), message('c')],
      hasNextPage: true,
      isFetchingNextPage: false,
    });
    const initialFirst = props().firstItemIndex;

    await wrapper.setProps({
      items: [message('a'), message('b'), message('c')],
    });
    const prependedFirst = props().firstItemIndex;
    expect(prependedFirst).toBe(initialFirst - 1);

    await wrapper.setProps({
      items: [message('a'), message('b'), message('c'), message('d')],
    });
    expect(props().firstItemIndex).toBe(prependedFirst);
  });

  it('follows new messages only while the scroller is at the bottom', () => {
    renderPanel({
      items: [message('only')],
      hasNextPage: false,
      isFetchingNextPage: false,
    });

    const followOutput = (
      virtuosoMock.props as {
        followOutput: (_atBottom: boolean) => unknown;
      }
    ).followOutput;

    expect(followOutput(true)).toBe('auto');
    expect(followOutput(false)).toBe(false);
  });

  it('hides the jump rail for a short conversation', () => {
    renderPanel({
      items: [message('a'), message('b'), message('c')],
      hasNextPage: false,
      isFetchingNextPage: false,
    });

    expect(document.querySelector('[data-testid="timeline-rail"]')).toBeNull();
  });

  it('widens the rail dashes for the reported range and jumps on click', async () => {
    renderPanel({
      items: Array.from({ length: 8 }, (_e, i) => message(`$${i}`)),
      hasNextPage: false,
      isFetchingNextPage: false,
    });

    const firstItemIndex = (virtuosoMock.props as { firstItemIndex: number })
      .firstItemIndex;
    const props = virtuosoMock.props as {
      rangeChanged: (_range: { endIndex: number; startIndex: number }) => void;
    };
    expect(getByTestId('rail-tick-5').classList.contains('w-2')).toBe(true);

    props.rangeChanged({
      startIndex: firstItemIndex + 4,
      endIndex: firstItemIndex + 6,
    });
    await nextTick();
    expect(getByTestId('rail-tick-5').classList.contains('w-3.5')).toBe(true);

    getByTestId('rail-tick-2').click();
    await nextTick();
    expect(virtuosoMock.scrollToIndex).toHaveBeenCalledWith({
      index: 2,
      align: 'center',
      behavior: 'smooth',
    });
  });
});
