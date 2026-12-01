import type { ChatRoomProps } from './ChatRoom';

import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick } from 'vue';

import {
  cleanup as cleanupDom,
  keydown,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import {
  __resetRouterBridgeForTests,
  setHash as setVirtualHash,
} from '@/core/router-bridge';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useMatrixStore } from '@/lib/matrix-store';
import { roomHash } from '@/lib/nav-hash';
import { flushRouter, setupTestRouter } from '@/shell/test-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  resetRoomSearchDeepLinkForTests,
  takeRoomSearchDeepLink,
} from './ChatRoom';
import ChatRoom from './ChatRoom.vue';
import { ChatProvider } from './ChatStore';

/**
 * 迁移自 ChatRoom.test.tsx（13 条，条数与断言不变）。与原版测试写法的差别：
 * - 虚拟列表替身换成 `ScrollPanel-virtual-list.vue`（原版 mock 的是 react-virtuoso），
 *   原版读替身的 `atBottomStateChange` prop，这里是替身 emit 同名事件；
 * - `@/hooks/use-matrix` 的替身返回 ref 形状（vue-query 的结果对象）；
 * - 深链三条：原版用 `history.replaceState` 改真实 hash，这里走路由桥的虚拟 hash。
 */
const mocks = vi.hoisted(() => {
  const sendReceiptMutate = vi.fn();
  const setReadMarkerMutate = vi.fn();
  const sendMutate = vi.fn();
  const roomMessagesChunk: unknown[] = [
    {
      event_id: '$old',
      sender: '@peer:test',
      type: 'm.room.message',
      origin_server_ts: 1000,
      content: { msgtype: 'm.text', body: '第一条' },
    },
    {
      event_id: '$new',
      sender: '@peer:test',
      type: 'm.room.message',
      origin_server_ts: 2000,
      content: { msgtype: 'm.text', body: '第二条' },
    },
  ];
  const virtuoso = {
    scrollToIndex: vi.fn(),
    atBottomStateChange: null as ((_atBottom: boolean) => void) | null,
  };
  // Per-test overrides (member list / session dots).
  const roomMembersChunk: unknown[] = [];
  let agentStatusMap: Record<string, unknown> = {};
  return {
    sendReceiptMutate,
    setReadMarkerMutate,
    sendMutate,
    roomMessagesChunk,
    virtuoso,
    roomMembersChunk,
    roomState: {
      data: null as
        | null
        | {
            content: { membership: string };
            state_key: string;
            type: string;
          }[],
    },
    getAgentStatusMap: () => agentStatusMap,
    setAgentStatusMap: (v: Record<string, unknown>) => {
      agentStatusMap = v;
    },
  };
});

