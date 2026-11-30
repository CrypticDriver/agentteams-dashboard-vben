import type { VueWrapper } from '@vue/test-utils';

import type { GroupedMessage } from '../grouper/MainGrouper';
import type { FollowOutputBehavior, VirtualListHandle } from './ScrollPanel';

import { mount } from '@vue/test-utils';
import { h, nextTick } from 'vue';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import VirtualList from './ScrollPanel-virtual-list.vue';

/**
 * 适配层自己的用例（原版没有对应文件：这些行为在原版里由 react-virtuoso 提供）。
 * virtua 在 jsdom 里量不到尺寸，这里把 `VList` 换成可控几何的替身，只验证适配层的
 * 判定与时序；真实滚动效果仍需浏览器实测。
 */
const ITEM_HEIGHT = 50;

const vlist = vi.hoisted(() => ({
  geometry: { scrollOffset: 0, scrollSize: 0, viewportSize: 0 },
  scrollToIndex: vi.fn(),
  emit: null as ((_event: string, ..._args: unknown[]) => void) | null,
  props: null as null | Record<string, unknown>,
  keys: [] as unknown[],
  shiftAtLengthChange: [] as boolean[],
}));

vi.mock('virtua/vue', async () => {
  const vue = await import('vue');
  return {
    VList: vue.defineComponent({
      name: 'VListMock',
      props: {
        data: { type: Array, required: true },
        bufferSize: { type: Number, default: undefined },
        shift: Boolean,
      },
      emits: ['scroll', 'scrollEnd', 'resize'],
      setup(props, { emit, expose, slots }) {
        vlist.emit = emit as (_event: string, ..._args: unknown[]) => void;
        expose({
          get scrollOffset() {
            return vlist.geometry.scrollOffset;
          },
          get scrollSize() {
            return vlist.geometry.scrollSize;
          },
          get viewportSize() {
            return vlist.geometry.viewportSize;
          },
          findItemIndex: (offset: number) => Math.floor(offset / 50),
          scrollToIndex: vlist.scrollToIndex,
        });
        // 与 virtua 一致：在 data.length 的 pre watcher 里读取 shift。
        vue.watch(
          () => props.data.length,
          () => {
            vlist.shiftAtLengthChange.push(props.shift);
          },
        );
        return () => {
          vlist.props = { ...props };
          vlist.keys = [];
          return vue.h(
            'div',
            { 'data-testid': 'vlist' },
            props.data.map((item, index) => {
              const nodes = slots.default?.({ item, index }) ?? [];
              // 与 virtua 一致：插槽只有一个根节点时取它的 key。
              vlist.keys.push(nodes.length === 1 ? nodes[0]?.key : undefined);
              return nodes;
            }),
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

function messages(count: number, prefix = 'm'): GroupedMessage[] {
  return Array.from({ length: count }, (_e, i) => message(`${prefix}${i}`));
}

const wrappers: VueWrapper[] = [];
const FIRST = 1_000_000;

function renderList(props: Record<string, unknown> = {}): VueWrapper {
  const wrapper = mount(VirtualList, {
    attachTo: document.body,
    props: {
      data: messages(20),
      firstItemIndex: FIRST,
      computeItemKey: (_index: number, item: GroupedMessage) => item.message.id,
      increaseViewportBy: 600,
      atBottomThreshold: 100,
      followOutput: (atBottom: boolean): FollowOutputBehavior =>
        atBottom ? 'auto' : false,
      ...props,
    },
    slots: {
      itemContent: ({ index, item }: { index: number; item: GroupedMessage }) =>
        h('span', { 'data-index': index }, item.message.content),
    },
  });
  wrappers.push(wrapper);
  return wrapper;
}

/** 距底 `distance` 像素、视口 `viewport` 高的几何（内容高 = 条数 × 50）。 */
function place(count: number, distance: number, viewport = 400): void {
  const scrollSize = count * ITEM_HEIGHT;
  vlist.geometry = {
    scrollSize,
    viewportSize: viewport,
    scrollOffset: scrollSize - viewport - distance,
  };
}

async function fire(event: 'resize' | 'scroll' | 'scrollEnd'): Promise<void> {
  vlist.emit?.(event, vlist.geometry.scrollOffset);
  await nextTick();
}

function emitted(wrapper: VueWrapper, event: string): unknown[][] {
  return (wrapper.emitted(event) as undefined | unknown[][]) ?? [];
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  document.body.innerHTML = '';
  vi.useRealTimers();
  vlist.scrollToIndex.mockReset();
  vlist.geometry = { scrollOffset: 0, scrollSize: 0, viewportSize: 0 };
  vlist.emit = null;
  vlist.props = null;
  vlist.keys = [];
  vlist.shiftAtLengthChange = [];
});

describe('ScrollPanel 虚拟列表适配层', () => {
  it('把数据、余量交给 VList，项的 key 取 computeItemKey，插槽下标在移位空间', () => {
    renderList({ data: messages(3) });

    expect(vlist.props?.data).toHaveLength(3);
    expect(vlist.props?.bufferSize).toBe(600);
    expect(vlist.props?.shift).toBe(false);
    expect(vlist.keys).toEqual(['m0', 'm1', 'm2']);
    expect(
      [...document.querySelectorAll('[data-index]')].map(
        (el) => el.dataset.index,
      ),
    ).toEqual([String(FIRST), String(FIRST + 1), String(FIRST + 2)]);
  });

  it('头部前插（firstItemIndex 变化）那次渲染带 shift，尾部追加不带', async () => {
    const wrapper = renderList({ data: messages(3) });

    await wrapper.setProps({
      data: [...messages(2, 'old'), ...messages(3)],
      firstItemIndex: FIRST - 2,
    });
    expect(vlist.shiftAtLengthChange).toEqual([true]);
    // 提交后回到 false，后续的尾部追加不再按前插处理。
    await nextTick();
    expect(vlist.props?.shift).toBe(false);

    await wrapper.setProps({
      data: [...messages(2, 'old'), ...messages(3), message('new')],
    });
    expect(vlist.shiftAtLengthChange).toEqual([true, false]);
  });

  it('贴底阈值是严格小于，状态变化经 50ms 尾随节流后上报', async () => {
    const wrapper = renderList();

    place(20, 100);
    await fire('scroll');
    vi.advanceTimersByTime(49);
    expect(emitted(wrapper, 'atBottomStateChange')).toEqual([]);
    vi.advanceTimersByTime(1);
    // 距底正好 100px：不算贴底。
    expect(emitted(wrapper, 'atBottomStateChange')).toEqual([[false]]);

    place(20, 99);
    await fire('scroll');
    vi.advanceTimersByTime(50);
    expect(emitted(wrapper, 'atBottomStateChange')).toEqual([[false], [true]]);

    // 50ms 内来回翻转只上报最后的值。
    place(20, 300);
    await fire('scroll');
    place(20, 0);
    await fire('scroll');
    vi.advanceTimersByTime(50);
    expect(emitted(wrapper, 'atBottomStateChange')).toEqual([
      [false],
      [true],
      [true],
    ]);
  });

  it('只在条数变化时问 followOutput，贴底才滚到最后一项', async () => {
    const followOutput = vi.fn(
      (atBottom: boolean): FollowOutputBehavior => (atBottom ? 'auto' : false),
    );
    const wrapper = renderList({ followOutput });

    place(20, 0);
    await fire('scroll');
    expect(followOutput).not.toHaveBeenCalled();

    // 条数不变（内容刷新）：不问。
    await wrapper.setProps({ data: messages(20) });
    expect(followOutput).not.toHaveBeenCalled();

    await wrapper.setProps({ data: messages(21) });
    expect(followOutput).toHaveBeenCalledTimes(1);
    expect(followOutput).toHaveBeenLastCalledWith(true);
    expect(vlist.scrollToIndex).toHaveBeenLastCalledWith(20, {
      align: 'end',
      smooth: false,
    });

    // 离开底部后再来新消息：问到 false，不滚。程序化滚动的"进行中"标记先让它过期。
    vi.advanceTimersByTime(200);
    vlist.scrollToIndex.mockClear();
    place(21, 500);
    await fire('scroll');
    await wrapper.setProps({ data: messages(22) });
    expect(followOutput).toHaveBeenLastCalledWith(false);
    expect(vlist.scrollToIndex).not.toHaveBeenCalled();
  });

  it('程序化滚动进行中视同贴底（跳转中的新消息交给 followOutput 决定）', async () => {
    const followOutput = vi.fn((): FollowOutputBehavior => false);
    const wrapper = renderList({ followOutput });
    place(20, 500);
    await fire('scroll');

    (wrapper.vm as unknown as VirtualListHandle).scrollToIndex({
      index: 3,
      align: 'center',
      behavior: 'smooth',
    });
    expect(vlist.scrollToIndex).toHaveBeenLastCalledWith(3, {
      align: 'center',
      smooth: true,
    });
    await wrapper.setProps({ data: messages(21) });
    expect(followOutput).toHaveBeenLastCalledWith(true);

    // 平滑滚动结束（virtua 的 scrollEnd）后恢复按真实贴底状态判断。
    await fire('scrollEnd');
    await wrapper.setProps({ data: messages(22) });
    expect(followOutput).toHaveBeenLastCalledWith(false);
  });

  it('内容刷新后 100ms 内因变高而离底会重新钉底，过了窗口不会', async () => {
    const wrapper = renderList();
    place(20, 0);
    await fire('scroll');

    // 流式消息：同条数的新数据 → 最后一项长高 150px。
    await wrapper.setProps({ data: messages(20) });
    vlist.geometry = { scrollOffset: 600, scrollSize: 1150, viewportSize: 400 };
    await fire('resize');
    expect(vlist.scrollToIndex).toHaveBeenCalledTimes(1);
    expect(vlist.scrollToIndex).toHaveBeenLastCalledWith(19, {
      align: 'end',
      smooth: false,
    });

    // 回到底部；这次变高发生在刷新 100ms 之后 → 不钉。
    vlist.geometry = { scrollOffset: 750, scrollSize: 1150, viewportSize: 400 };
    await fire('scroll');
    await wrapper.setProps({ data: messages(20) });
    vi.advanceTimersByTime(101);
    vlist.geometry = { scrollOffset: 750, scrollSize: 1400, viewportSize: 400 };
    await fire('resize');
    expect(vlist.scrollToIndex).toHaveBeenCalledTimes(1);
  });

  it('因视口变矮而离底时重新钉底', async () => {
    renderList();
    place(20, 0, 400);
    await fire('scroll');

    // 输入框长高：视口 400 → 250，滚动位置不变 → 距底 150。
    vlist.geometry = { scrollOffset: 600, scrollSize: 1000, viewportSize: 250 };
    await fire('resize');
    expect(vlist.scrollToIndex).toHaveBeenCalledTimes(1);
    expect(vlist.scrollToIndex).toHaveBeenLastCalledWith(19, {
      align: 'end',
      smooth: false,
    });
  });

  it('首项进入上方余量时触发 startReached：200ms 节流、同一首项只触发一次、前插后可再触发', async () => {
    const wrapper = renderList({ data: messages(40) });

    // 离顶 700px：首项不在"视口 + 600px"内。
    vlist.geometry = { scrollOffset: 700, scrollSize: 2000, viewportSize: 400 };
    await fire('scroll');
    vi.advanceTimersByTime(200);
    expect(emitted(wrapper, 'startReached')).toHaveLength(0);

    vlist.geometry = { scrollOffset: 600, scrollSize: 2000, viewportSize: 400 };
    await fire('scroll');
    vi.advanceTimersByTime(199);
    expect(emitted(wrapper, 'startReached')).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(emitted(wrapper, 'startReached')).toHaveLength(1);

    // 同一首项：再滚到顶也不重复触发。
    vlist.geometry = { scrollOffset: 0, scrollSize: 2000, viewportSize: 400 };
    await fire('scroll');
    vi.advanceTimersByTime(200);
    expect(emitted(wrapper, 'startReached')).toHaveLength(1);

    // 前插一页后首项换了，仍在顶部 → 再触发一次。
    await wrapper.setProps({
      data: [...messages(10, 'old'), ...messages(40)],
      firstItemIndex: FIRST - 10,
    });
    vi.advanceTimersByTime(200);
    expect(emitted(wrapper, 'startReached')).toHaveLength(2);
  });

  it('rangeChanged 报告含余量的移位下标范围，范围不变不重复报告', async () => {
    const wrapper = renderList({ data: messages(100) });

    // 视口 [2000, 2400]，上下各 600 → [1400, 3000] → 第 28..60 项。
    vlist.geometry = {
      scrollOffset: 2000,
      scrollSize: 5000,
      viewportSize: 400,
    };
    await fire('scroll');
    expect(emitted(wrapper, 'rangeChanged')).toEqual([
      [{ startIndex: FIRST + 28, endIndex: FIRST + 60 }],
    ]);

    vlist.geometry = {
      scrollOffset: 2010,
      scrollSize: 5000,
      viewportSize: 400,
    };
    await fire('scroll');
    expect(emitted(wrapper, 'rangeChanged')).toHaveLength(1);

    // 贴底：结束下标夹到最后一项。
    vlist.geometry = {
      scrollOffset: 4600,
      scrollSize: 5000,
      viewportSize: 400,
    };
    await fire('scroll');
    expect(emitted(wrapper, 'rangeChanged')[1]).toEqual([
      { startIndex: FIRST + 80, endIndex: FIRST + 99 },
    ]);
  });

  it('scrollToIndex 把 Virtuoso 风格的定位参数翻成 virtua 的调用', () => {
    const wrapper = renderList({ data: messages(5) });
    const handle = wrapper.vm as unknown as VirtualListHandle;

    handle.scrollToIndex({ index: 2 });
    expect(vlist.scrollToIndex).toHaveBeenLastCalledWith(2, {
      align: 'start',
      smooth: false,
    });
    handle.scrollToIndex({ index: 'LAST', align: 'end', behavior: 'auto' });
    expect(vlist.scrollToIndex).toHaveBeenLastCalledWith(4, {
      align: 'end',
      smooth: false,
    });
    handle.scrollToIndex({ index: 1, align: 'center', behavior: 'smooth' });
    expect(vlist.scrollToIndex).toHaveBeenLastCalledWith(1, {
      align: 'center',
      smooth: true,
    });
  });
});
