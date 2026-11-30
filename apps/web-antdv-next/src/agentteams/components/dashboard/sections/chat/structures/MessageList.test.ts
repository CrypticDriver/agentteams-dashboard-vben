import type { DisplayMessage } from '@/hooks/use-matrix';

import type { VueWrapper } from '@vue/test-utils';

import type {
  ChatSystemNotice,
  LocalOutboundMessage,
  MessageListHandle,
} from './MessageList';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import MessageList from './MessageList.vue';

/**
 * 原版没有 MessageList 的测试文件；这些是转写时补的用例（不计入"源测试迁移"条数），
 * 盯住几处逻辑：顶部分页四态、`scrollToEvent` 的时间线下标（含未读分割线的 +1）、
 * 系统提示的倒计时与事件、本地在途消息、回调原样透传给 EventTile。
 * 虚拟列表与 EventTile 都是替身；真实滚动效果不在这里验证。
 */
const mocks = vi.hoisted(() => ({
  scrollToIndex: vi.fn(),
  tiles: [] as Record<string, unknown>[],
}));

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
        expose({ scrollToIndex: mocks.scrollToIndex });
        return () =>
          vue.h(
            'div',
            { 'data-testid': 'virtuoso' },
            props.data.map((item, index) =>
              slots.itemContent?.({
                index: index + (props.firstItemIndex ?? 0),
                item,
              }),
            ),
          );
      },
    }),
  };
});

// C4d-1 的 EventTile 用替身：只声明 MessageList 会传的 props，并把收到的记下来。
vi.mock('../views/EventTile', async () => {
  const vue = await import('vue');
  return {
    EventTile: vue.defineComponent({
      name: 'EventTileStub',
      props: {
        _message: { type: Object, required: true },
        showSender: Boolean,
        isContinuation: Boolean,
        onReply: { type: Function, default: undefined },
        onCopy: { type: Function, default: undefined },
        onOpenThread: { type: Function, default: undefined },
        onEdit: { type: Function, default: undefined },
        onDelete: { type: Function, default: undefined },
        onResend: { type: Function, default: undefined },
        onCancel: { type: Function, default: undefined },
        onSendConfirmation: { type: Function, default: undefined },
        onOpenWorkerFiles: { type: Function, default: undefined },
        memberMap: { type: Object, default: undefined },
        readReceipts: { type: Object, default: undefined },
        currentUserId: { type: String, default: undefined },
        senderStatus: { type: String, default: undefined },
        onOpenWorkerChats: { type: Function, default: undefined },
      },
      setup(props) {
        return () => {
          mocks.tiles.push({ ...props });
          const message = props._message as DisplayMessage;
          return vue.h(
            'div',
            { 'data-testid': 'tile', 'data-id': message.id },
            message.content,
          );
        };
      },
    }),
  };
});

function message(
  id: string,
  extra: Partial<DisplayMessage> = {},
): DisplayMessage {
  return {
    id,
    sender: '@user:example.com',
    senderShort: 'user',
    content: id,
    timestamp: 0,
    type: 'm.text',
    isMe: false,
    ...extra,
  };
}

const wrappers: VueWrapper[] = [];

function renderList(props: Record<string, unknown> = {}): VueWrapper {
  const wrapper = mount(MessageList, {
    attachTo: document.body,
    props: {
      messages: [],
      hasNextPage: false,
      isFetchingNextPage: false,
      loading: false,
      _canSend: true,
      _onSend: () => {},
      ...props,
    },
  });
  wrappers.push(wrapper);
  return wrapper;
}

function tileIds(): (null | string)[] {
  return [...document.querySelectorAll('[data-testid="tile"]')].map(
    (el) => el.dataset.id,
  );
}

function lastTile(id: string): Record<string, unknown> {
  const tile = mocks.tiles.findLast(
    (props) => (props._message as DisplayMessage).id === id,
  );
  if (!tile) throw new Error(`没有渲染过 ${id}`);
  return tile;
}

function buttonTitled(title: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`button[title="${title}"]`);
  if (!el) throw new Error(`找不到按钮 ${title}`);
  return el;
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  document.body.innerHTML = '';
  vi.useRealTimers();
  mocks.scrollToIndex.mockReset();
  mocks.tiles = [];
});