vi.mock('./structures/ScrollPanel-virtual-list.vue', async () => {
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
      emits: ['atBottomStateChange', 'rangeChanged', 'startReached'],
      setup(props, { emit, expose, slots }) {
        expose({ scrollToIndex: mocks.virtuoso.scrollToIndex });
        mocks.virtuoso.atBottomStateChange = (atBottom) =>
          emit('atBottomStateChange', atBottom);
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

vi.mock('@/hooks/use-matrix', async (importOriginal) => {
  const vue = await import('vue');
  const actual = await importOriginal<typeof import('@/hooks/use-matrix')>();
  return {
    ...actual,
    useMatrixRoomMessages: () => ({
      isSuccess: vue.ref(true),
      data: vue.computed(() => ({
        pages: [
          {
            chunk: mocks.roomMessagesChunk,
          },
        ],
      })),
      error: vue.ref(null),
      hasNextPage: vue.ref(false),
      isFetchingNextPage: vue.ref(false),
      isLoading: vue.ref(false),
      fetchNextPage: vi.fn(),
    }),
    useMatrixRoomMembers: () => ({
      data: vue.computed(() => ({ chunk: mocks.roomMembersChunk })),
      isSuccess: vue.ref(true),
    }),
    useMatrixRoomState: () => ({
      data: vue.computed(() => mocks.roomState.data),
      error: vue.ref(null),
    }),
    useMatrixReadMarker: () => ({
      data: vue.ref({ event_id: '$old' }),
      isSuccess: vue.ref(true),
      isError: vue.ref(false),
    }),
    useMatrixReadReceipts: () => vue.ref({}),
    useMatrixSetReadMarker: () => ({
      mutate: mocks.setReadMarkerMutate,
      isPending: vue.ref(false),
    }),
    useMatrixSendReadReceipt: () => ({ mutate: mocks.sendReceiptMutate }),
    useMatrixSendMessage: () => ({
      mutate: mocks.sendMutate,
      isPending: vue.ref(false),
      error: vue.ref(null),
    }),
    useMatrixEditMessage: () => ({ mutate: vi.fn(), mutateAsync: vi.fn() }),
    useMatrixRedactMessage: () => ({ mutate: vi.fn() }),
    useMatrixUploadMedia: () => ({
      mutate: vi.fn(),
      mutateAsync: vi.fn(),
      isPending: vue.ref(false),
    }),
    useTypingNotification: () => ({
      notifyTyping: vi.fn(),
      stopTyping: vi.fn(),
    }),
    useMatrixTypingUsers: () => vue.ref([]),
  };
});

vi.mock('@/hooks/use-worker-session-state', async () => {
  const vue = await import('vue');
  return {
    // These hooks hit vue-query (worker list) / matrix stores which the
    // render harness below does not wrap in providers — mock all exports.
    useWorkerAgentStatusMap: () =>
      vue.computed(() => mocks.getAgentStatusMap()),
    useSessionTick: () => vue.ref(0),
    useChatRoomSessionState: () => ({
      state: vue.computed(() => 'idle'),
      runningOnly: vue.computed(() => false),
    }),
  };
});

vi.mock('./markdown-message.vue', async () => {
  const vue = await import('vue');
  return {
    default: vue.defineComponent({
      name: 'MarkdownMessageStub',
      inheritAttrs: false,
      props: { content: { type: String, default: '' } },
      setup: (props) => () => vue.h('div', props.content),
    }),
  };
});

const wrappers: Array<{ unmount: () => void }> = [];

async function flush() {
  for (let i = 0; i < 4; i += 1) await nextTick();
}

async function renderChatRoom(props: Partial<ChatRoomProps> = {}) {
  const Host = defineComponent({
    setup: () => () =>
      h(ChatProvider, null, {
        default: () =>
          h(ChatRoom, { roomId: '!room:test', roomName: '测试房间', ...props }),
      }),
  });
  wrappers.push(mount(Host, { attachTo: document.body }));
  await flush();
}

function cleanup() {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanupDom();
}

// --- testing-library 风格的查询（语义与原版断言一致） ------------------------
function collapse(text: null | string | undefined): string {
  return (text ?? '').replaceAll(/\s+/g, ' ').trim();
}

function ownText(el: Element): string {
  return collapse(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(''),
  );
}

function queryByText(text: string): HTMLElement | null {
  const hits = [...document.body.querySelectorAll<HTMLElement>('*')].filter(
    (el) => ownText(el) === text,
  );
  if (hits.length > 1) {
    throw new Error(`按文本「${text}」命中 ${hits.length} 个元素`);
  }
  return hits[0] ?? null;
}

function getByText(text: string): HTMLElement {
  const el = queryByText(text);
  if (!el) throw new Error(`找不到文本「${text}」`);
  return el;
}

function accName(el: Element): string {
  return collapse(el.getAttribute('aria-label') ?? el.textContent);
}

function getNamed<T extends HTMLElement>(
  selector: string,
  name: RegExp | string,
  root: ParentNode = document,
): T {
  const hits = [...root.querySelectorAll<T>(selector)].filter((el) => {
    const label = accName(el);
    return typeof name === 'string' ? label === name : name.test(label);
  });
  if (hits.length !== 1) {
    throw new Error(`${selector} name=${String(name)} 命中 ${hits.length} 个`);
  }
  return hits[0] as T;
}

function getByTitle(title: string): HTMLElement {
  const hits = [...document.querySelectorAll<HTMLElement>('[title]')].filter(
    (el) => el.getAttribute('title') === title,
  );
  if (hits.length !== 1) {
    throw new Error(`title=${title} 命中 ${hits.length} 个`);
  }
  return hits[0] as HTMLElement;
}

function getAllByTitle(title: string): HTMLElement[] {
  const hits = [...document.querySelectorAll<HTMLElement>('[title]')].filter(
    (el) => el.getAttribute('title') === title,
  );
  if (hits.length === 0) throw new Error(`找不到 title=${title}`);
  return hits;
}

function queryByLabel(root: Element, label: RegExp | string): Element | null {
  return (
    [...root.querySelectorAll('[aria-label]')].find((el) => {
      const value = el.getAttribute('aria-label') ?? '';
      return typeof label === 'string' ? value === label : label.test(value);
    }) ?? null
  );
}

function textbox(name?: string): HTMLTextAreaElement {
  return name === undefined
    ? getNamed<HTMLTextAreaElement>('textarea, input[type="text"]', /.*/)
    : getNamed<HTMLTextAreaElement>('textarea, input[type="text"]', name);
}

async function click(el: Element) {
  userClick(el);
  await flush();
}

describe('ChatRoom read-position dual-write', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    mocks.roomMembersChunk.length = 0;
    mocks.roomState.data = null;
    mocks.roomMessagesChunk.length = 2;
    mocks.setAgentStatusMap({});
  });

  it('explains why a visible room cannot be used after the current user left', async () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    mocks.roomState.data = [
      {
        type: 'm.room.member',
        state_key: '@me:test',
        content: { membership: 'leave' },
      },
    ];
    await renderChatRoom();
    expect(
      getByText('你尚未加入此房间。请让团队管理员将你添加为团队成员后再聊天。'),
    ).toBeTruthy();
    expect(textbox().disabled).toBe(true);
  });

  it('addresses the Leader when a user sends an ordinary assistant message', async () => {
    useMatrixStore.setState({ userId: '@me:test', isLoggedIn: true });
    const onSendMessage = vi.fn();
    await renderChatRoom({
      agentRole: 'leader',
      workerMatrixUserIds: ['@leader:test'],
      onSendMessage,
    });
    typeInto(textbox(), '你好');
    await flush();
    await click(getNamed('button', '发送消息'));
    expect(onSendMessage).toHaveBeenCalledWith('@leader 你好', undefined, [
      expect.objectContaining({ userId: '@leader:test' }),
    ]);
  });

  it('writes both m.read and m.fully_read when the user reaches the bottom', async () => {
    useMatrixStore.setState({
      userId: '@me:test',
      isLoggedIn: true,
      homeserver: 'https://hs.test',
      accessToken: 'tok',
    });
    useRoomMetaStore.setState({
      meta: { '!room:test': { unreadCount: 2, updatedAt: 1 } },
      activeRoomId: '!room:test',
    });

    await renderChatRoom();

    mocks.virtuoso.atBottomStateChange?.(true);
    await flush();

    // Optimistic clear of the sidebar badge.
    expect(useRoomMetaStore.getState().meta['!room:test']?.unreadCount).toBe(0);
    // Both writes target the latest message.
    expect(mocks.sendReceiptMutate).toHaveBeenCalledWith({
      roomId: '!room:test',
      eventId: '$new',
    });
    expect(mocks.setReadMarkerMutate).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: '!room:test', eventId: '$new' }),
      expect.anything(),
    );
  });

  it('still writes m.fully_read when the m.read receipt fails', async () => {
    useMatrixStore.setState({
      userId: '@me:test',
      isLoggedIn: true,
      homeserver: 'https://hs.test',
      accessToken: 'tok',
    });
    mocks.sendReceiptMutate.mockImplementation(() => {
      const failed = Promise.reject(new Error('network down'));
      failed.catch(() => {});
      return failed;
    });

    await renderChatRoom();

    mocks.virtuoso.atBottomStateChange?.(true);
    await flush();

    expect(mocks.setReadMarkerMutate).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: '!room:test', eventId: '$new' }),
      expect.anything(),
    );
  });

  it('advances the read position to the sent message after a successful send', async () => {
    useMatrixStore.setState({
      userId: '@me:test',
      isLoggedIn: true,
      homeserver: 'https://hs.test',
      accessToken: 'tok',
    });
    useRoomMetaStore.setState({
      meta: { '!room:test': { unreadCount: 2, updatedAt: 1 } },
      activeRoomId: '!room:test',
    });
    mocks.sendMutate.mockImplementation(
      (
        _vars: unknown,
        handlers?: { onSuccess?: (_data: { event_id: string }) => void },
      ) => {
        handlers?.onSuccess?.({ event_id: '$sent' });
      },
    );

    await renderChatRoom();

    const composer = textbox('消息');
    typeInto(composer, '你好');
    await flush();
    keydown(composer, 'Enter');
    await flush();

    expect(mocks.sendReceiptMutate).toHaveBeenCalledWith({
      roomId: '!room:test',
      eventId: '$sent',
    });
    expect(mocks.setReadMarkerMutate).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: '!room:test', eventId: '$sent' }),
      expect.anything(),
    );
  });

  it('shows phase and runtime badges in the header', async () => {
    useMatrixStore.setState({
      userId: '@me:test',
      isLoggedIn: true,
      homeserver: 'https://hs.test',
      accessToken: 'tok',
    });
    await renderChatRoom({ roomPhase: 'Running', roomRuntime: 'qwenpaw' });
    expect(getByText('Running')).toBeTruthy();
    expect(getByText('QwenPaw')).toBeTruthy();
  });

  it('keeps members and files mutually exclusive and closes the mobile context drawer', async () => {
    useMatrixStore.setState({
      userId: '@me:test',
      isLoggedIn: true,
      homeserver: 'https://hs.test',
      accessToken: 'tok',
    });
    await renderChatRoom();

    await click(getByTitle('显示成员'));
    expect(getByText('成员 (0)')).toBeTruthy();
    await click(getByTitle('显示文件'));
    expect(queryByText('成员 (0)')).toBeNull();
    expect(getByText('工作目录')).toBeTruthy();

    await click(getNamed('button', '关闭上下文面板'));
    expect(queryByText('工作目录')).toBeNull();
  });

  it('shows the session dot on worker avatars (and only workers) in the member list', async () => {
    useMatrixStore.setState({
      userId: '@me:test',
      isLoggedIn: true,
      homeserver: 'https://hs.test',
      accessToken: 'tok',
    });
    mocks.setAgentStatusMap({ '@w1:test': { agentStatus: 'running' } });
    mocks.roomMembersChunk.push(
      {
        type: 'm.room.member',
        state_key: '@w1:test',
        content: { membership: 'join', displayname: 'Worker One' },
      },
      {
        type: 'm.room.member',
        state_key: '@h1:test',
        content: { membership: 'join', displayname: 'Human One' },
      },
    );

    await renderChatRoom();
    await click(getByTitle('显示成员'));

    const rows = getAllByTitle('点击复制用户ID');
    const workerRow = rows.find((r) => r.textContent?.includes('Worker One'));
    const humanRow = rows.find((r) => r.textContent?.includes('Human One'));
    expect(workerRow).toBeTruthy();
    // Worker row: heartbeat says running → blue dot with the 运行中 label.
    expect(queryByLabel(workerRow as HTMLElement, '运行中')).not.toBeNull();
    // Human row: no worker mapping → no dot at all.
    expect(humanRow).toBeTruthy();
    expect(
      queryByLabel(humanRow as HTMLElement, /运行中|已完成|空闲/),
    ).toBeNull();
  });

  it('Stopped phase forces the worker dot to idle even with a running heartbeat', async () => {
    useMatrixStore.setState({
      userId: '@me:test',
      isLoggedIn: true,
      homeserver: 'https://hs.test',
      accessToken: 'tok',
    });
    mocks.setAgentStatusMap({
      '@w1:test': {
        agentStatus: 'running',
        runningTaskCount: 1,
        phase: 'Stopped',
      },
    });
    mocks.roomMembersChunk.push({
      type: 'm.room.member',
      state_key: '@w1:test',
      content: { membership: 'join', displayname: 'Worker One' },
    });

    await renderChatRoom();
    await click(getByTitle('显示成员'));

    const rows = getAllByTitle('点击复制用户ID');
    const workerRow = rows.find((r) => r.textContent?.includes('Worker One'));
    expect(workerRow).toBeTruthy();
    // Stopped container phase overrides the stale running heartbeat → idle dot.
    expect(queryByLabel(workerRow as HTMLElement, '空闲')).not.toBeNull();
    expect(queryByLabel(workerRow as HTMLElement, '运行中')).toBeNull();
  });
});

