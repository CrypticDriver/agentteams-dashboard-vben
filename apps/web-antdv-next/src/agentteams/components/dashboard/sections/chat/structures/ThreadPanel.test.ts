import type { DisplayMessage } from '@/hooks/use-matrix';

import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { useMatrixStore } from '@/lib/matrix-store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ThreadPanel from './ThreadPanel.vue';

/**
 * 原版没有 ThreadPanel 的测试文件；这些是转写时补的用例（不计入"源测试迁移"条数）。
 * `@/hooks/use-matrix` 的查询 / mutation 与 C4d-1 的 MessageBubble 都是替身。
 */
type Ref<T> = { value: T };

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  edit: vi.fn(),
  redact: vi.fn(),
  refetch: vi.fn(),
  threadArgs: null as [() => unknown, () => unknown] | null,
  bubbles: [] as Record<string, unknown>[],
  state: null as null | {
    data: Ref<undefined | { chunk: unknown[] }>;
    isError: Ref<boolean>;
    isLoading: Ref<boolean>;
    sendError: Ref<Error | null>;
    sendIsError: Ref<boolean>;
    sendPending: Ref<boolean>;
  },
}));

vi.mock('@/hooks/use-matrix', async () => {
  const vue = await import('vue');
  mocks.state = {
    data: vue.ref(undefined),
    isError: vue.ref(false),
    isLoading: vue.ref(false),
    sendError: vue.ref(null),
    sendIsError: vue.ref(false),
    sendPending: vue.ref(false),
  };
  const state = mocks.state;
  return {
    // 替身：事件对象本身就是 DisplayMessage 形状，`skip` 的视为不可展示。
    formatMatrixEvent: (event: { skip?: boolean }, userId: string) =>
      event.skip ? null : { ...event, formattedFor: userId },
    useMatrixThreadMessages: (
      roomId: () => unknown,
      threadId: () => unknown,
    ) => {
      mocks.threadArgs = [roomId, threadId];
      return {
        data: state.data,
        isError: state.isError,
        isLoading: state.isLoading,
        refetch: mocks.refetch,
      };
    },
    useMatrixSendMessage: () => ({
      mutate: mocks.send,
      error: state.sendError,
      isError: state.sendIsError,
      isPending: state.sendPending,
    }),
    useMatrixEditMessage: () => ({ mutateAsync: mocks.edit }),
    useMatrixRedactMessage: () => ({ mutate: mocks.redact }),
  };
});

