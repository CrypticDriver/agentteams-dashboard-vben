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
  /** 滚动容器（VList 根节点）上的原生 `scrollTo`。 */
  nativeScrollTo: vi.fn(),
  /** 目标上方的项长高了多少（所有项的偏移整体下移）。 */
  offsetShift: 0,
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
          getItemOffset: (index: number) => index * 50 + vlist.offsetShift,
          getItemSize: () => 50,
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
  // jsdom 的元素没有 scrollTo；真实浏览器里滚动容器就是 VList 的根节点。
  (scroller().element as HTMLElement).scrollTo = vlist.nativeScrollTo;
  return wrapper;
}

function scroller() {
  const wrapper = wrappers.at(-1);
  if (!wrapper) throw new Error('还没有挂载列表');
  return wrapper.find('[data-testid="vlist"]');
}

function handleOf(wrapper: VueWrapper): VirtualListHandle {
  return wrapper.vm as unknown as VirtualListHandle;
}

/** 视口 400、滚到 `scrollOffset` 的几何（内容高 = 条数 × 50）。 */
function placeAt(count: number, scrollOffset: number): void {
  vlist.geometry = {
    scrollOffset,
    scrollSize: count * ITEM_HEIGHT,
    viewportSize: 400,
  };
}

/** 过一帧：落点复核排在 requestAnimationFrame 里。 */
async function nextFrame(): Promise<void> {
  vi.advanceTimersByTime(16);
  await nextTick();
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
  vlist.nativeScrollTo.mockReset();
  vlist.offsetShift = 0;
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

  it('正滚向最后一项时视同贴底；往别处定位的途中不算', async () => {
    const followOutput = vi.fn((): FollowOutputBehavior => false);
    const wrapper = renderList({ followOutput });
    place(20, 500);
    await fire('scroll');

    handleOf(wrapper).scrollToIndex({ index: 'LAST', align: 'end' });
    await wrapper.setProps({ data: messages(21) });
    expect(followOutput).toHaveBeenLastCalledWith(true);

    // 程序化滚动稳定 150ms 后结束，恢复按真实贴底状态判断。
    vi.advanceTimersByTime(150);
    await wrapper.setProps({ data: messages(22) });
    expect(followOutput).toHaveBeenLastCalledWith(false);

    // 往别处定位：途中来了新消息，不当成贴底。
    handleOf(wrapper).scrollToIndex({
      index: 3,
      align: 'center',
      behavior: 'smooth',
    });
    await wrapper.setProps({ data: messages(23) });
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
    const handle = handleOf(wrapper);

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
    // 列表还没量到视口（首开）：平滑请求也按瞬时定位，绝不把 smooth 交给 virtua。
    handle.scrollToIndex({ index: 1, align: 'center', behavior: 'smooth' });
    expect(vlist.scrollToIndex).toHaveBeenLastCalledWith(1, {
      align: 'center',
      smooth: false,
    });
    expect(vlist.nativeScrollTo).not.toHaveBeenCalled();
  });

  describe('平滑定位', () => {
    it('目标在挂载范围内：原生平滑滚到算出的位置，停稳后复核并报告落定', async () => {
      const wrapper = renderList({ data: messages(100) });
      // 视口 [2000, 2400]，挂载范围含余量是第 28..60 项。
      placeAt(100, 2000);
      await fire('scroll');

      handleOf(wrapper).scrollToIndex({
        index: 50,
        align: 'center',
        behavior: 'smooth',
      });
      // 居中：50 × 50 + (50 − 400) / 2 = 2325。
      expect(vlist.nativeScrollTo).toHaveBeenCalledExactlyOnceWith({
        behavior: 'smooth',
        top: 2325,
      });
      expect(vlist.scrollToIndex).not.toHaveBeenCalled();

      placeAt(100, 2325);
      await fire('scroll');
      expect(emitted(wrapper, 'landed')).toEqual([]);
      await fire('scrollEnd');
      await nextFrame();
      expect(emitted(wrapper, 'landed')).toEqual([[50]]);
      expect(vlist.scrollToIndex).not.toHaveBeenCalled();
    });

    it('目标不在挂载范围内：瞬时定位，列表稳定 150ms 后报告落定', async () => {
      const wrapper = renderList({ data: messages(100) });
      placeAt(100, 2000);
      await fire('scroll');

      handleOf(wrapper).scrollToIndex({
        index: 5,
        align: 'center',
        behavior: 'smooth',
      });
      expect(vlist.nativeScrollTo).not.toHaveBeenCalled();
      expect(vlist.scrollToIndex).toHaveBeenCalledExactlyOnceWith(5, {
        align: 'center',
        smooth: false,
      });

      placeAt(100, 75);
      await fire('scroll');
      // 稳定 150ms 才算滚完，再过一帧复核。
      vi.advanceTimersByTime(149);
      await nextTick();
      expect(emitted(wrapper, 'landed')).toEqual([]);
      vi.advanceTimersByTime(1);
      await nextFrame();
      expect(emitted(wrapper, 'landed')).toEqual([[5]]);
      expect(vlist.scrollToIndex).toHaveBeenCalledTimes(1);
    });

    it('已经在位：不滚动，直接报告落定', async () => {
      const wrapper = renderList({ data: messages(100) });
      placeAt(100, 2325);
      await fire('scroll');

      handleOf(wrapper).scrollToIndex({
        index: 50,
        align: 'center',
        behavior: 'smooth',
      });
      await nextFrame();
      expect(vlist.nativeScrollTo).not.toHaveBeenCalled();
      expect(vlist.scrollToIndex).not.toHaveBeenCalled();
      expect(emitted(wrapper, 'landed')).toEqual([[50]]);
    });

    it('途中上方的项长高把目标挤偏：停稳后补瞬时定位，最多两次', async () => {
      const wrapper = renderList({ data: messages(100) });
      placeAt(100, 2000);
      await fire('scroll');
      handleOf(wrapper).scrollToIndex({
        index: 50,
        align: 'center',
        behavior: 'smooth',
      });

      // 滚到了起跳时算的 2325，但途中上方长高 200px，目标现在该在 2525。
      vlist.offsetShift = 200;
      vlist.geometry = {
        scrollOffset: 2325,
        scrollSize: 5200,
        viewportSize: 400,
      };
      await fire('scroll');
      await fire('scrollEnd');
      await nextFrame();
      expect(vlist.scrollToIndex).toHaveBeenCalledExactlyOnceWith(50, {
        align: 'center',
        smooth: false,
      });
      expect(emitted(wrapper, 'landed')).toEqual([]);

      // 第一次补完又被挤偏 → 再补一次；第三次不再补，照常收尾。
      vi.advanceTimersByTime(150);
      await nextFrame();
      expect(vlist.scrollToIndex).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(150);
      await nextFrame();
      expect(vlist.scrollToIndex).toHaveBeenCalledTimes(2);
      expect(emitted(wrapper, 'landed')).toEqual([[50]]);
    });

    it('途中头部前插：目标仍是同一项，落定报告的是它的新下标', async () => {
      const wrapper = renderList({ data: messages(100) });
      placeAt(100, 2000);
      await fire('scroll');
      handleOf(wrapper).scrollToIndex({
        index: 5,
        align: 'center',
        behavior: 'smooth',
      });

      await wrapper.setProps({
        data: [...messages(10, 'old'), ...messages(100)],
        firstItemIndex: FIRST - 10,
      });
      // 前插后目标是第 15 项：15 × 50 − 175 = 575，列表已被 virtua 保持在位。
      placeAt(110, 575);
      await fire('scroll');
      vi.advanceTimersByTime(150);
      await nextFrame();
      expect(emitted(wrapper, 'landed')).toEqual([[15]]);
      expect(vlist.scrollToIndex).toHaveBeenCalledTimes(1);
    });

    it('落定之前不报 startReached，落定后补查', async () => {
      const wrapper = renderList({ data: messages(100) });
      placeAt(100, 2000);
      await fire('scroll');
      vi.advanceTimersByTime(200);

      handleOf(wrapper).scrollToIndex({
        index: 0,
        align: 'center',
        behavior: 'smooth',
      });
      placeAt(100, 0);
      await fire('scroll');
      // 距上次程序化滚动 150ms 才算稳定；触顶检查（200ms 节流）在落定后才放行。
      vi.advanceTimersByTime(140);
      await fire('resize');
      vi.advanceTimersByTime(140);
      expect(emitted(wrapper, 'startReached')).toHaveLength(0);
      vi.advanceTimersByTime(10);
      await nextFrame();
      expect(emitted(wrapper, 'landed')).toEqual([[0]]);
      expect(emitted(wrapper, 'startReached')).toHaveLength(0);
      vi.advanceTimersByTime(200);
      expect(emitted(wrapper, 'startReached')).toHaveLength(1);
    });

    it('往别处定位的途中视口变矮（搜索条弹出）不回底', async () => {
      const wrapper = renderList({ data: messages(100) });
      place(100, 0, 400);
      await fire('scroll');

      handleOf(wrapper).scrollToIndex({
        index: 5,
        align: 'center',
        behavior: 'smooth',
      });
      vlist.scrollToIndex.mockClear();
      vlist.geometry = {
        scrollOffset: 4600,
        scrollSize: 5000,
        viewportSize: 250,
      };
      await fire('resize');
      expect(vlist.scrollToIndex).not.toHaveBeenCalled();
    });

    it.each([
      ['滚轮', 'wheel', {}],
      ['触摸', 'touchstart', {}],
      ['翻页键', 'keydown', { key: 'PageUp' }],
      ['按住滚动条', 'pointerdown', {}],
    ])(
      '用户自己滚（%s）就放弃目标：不复核、不报告落定',
      async (_name, type, init) => {
        const wrapper = renderList({ data: messages(100) });
        placeAt(100, 2000);
        await fire('scroll');
        handleOf(wrapper).scrollToIndex({
          index: 50,
          align: 'center',
          behavior: 'smooth',
        });

        await scroller().trigger(type, init);
        placeAt(100, 2100);
        await fire('scroll');
        await fire('scrollEnd');
        await nextFrame();
        vi.advanceTimersByTime(1200);
        await nextFrame();
        expect(vlist.scrollToIndex).not.toHaveBeenCalled();
        expect(emitted(wrapper, 'landed')).toEqual([]);
      },
    );

    it('平滑动画途中用户自己滚：把动画停在当前位置，不让它把用户的位移盖回去', async () => {
      const wrapper = renderList({ data: messages(100) });
      placeAt(100, 2000);
      await fire('scroll');
      handleOf(wrapper).scrollToIndex({
        index: 50,
        align: 'center',
        behavior: 'smooth',
      });
      expect(vlist.nativeScrollTo).toHaveBeenCalledTimes(1);

      scroller().element.scrollTop = 1100;
      await scroller().trigger('wheel');
      expect(vlist.nativeScrollTo).toHaveBeenLastCalledWith({
        behavior: 'instant',
        top: 1100,
      });

      await scroller().trigger('wheel');
      expect(vlist.nativeScrollTo).toHaveBeenCalledTimes(2);
    });

    it('无关按键、点在消息上不算用户在滚', async () => {
      const wrapper = renderList({ data: messages(100) });
      placeAt(100, 2000);
      await fire('scroll');
      handleOf(wrapper).scrollToIndex({
        index: 50,
        align: 'center',
        behavior: 'smooth',
      });

      await scroller().trigger('keydown', { key: 'a' });
      await scroller().find('[data-index]').trigger('pointerdown');
      placeAt(100, 2325);
      await fire('scroll');
      await fire('scrollEnd');
      await nextFrame();
      expect(emitted(wrapper, 'landed')).toEqual([[50]]);
    });

    it('滚动期间点在消息上（事件目标落到滚动容器自己）不算，按在滚动条槽里才算', async () => {
      const wrapper = renderList({ data: messages(100) });
      const el = scroller().element as HTMLElement;
      // 滚动条占 15px：内容区宽 385。
      Object.defineProperty(el, 'offsetWidth', { value: 400 });
      Object.defineProperty(el, 'clientWidth', { value: 385 });
      const press = (offsetX: number) => {
        const event = new MouseEvent('pointerdown', { bubbles: true });
        Object.defineProperty(event, 'offsetX', { value: offsetX });
        el.dispatchEvent(event);
      };
      placeAt(100, 2000);
      await fire('scroll');
      const jump = () =>
        handleOf(wrapper).scrollToIndex({
          index: 50,
          align: 'center',
          behavior: 'smooth',
        });

      jump();
      press(200);
      placeAt(100, 2325);
      await fire('scroll');
      await fire('scrollEnd');
      await nextFrame();
      expect(emitted(wrapper, 'landed')).toEqual([[50]]);

      placeAt(100, 2000);
      await fire('scroll');
      jump();
      press(390);
      placeAt(100, 2325);
      await fire('scroll');
      await fire('scrollEnd');
      await nextFrame();
      expect(emitted(wrapper, 'landed')).toEqual([[50]]);
    });

    it('上一次瞬时定位还没稳定时来的平滑请求：改走瞬时定位，不和 virtua 的重试抢位置', async () => {
      const wrapper = renderList({ data: messages(100) });
      placeAt(100, 2000);
      await fire('scroll');
      handleOf(wrapper).scrollToIndex({ index: 40, behavior: 'auto' });

      handleOf(wrapper).scrollToIndex({
        index: 50,
        align: 'center',
        behavior: 'smooth',
      });
      expect(vlist.nativeScrollTo).not.toHaveBeenCalled();
      expect(vlist.scrollToIndex).toHaveBeenLastCalledWith(50, {
        align: 'center',
        smooth: false,
      });

      placeAt(100, 2325);
      await fire('scroll');
      vi.advanceTimersByTime(150);
      await nextFrame();
      expect(emitted(wrapper, 'landed')).toEqual([[50]]);
    });

    it('平滑滚动起跳后一直等不到滚动结束：1s 后照常复核，偏了就补瞬时定位', async () => {
      const wrapper = renderList({ data: messages(100) });
      placeAt(100, 2000);
      await fire('scroll');
      handleOf(wrapper).scrollToIndex({
        index: 50,
        align: 'center',
        behavior: 'smooth',
      });

      // 复核排在超时后的下一帧。
      vi.advanceTimersByTime(980);
      await nextFrame();
      expect(vlist.scrollToIndex).not.toHaveBeenCalled();
      vi.advanceTimersByTime(4);
      await nextFrame();
      expect(vlist.scrollToIndex).toHaveBeenCalledExactlyOnceWith(50, {
        align: 'center',
        smooth: false,
      });

      placeAt(100, 2325);
      await fire('scroll');
      vi.advanceTimersByTime(150);
      await nextFrame();
      expect(emitted(wrapper, 'landed')).toEqual([[50]]);
    });

    it('复核时列表量不到视口（被隐藏）：留着目标，视口回来后再复核', async () => {
      const wrapper = renderList({ data: messages(100) });
      placeAt(100, 2000);
      await fire('scroll');
      handleOf(wrapper).scrollToIndex({
        index: 5,
        align: 'center',
        behavior: 'smooth',
      });

      vlist.geometry = { scrollOffset: 0, scrollSize: 0, viewportSize: 0 };
      vi.advanceTimersByTime(150);
      await nextFrame();
      expect(emitted(wrapper, 'landed')).toEqual([]);

      placeAt(100, 75);
      await fire('resize');
      await nextFrame();
      expect(emitted(wrapper, 'landed')).toEqual([[5]]);
      expect(vlist.scrollToIndex).toHaveBeenCalledTimes(1);
    });

    it('平滑滚到最后一项：途中算在跟随输出，停稳后不报告落定', async () => {
      const followOutput = vi.fn((): FollowOutputBehavior => false);
      const wrapper = renderList({ data: messages(100), followOutput });
      // 距底 300：不算贴底。
      place(100, 300);
      await fire('scroll');
      handleOf(wrapper).scrollToIndex({
        index: 'LAST',
        align: 'end',
        behavior: 'smooth',
      });
      // 末项贴底：99 × 50 + 50 − 400 = 4600。
      expect(vlist.nativeScrollTo).toHaveBeenCalledExactlyOnceWith({
        behavior: 'smooth',
        top: 4600,
      });

      // 途中来了新消息：目标跟着变成新的最后一项。
      await wrapper.setProps({ data: messages(101) });
      expect(followOutput).toHaveBeenLastCalledWith(true);
      place(101, 0);
      await fire('scroll');
      await fire('scrollEnd');
      await nextFrame();
      expect(emitted(wrapper, 'landed')).toEqual([]);
      expect(vlist.scrollToIndex).not.toHaveBeenCalled();
    });

    it('平滑滚向最后一项的途中视口变矮：照常回底', async () => {
      const wrapper = renderList({ data: messages(100) });
      // 距底 50：算贴底，但离落点还有 50px，会起跳。
      place(100, 50);
      await fire('scroll');
      handleOf(wrapper).scrollToIndex({
        index: 'LAST',
        align: 'end',
        behavior: 'smooth',
      });
      expect(vlist.nativeScrollTo).toHaveBeenCalledTimes(1);

      vlist.geometry = {
        scrollOffset: 4600,
        scrollSize: 5000,
        viewportSize: 250,
      };
      await fire('resize');
      expect(vlist.scrollToIndex).toHaveBeenCalledExactlyOnceWith(99, {
        align: 'end',
        smooth: false,
      });
      expect(emitted(wrapper, 'landed')).toEqual([]);
    });

    it('用户放弃目标后补查触顶', async () => {
      const wrapper = renderList({ data: messages(100) });
      placeAt(100, 2000);
      await fire('scroll');
      vi.advanceTimersByTime(200);
      handleOf(wrapper).scrollToIndex({
        index: 0,
        align: 'center',
        behavior: 'smooth',
      });
      placeAt(100, 0);
      await fire('scroll');
      // 列表还在变：定位没落定，触顶检查到点也不报。
      vi.advanceTimersByTime(140);
      await fire('resize');
      vi.advanceTimersByTime(140);
      await fire('resize');
      vi.advanceTimersByTime(140);
      expect(emitted(wrapper, 'startReached')).toHaveLength(0);

      await scroller().trigger('wheel');
      vi.advanceTimersByTime(200);
      expect(emitted(wrapper, 'startReached')).toHaveLength(1);
      expect(emitted(wrapper, 'landed')).toEqual([]);
    });
  });
});