describe('ChatRoom HITL reply correlation', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    mocks.roomMembersChunk.length = 0;
    mocks.roomMessagesChunk.length = 2;
    mocks.setAgentStatusMap({});
  });

  it('sends the intervention answer with an m.reference to its card event', async () => {
    useMatrixStore.setState({
      userId: '@me:test',
      isLoggedIn: true,
      homeserver: 'https://hs.test',
      accessToken: 'tok',
    });
    mocks.roomMessagesChunk.push({
      event_id: '$card',
      sender: '@agent:test',
      type: 'm.room.message',
      origin_server_ts: 3000,
      content: {
        msgtype: 'm.text',
        body: '请选择页面类型',
        'org.agentteams.run': {
          version: '1',
          blocks: [
            {
              type: 'confirmation',
              tool_name: 'ask_human',
              confirmation_id: 'conf-card',
              question: '请选择页面类型',
              options: [{ id: 'landing', label: '落地页', recommended: true }],
            },
          ],
        },
      },
    });

    await renderChatRoom();
    await click(getNamed('button', /提交选择/));

    expect(mocks.sendMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId: '!room:test',
        body: expect.stringContaining('【干预答复】'),
        relatesTo: { rel_type: 'm.reference', event_id: '$card' },
      }),
      expect.anything(),
    );
  });
});