describe('MessageList（转写补充用例）', () => {
  it('顶部分页状态：加载中 / 可加载（点击发 loadMore）/ 已到最早 / 空列表', async () => {
    const wrapper = renderList({
      messages: [message('a')],
      isFetchingNextPage: true,
      hasNextPage: true,
    });
    expect(document.body.textContent).toContain('正在加载更早的消息...');

    await wrapper.setProps({ isFetchingNextPage: false });
    const more = [...document.querySelectorAll('button')].find(
      (el) => el.textContent?.trim() === '加载更早消息',
    );
    more?.click();
    expect(wrapper.emitted('loadMore')).toHaveLength(1);

    await wrapper.setProps({ hasNextPage: false });
    expect(document.body.textContent).toContain('已经到最早的消息了');

    await wrapper.setProps({ messages: [] });
    expect(document.body.textContent).not.toContain('已经到最早的消息了');
    expect(document.body.textContent).toContain('还没有消息');
    expect(document.body.textContent).toContain('发送第一条消息开始对话');
  });

  it('scrollToEvent 用时间线下标（未读分割线之后 +1），按 id / eventId / sourceEventIds 命中', async () => {
    const wrapper = renderList({
      messages: [
        message('m1'),
        message('m2', { eventId: '$e2' }),
        message('m3', { sourceEventIds: ['$s3a', '$s3b'] }),
      ],
      readEventId: 'm1',
    });
    await nextTick();
    const handle = wrapper.vm as unknown as MessageListHandle;
    const jump = (index: number) => ({
      index,
      align: 'center',
      behavior: 'smooth',
    });

    // 时间线：m1、未读分割线、m2、m3。
    expect(handle.scrollToEvent('m1')).toBe(true);
    expect(mocks.scrollToIndex).toHaveBeenLastCalledWith(jump(0));
    expect(handle.scrollToEvent('$e2')).toBe(true);
    expect(mocks.scrollToIndex).toHaveBeenLastCalledWith(jump(2));
    expect(handle.scrollToEvent('$s3b')).toBe(true);
    expect(mocks.scrollToIndex).toHaveBeenLastCalledWith(jump(3));

    mocks.scrollToIndex.mockClear();
    expect(handle.scrollToEvent('missing')).toBe(false);
    expect(mocks.scrollToIndex).not.toHaveBeenCalled();

    // 其余句柄方法原样转发。
    handle.scrollToBottom({ smooth: false });
    expect(mocks.scrollToIndex).toHaveBeenLastCalledWith({
      index: 3,
      align: 'end',
      behavior: 'auto',
    });
    expect(wrapper.emitted('atBottomChange')?.at(-1)).toEqual([true]);
  });

  it('回调与上下文原样透传给 EventTile，senderStatus 按发送者取', async () => {
    const onReply = vi.fn();
    const onEdit = vi.fn();
    renderList({
      messages: [message('m1', { sender: '@worker:agentteams.io' })],
      onReply,
      onEdit,
      memberMap: { '@worker:agentteams.io': 'Worker' },
      currentUserId: '@me:example.com',
      senderStatusMap: { '@worker:agentteams.io': 'running' },
    });
    await nextTick();

    const tile = lastTile('m1');
    expect(tile.onReply).toBe(onReply);
    expect(tile.onEdit).toBe(onEdit);
    // 没传的回调保持 undefined（EventTile 以此决定按钮是否出现）。
    expect(tile.onDelete).toBeUndefined();
    expect(tile.onOpenThread).toBeUndefined();
    expect(tile.memberMap).toEqual({ '@worker:agentteams.io': 'Worker' });
    expect(tile.currentUserId).toBe('@me:example.com');
    expect(tile.senderStatus).toBe('running');
    expect(tile.showSender).toBe(true);
    expect(tile.isContinuation).toBe(false);
  });

  it('本地在途消息渲染在时间线之外，只带删除 / 重发 / 取消', async () => {
    const onReply = vi.fn();
    const onDelete = vi.fn();
    const onResend = vi.fn();
    const onCancel = vi.fn();
    const local: LocalOutboundMessage = {
      clientId: 'local-1',
      sender: '@me:example.com',
      senderShort: 'me',
      content: 'pending',
      timestamp: 1,
      status: 'sending',
    };
    renderList({
      messages: [message('m1')],
      localMessages: [local],
      onReply,
      onDelete,
      onResend,
      onCancel,
    });
    await nextTick();

    expect(tileIds()).toEqual(['m1', 'local-1']);
    const tile = lastTile('local-1');
    expect(tile._message).toMatchObject({
      id: 'local-1',
      isMe: true,
      status: 'sending',
      type: 'm.text',
    });
    expect(tile.showSender).toBe(true);
    expect(tile.isContinuation).toBe(false);
    expect(tile.onDelete).toBe(onDelete);
    expect(tile.onResend).toBe(onResend);
    expect(tile.onCancel).toBe(onCancel);
    expect(tile.onReply).toBeUndefined();
    expect(
      document
        .querySelector('[data-testid="virtuoso"]')
        ?.querySelector('[data-id="local-1"]'),
    ).toBeNull();
  });

  it('系统提示：限流倒计时每 250ms 刷新、到点自动发 retryNotice；重试 / 关闭按钮发对应事件', async () => {
    vi.useFakeTimers();
    const rateLimited: ChatSystemNotice = {
      id: 1,
      kind: 'rate-limited',
      message: '发送过于频繁',
      createdAt: 0,
      retryAfterMs: 2000,
      autoRetry: true,
    };
    const failed: ChatSystemNotice = {
      id: 2,
      kind: 'error',
      message: '发送失败',
      createdAt: 0,
      autoRetry: false,
    };
    const wrapper = renderList({
      messages: [message('m1')],
      notices: [rateLimited, failed],
    });
    await nextTick();

    expect(document.body.textContent).toContain('发送过于频繁');
    expect(document.body.textContent).toContain('2s');
    // 非限流提示不显示倒计时。
    expect(document.body.textContent?.match(/\ds/g)).toHaveLength(1);

    vi.advanceTimersByTime(1250);
    await nextTick();
    expect(document.body.textContent).toContain('1s');
    expect(wrapper.emitted('retryNotice')).toBeUndefined();

    vi.advanceTimersByTime(750);
    await nextTick();
    expect(wrapper.emitted('retryNotice')).toEqual([[rateLimited]]);
    // 到点后定时器已停，不会重复触发。
    vi.advanceTimersByTime(1000);
    expect(wrapper.emitted('retryNotice')).toHaveLength(1);

    const retryButtons = document.querySelectorAll<HTMLElement>(
      'button[title="重新发送"]',
    );
    retryButtons[1]?.click();
    expect(wrapper.emitted('retryNotice')?.at(-1)).toEqual([failed]);

    buttonTitled('关闭').click();
    expect(wrapper.emitted('dismissNotice')).toEqual([[rateLimited]]);
  });
});