vi.mock('../views/MessageBubble.vue', async () => {
  const vue = await import('vue');
  return {
    default: vue.defineComponent({
      name: 'MessageBubbleStub',
      props: {
        message: { type: Object, required: true },
        showSender: Boolean,
        isContinuation: Boolean,
        onEdit: { type: Function, default: undefined },
        onDelete: { type: Function, default: undefined },
        onSendConfirmation: { type: Function, default: undefined },
        memberMap: { type: Object, default: undefined },
      },
      setup(props) {
        return () => {
          mocks.bubbles.push({ ...props });
          const message = props.message as DisplayMessage;
          return vue.h(
            'div',
            {
              'data-testid': 'bubble',
              'data-id': message.id,
              'data-show-sender': String(props.showSender),
              'data-continuation': String(props.isContinuation),
            },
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

const root = message('$root', {
  sender: '@alice:example.com',
  senderShort: 'alice',
  content: '根消息',
});

const wrappers: VueWrapper[] = [];

function renderPanel(props: Record<string, unknown> = {}): VueWrapper {
  const wrapper = mount(ThreadPanel, {
    attachTo: document.body,
    props: { roomId: '!room:example.com', rootMessage: root, ...props },
  });
  wrappers.push(wrapper);
  return wrapper;
}

function textarea(): HTMLTextAreaElement {
  return document.querySelector('textarea') as HTMLTextAreaElement;
}

function sendButton(): HTMLButtonElement {
  return [...document.querySelectorAll('button')].find((el) =>
    /发送/.test(el.textContent ?? ''),
  ) as HTMLButtonElement;
}

async function type(value: string): Promise<void> {
  textarea().value = value;
  textarea().dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}

function bubbleProps(id: string): Record<string, unknown> {
  const found = mocks.bubbles.findLast(
    (props) => (props.message as DisplayMessage).id === id,
  );
  if (!found) throw new Error(`没有渲染过 ${id}`);
  return found;
}

const state = () => {
  if (!mocks.state) throw new Error('use-matrix 替身未初始化');
  return mocks.state;
};

beforeEach(() => {
  useMatrixStore.setState({ userId: '@me:example.com', isLoggedIn: true });
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  for (const fn of [mocks.send, mocks.edit, mocks.redact, mocks.refetch]) {
    fn.mockReset();
  }
  mocks.bubbles = [];
  mocks.threadArgs = null;
  const s = state();
  s.data.value = undefined;
  s.isError.value = false;
  s.isLoading.value = false;
  s.sendError.value = null;
  s.sendIsError.value = false;
  s.sendPending.value = false;
  useMatrixStore.setState({ userId: '', isLoggedIn: false });
});

describe('ThreadPanel（转写补充用例）', () => {
  it('按房间与根消息查询话题；根摘要、空态与回复计数', async () => {
    const wrapper = renderPanel({
      memberMap: { '@alice:example.com': 'Alice' },
    });
    expect(mocks.threadArgs?.[0]()).toBe('!room:example.com');
    expect(mocks.threadArgs?.[1]()).toBe('$root');
    expect(document.body.textContent).toContain('AL');
    expect(document.body.textContent).toContain('Alice');
    expect(document.body.textContent).toContain('暂无回复，成为第一个回复的人');
    expect(document.body.textContent).toContain('0 条回复');
    expect(bubbleProps('$root').showSender).toBe(true);

    // 换根消息：查询入参跟着变（原版同一组件实例复用）。
    await wrapper.setProps({ rootMessage: message('$other') });
    expect(mocks.threadArgs?.[1]()).toBe('$other');
  });

  it('加载中 / 失败可重试 / 回复按时间升序且同发送者连续消息折叠', async () => {
    renderPanel();
    state().isLoading.value = true;
    await nextTick();
    expect(document.body.textContent).toContain('加载话题回复...');

    state().isLoading.value = false;
    state().isError.value = true;
    await nextTick();
    expect(document.body.textContent).toContain('话题加载失败');
    [...document.querySelectorAll('button')]
      .find((el) => el.textContent?.trim() === '重试')
      ?.click();
    expect(mocks.refetch).toHaveBeenCalledOnce();

    state().isError.value = false;
    state().data.value = {
      chunk: [
        message('r3', { timestamp: 30, sender: '@bob:example.com' }),
        message('r1', { timestamp: 10 }),
        { skip: true },
        message('r2', { timestamp: 20 }),
      ],
    };
    await nextTick();
    const rendered = [
      ...document.querySelectorAll('[data-testid="bubble"]'),
    ].map((el) => [
      el.dataset.id,
      el.dataset.showSender,
      el.dataset.continuation,
    ]);
    expect(rendered).toEqual([
      ['$root', 'true', 'false'],
      ['r1', 'true', 'false'],
      ['r2', 'false', 'true'],
      ['r3', 'true', 'false'],
    ]);
    expect(document.body.textContent).toContain('3 条回复');
    expect(bubbleProps('r1').message).toMatchObject({
      formattedFor: '@me:example.com',
    });
  });

  it('发送：去空白后带 m.thread 关系，发送后清空；Enter 发送、Shift+Enter 不发送', async () => {
    renderPanel();
    expect(sendButton().disabled).toBe(true);

    await type('  你好  ');
    expect(sendButton().disabled).toBe(false);
    sendButton().click();
    await nextTick();
    expect(mocks.send).toHaveBeenCalledWith({
      roomId: '!room:example.com',
      body: '你好',
      relatesTo: { rel_type: 'm.thread', event_id: '$root' },
    });
    expect(textarea().value).toBe('');

    await type('第二条');
    textarea().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }),
    );
    expect(mocks.send).toHaveBeenCalledTimes(1);
    const enter = new KeyboardEvent('keydown', {
      key: 'Enter',
      cancelable: true,
    });
    textarea().dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(mocks.send).toHaveBeenCalledTimes(2);

    // 发送中：不重复发送，按钮显示"发送中"。
    state().sendPending.value = true;
    await type('第三条');
    expect(sendButton().disabled).toBe(true);
    expect(sendButton().textContent).toContain('发送中');
    textarea().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(mocks.send).toHaveBeenCalledTimes(2);

    state().sendPending.value = false;
    state().sendIsError.value = true;
    state().sendError.value = new Error('M_LIMIT_EXCEEDED');
    await nextTick();
    expect(document.body.textContent).toContain('发送失败: M_LIMIT_EXCEEDED');
  });

  it('未登录：输入框禁用并提示登录，确认卡回复直接回报 false', async () => {
    useMatrixStore.setState({ isLoggedIn: false });
    renderPanel();
    await nextTick();
    expect(textarea().disabled).toBe(true);
    expect(textarea().placeholder).toBe('请先登录后再回复');

    const confirm = bubbleProps('$root').onSendConfirmation as (
      _content: string,
    ) => Promise<boolean>;
    await expect(confirm('确认')).resolves.toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('确认卡回复：@ 到 Worker、带 m.thread 关系，按发送结果回报 true / false', async () => {
    renderPanel({ workerMatrixUserIds: ['@dev:agentteams.io'] });
    const confirm = bubbleProps('$root').onSendConfirmation as (
      _content: string,
      _sender?: string,
    ) => Promise<boolean>;

    const first = confirm('确认', '@dev:agentteams.io');
    const [payload, options] = mocks.send.mock.calls[0] as [
      Record<string, unknown>,
      { onError: () => void; onSuccess: () => void },
    ];
    expect(payload).toMatchObject({
      roomId: '!room:example.com',
      body: '@dev 确认',
      formattedBody:
        '<a href="https://matrix.to/#/%40dev%3Aagentteams.io">dev</a> 确认',
      mentions: { user_ids: ['@dev:agentteams.io'] },
      relatesTo: { rel_type: 'm.thread', event_id: '$root' },
    });
    options.onSuccess();
    await expect(first).resolves.toBe(true);

    const second = confirm('确认');
    (
      mocks.send.mock.calls[1] as [unknown, { onError: () => void }]
    )[1].onError();
    await expect(second).resolves.toBe(false);
  });

  it('编辑 / 删除只对自己的消息生效；删除先确认，失败时显示错误', async () => {
    renderPanel();
    const onEdit = bubbleProps('$root').onEdit as (
      _message: DisplayMessage,
      _content: string,
    ) => Promise<void>;
    const onDelete = bubbleProps('$root').onDelete as (
      _message: DisplayMessage,
    ) => void;
    const mine = message('local-id', { isMe: true, eventId: '$mine' });
    const confirmSpy = vi.spyOn(window, 'confirm');

    await onEdit(message('other'), '改');
    onDelete(message('other'));
    expect(mocks.edit).not.toHaveBeenCalled();
    expect(confirmSpy).not.toHaveBeenCalled();

    await onEdit(mine, '改好了');
    expect(mocks.edit).toHaveBeenCalledWith({
      roomId: '!room:example.com',
      eventId: '$mine',
      body: '改好了',
    });

    confirmSpy.mockReturnValueOnce(false);
    onDelete(mine);
    expect(confirmSpy).toHaveBeenCalledWith(
      '确定删除这条消息吗？此操作不可撤销。',
    );
    expect(mocks.redact).not.toHaveBeenCalled();

    confirmSpy.mockReturnValueOnce(true);
    onDelete(mine);
    const [variables, options] = mocks.redact.mock.calls[0] as [
      unknown,
      { onError: (_err: Error) => void },
    ];
    expect(variables).toEqual({
      roomId: '!room:example.com',
      eventId: '$mine',
    });
    options.onError(new Error('没有权限'));
    await nextTick();
    expect(document.body.textContent).toContain('没有权限');
  });
});