describe('takeRoomSearchDeepLink（B-1：面板命中带回的检索词）', () => {
  // 原版用 history.replaceState 改真实 hash；转写后读的是路由桥的虚拟 hash。
  const setHash = async (hash: string) => {
    setVirtualHash(`#${hash}`);
    await flushRouter();
  };

  beforeEach(async () => {
    resetRoomSearchDeepLinkForTests();
    await setupTestRouter('/');
  });
  afterEach(async () => {
    await setHash('workbench/space');
    __resetRouterBridgeForTests();
  });

  it('认得面板写的 #workbench/space/<roomId>?q=…，并且同一个 hash 只交一次', async () => {
    await setHash(
      `${roomHash('!room:test').slice(1)}?q=${encodeURIComponent('缓存')}`,
    );
    expect(takeRoomSearchDeepLink()).toBe('缓存');
    // ChatRoom 按房间 key 重挂载；交第二次的话，地址里残留的 ?q= 会把搜索条反复弹开。
    expect(takeRoomSearchDeepLink()).toBeNull();
  });

  it('路径不是会话页就不认：这个词在别的界面上没有意义', async () => {
    await setHash(`workbench/tasks?q=${encodeURIComponent('缓存')}`);
    expect(takeRoomSearchDeepLink()).toBeNull();
  });

  it('会话页上没有 q 时返回 null（普通进房不该弹搜索条）', async () => {
    await setHash('workbench/space');
    expect(takeRoomSearchDeepLink()).toBeNull();
  });
});
