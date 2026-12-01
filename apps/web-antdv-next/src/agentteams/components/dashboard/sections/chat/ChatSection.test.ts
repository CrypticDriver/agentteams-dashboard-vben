import type { MatrixEvent } from '@/lib/matrix-api';

import type { RuntimeMap } from './runtime-map-context';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import {
  cleanup as cleanupDom,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { formatMatrixEvents, useRoomMetaStore } from '@/hooks/use-matrix';
import { ApiError } from '@/lib/api-error';
import { assembleChatTimeline } from '@/lib/chat-ir/assemble';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { conversationStorageKey } from './agent-conversations';
import ChatSection from './ChatSection.vue';

/**
 * 迁移自 ChatSection.test.tsx（23 条，条数与断言不变）。与原版测试写法的差别：
 * - 原版的资源 hooks 每次渲染重新调用，用 `mockReturnValue` + `rerender` 换数据；
 *   这里 hooks 只在 setup 里调一次，所以替身返回的是读同一份响应式状态的 ref，
 *   `hooksMock.useXxx.mockReturnValue(...)` 改的就是那份状态（写法保持不变）。
 * - 渲染后的选房在 mounted / post-flush watcher 里完成，`renderWithQueryClient`
 *   会等 DOM 落定，用例因此是 async。
 * - 原版替身 `RuntimeMapProvider` 截获 map；这里 ChatSection 直接 provide，
 *   由 ChatPanel / ChatEmptyState 替身 `useRuntimeMap()` 取回。
 */
interface QueryStub {
  data?: unknown;
  error?: unknown;
  isError?: boolean;
  isLoading?: boolean;
  refetch?: () => void;
}
interface AccessStub {
  joinedRooms: string[];
  refetch: () => void;
  state: string;
}

// --- Query hooks: controllable loading state -------------------------------
const hooksMock = await vi.hoisted(async () => {
  const vue = await import('vue');
  const state = vue.shallowReactive({
    workers: {} as QueryStub,
    teams: {} as QueryStub,
    managers: {} as QueryStub,
    humans: {} as QueryStub,
    access: {
      joinedRooms: [],
      state: 'joined',
      refetch: () => {},
    } as AccessStub,
  });
  const slot = <K extends keyof typeof state>(key: K) => ({
    mockReturnValue(value: (typeof state)[K]) {
      state[key] = value;
    },
  });
  const queryRefs = (key: 'humans' | 'managers' | 'teams' | 'workers') => ({
    data: vue.computed(() => state[key].data),
    isLoading: vue.computed(() => state[key].isLoading ?? false),
    isError: vue.computed(() => state[key].isError ?? false),
    error: vue.computed(() => state[key].error ?? null),
    refetch: () => state[key].refetch?.(),
  });
  return {
    state,
    queryRefs,
    accessRefs: () => ({
      joinedRooms: vue.computed(() => state.access.joinedRooms),
      state: vue.computed(() => state.access.state),
      refetch: () => state.access.refetch(),
    }),
    useWorkers: slot('workers'),
    useTeams: slot('teams'),
    useManagers: slot('managers'),
    useHumans: slot('humans'),
    useRoomAccess: slot('access'),
  };
});
const sessionMock = vi.hoisted(() => ({
  userLevel: 3,
  userId: '@user:test',
  sessionUser: 'alice',
}));
const taskFeedMock = vi.hoisted(() => ({ workflows: [] as unknown[] }));

vi.mock('@/hooks/use-agentteams-workers', () => ({
  useWorkers: () => hooksMock.queryRefs('workers'),
}));
vi.mock('@/hooks/use-agentteams-teams', () => ({
  useTeams: () => hooksMock.queryRefs('teams'),
}));
vi.mock('@/hooks/use-agentteams-managers', () => ({
  useManagers: () => hooksMock.queryRefs('managers'),
}));
vi.mock('@/hooks/use-agentteams-humans', () => ({
  useHumans: () => hooksMock.queryRefs('humans'),
}));
vi.mock('@/hooks/use-chat-room-access', () => ({
  useChatRoomAccess: () => hooksMock.accessRefs(),
}));
vi.mock('@/hooks/use-assistant-task-feed', async () => {
  const vue = await import('vue');
  return {
    useAssistantTaskFeed: () => ({
      workflows: vue.computed(() => taskFeedMock.workflows),
      loading: vue.ref(false),
      degraded: vue.ref(false),
      partialError: vue.ref(false),
      refresh: vi.fn(),
    }),
  };
});

// --- Store hooks (no-selector call sites) -----------------------------------
vi.mock('@/lib/agentteams-store', () => ({
  useAgentTeamsStore: () => ({
    get value() {
      return {
        isConnected: true,
        userLevel: sessionMock.userLevel,
        sessionUser: sessionMock.sessionUser,
      };
    },
  }),
}));

vi.mock('@/lib/matrix-store', () => ({
  useMatrixStore: () => ({
    get value() {
      return {
        isLoggedIn: true,
        userId: sessionMock.userId,
        homeserver: 'https://test',
        logout: vi.fn(),
      };
    },
  }),
}));

// Room-members/state queries are irrelevant here; keep useRoomMetaStore real.
vi.mock('@/hooks/use-matrix', async () => {
  const actual =
    await vi.importActual<typeof import('@/hooks/use-matrix')>(
      '@/hooks/use-matrix',
    );
  return {
    ...actual,
    useMatrixRoomMembers: () => ({ data: undefined, isLoading: false }),
    useMatrixRoomState: () => ({ data: undefined, isLoading: false }),
  };
});

// --- Heavy children: stub, but capture the selection ------------------------
const chatPanelSpy = vi.hoisted(() => ({
  lastRoomId: null as null | string,
  runtimeMap: {} as RuntimeMap,
}));

vi.mock('./ChatPanel.vue', async () => {
  const vue = await import('vue');
  const { useRuntimeMap } = await import('./runtime-map-context');
  return {
    default: vue.defineComponent({
      name: 'ChatPanelStub',
      inheritAttrs: false,
      props: { room: { type: Object, required: true } },
      setup(props, { slots }) {
        const map = useRuntimeMap();
        return () => {
          chatPanelSpy.lastRoomId = props.room.id;
          chatPanelSpy.runtimeMap = map.value;
          return vue.h('div', { 'data-testid': 'chat-panel-stub' }, [
            slots.headerLeading?.(),
            slots.headerTitle?.(),
            props.room.id,
          ]);
        };
      },
    }),
  };
});

vi.mock('./chat-room-sidebar.vue', async () => {
  const vue = await import('vue');
  return {
    default: vue.defineComponent({
      name: 'ChatRoomSidebarStub',
      inheritAttrs: false,
      props: { rooms: { type: Array, required: true } },
      emits: ['selectRoom', 'collapse'],
      setup(props, { emit, slots }) {
        return () =>
          vue.h('div', { 'data-testid': 'sidebar-stub' }, [
            slots.footer?.(),
            (props.rooms as { id: string; name: string }[]).map((room) =>
              vue.h(
                'button',
                { key: room.id, onClick: () => emit('selectRoom', room.id) },
                room.name,
              ),
            ),
          ]);
      },
    }),
  };
});

async function textStub(name: string, text?: string, testId?: string) {
  const vue = await import('vue');
  return {
    default: vue.defineComponent({
      name,
      inheritAttrs: false,
      setup: () => () =>
        vue.h('div', testId ? { 'data-testid': testId } : {}, text),
    }),
  };
}
vi.mock('./chat-auth-badge.vue', () => textStub('AuthStub', 'MatrixAuth'));
vi.mock('./sync-status-chip.vue', () => textStub('SyncStub', 'SyncChip'));
vi.mock('./chat-empty-state.vue', async () => {
  const vue = await import('vue');
  const { useRuntimeMap } = await import('./runtime-map-context');
  return {
    default: vue.defineComponent({
      name: 'EmptyStub',
      inheritAttrs: false,
      setup() {
        const map = useRuntimeMap();
        return () => {
          chatPanelSpy.runtimeMap = map.value;
          return vue.h('div', { 'data-testid': 'empty-stub' });
        };
      },
    }),
  };
});
vi.mock('./human-panel.vue', () => textStub('HumanPanelStub'));
vi.mock('./room-topology.vue', () => textStub('RoomTopologyStub'));
vi.mock('./matrix-status-banner.vue', () => textStub('BannerStub'));

beforeEach(() => {
  localStorage.clear();
  sessionMock.userId = '@user:test';
  taskFeedMock.workflows = [];
  hooksMock.useRoomAccess.mockReturnValue({
    joinedRooms: ['!leader:test', '!ops:test', '!room1:test'],
    state: 'joined',
    refetch: vi.fn(),
  });
});

const WORKER = {
  name: 'w1',
  team: 't1',
  matrixUserID: '@w1:test',
  roomID: '!room1:test',
  runtime: 'claude-code',
};

function loaded() {
  hooksMock.useWorkers.mockReturnValue({
    data: [WORKER],
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
  hooksMock.useTeams.mockReturnValue({
    data: [],
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
  hooksMock.useManagers.mockReturnValue({
    data: [],
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
  hooksMock.useHumans.mockReturnValue({
    data: [],
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
}

function loading() {
  hooksMock.useWorkers.mockReturnValue({
    data: undefined,
    isLoading: true,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
  hooksMock.useTeams.mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
  hooksMock.useManagers.mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
  hooksMock.useHumans.mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
}

const wrappers: Array<{ unmount: () => void }> = [];

async function flush() {
  for (let i = 0; i < 4; i += 1) await nextTick();
}

async function renderWithQueryClient(
  view: 'all' | 'assistants' | 'teams' = 'all',
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  wrappers.push(
    mount(ChatSection, {
      attachTo: document.body,
      props: { view },
      global: { plugins: [[VueQueryPlugin, { queryClient }]] },
    }),
  );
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

function accName(el: Element): string {
  const label = el.getAttribute('aria-label');
  if (label !== null) return collapse(label);
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    return collapse(
      labelledBy
        .split(/\s+/)
        .map((id) => document.querySelector(`#${id}`)?.textContent)
        .join(' '),
    );
  }
  return collapse(el.textContent);
}

function matches(value: string, name: RegExp | string): boolean {
  return typeof name === 'string' ? value === name : name.test(value);
}

const ROLE_SELECTOR: Record<string, string> = {
  button: 'button, [role="button"]',
  dialog: '[role="dialog"]',
  status: '[role="status"]',
};

function queryAllByRole(
  role: keyof typeof ROLE_SELECTOR,
  name: RegExp | string,
  root: ParentNode = document,
): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>(ROLE_SELECTOR[role] as string),
  ].filter((el) => matches(accName(el), name));
}

function queryByRole(
  role: keyof typeof ROLE_SELECTOR,
  name: RegExp | string,
  root: ParentNode = document,
): HTMLElement | null {
  const hits = queryAllByRole(role, name, root);
  if (hits.length > 1) {
    throw new Error(`role=${role} name=${String(name)} 命中 ${hits.length} 个`);
  }
  return hits[0] ?? null;
}

function getByRole(
  role: keyof typeof ROLE_SELECTOR,
  name: RegExp | string,
  root: ParentNode = document,
): HTMLElement {
  const el = queryByRole(role, name, root);
  if (!el) throw new Error(`找不到 role=${role} name=${String(name)}`);
  return el;
}

function ownText(el: Element): string {
  return collapse(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(''),
  );
}

function queryByText(text: RegExp | string): HTMLElement | null {
  const hits = [...document.body.querySelectorAll<HTMLElement>('*')].filter(
    (el) => ownText(el) !== '' && matches(ownText(el), text),
  );
  if (hits.length > 1) {
    throw new Error(`按文本 ${String(text)} 命中 ${hits.length} 个元素`);
  }
  return hits[0] ?? null;
}

function getByText(text: RegExp | string): HTMLElement {
  const el = queryByText(text);
  if (!el) throw new Error(`找不到文本 ${String(text)}`);
  return el;
}

function queryAllByTestId(id: string): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
}

function queryByTestId(id: string): HTMLElement | null {
  const hits = queryAllByTestId(id);
  if (hits.length > 1) throw new Error(`testid=${id} 命中 ${hits.length} 个`);
  return hits[0] ?? null;
}

function getByTestId(id: string): HTMLElement {
  const el = queryByTestId(id);
  if (!el) throw new Error(`找不到 testid=${id}`);
  return el;
}

async function click(el: Element) {
  userClick(el);
  await flush();
}

async function waitFor<T>(read: () => T, timeout = 2000): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      return read();
    } catch (error) {
      if (Date.now() - start > timeout) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

describe('ChatSection deep-link consumption (FUNC-04)', () => {
  beforeEach(() => {
    useHitlInboxStore.setState({
      pendingChatRoomId: null,
      pendingProjectKey: null,
    });
    useRoomMetaStore.setState({ meta: {}, activeRoomId: null });
    chatPanelSpy.lastRoomId = null;
  });

  afterEach(() => {
    vi.clearAllMocks();
    cleanup();
  });

  it('keeps the deep link alive while the room list is loading, then applies it', async () => {
    loading();
    useHitlInboxStore.getState().setPendingChatRoomId('!room1:test');

    await renderWithQueryClient();
    // Still loading: the pending value must NOT be consumed/dropped.
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe('!room1:test');

    // Room list arrives — the deep link must now take effect.
    loaded();

    await waitFor(() => {
      expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
    });
    expect(useRoomMetaStore.getState().activeRoomId).toBe('!room1:test');
    await flush();
    expect(getByTestId('chat-panel-stub').textContent).toContain('!room1:test');
  });

  it('consumes an already-satisfiable deep link on first render', async () => {
    loaded();
    useHitlInboxStore.getState().setPendingChatRoomId('!room1:test');

    await renderWithQueryClient();
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
    expect(useRoomMetaStore.getState().activeRoomId).toBe('!room1:test');
  });

  it('keeps the pending value when the target room never exists', async () => {
    loaded();
    useHitlInboxStore.getState().setPendingChatRoomId('!gone:test');

    await renderWithQueryClient();
    // Unknown room: pending is retained (not silently eaten by a render).
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe('!gone:test');
  });
});

describe('role-based assistant landing', () => {
  beforeEach(() => {
    loaded();
    useHitlInboxStore.setState({ pendingChatRoomId: null });
    useRoomMetaStore.setState({ meta: {}, activeRoomId: null });
  });
  afterEach(() => {
    sessionMock.userLevel = 3;
    cleanup();
  });

  it('assembles Manager thinking, tools and its edited answer as one turn', async () => {
    hooksMock.useManagers.mockReturnValue({
      data: [
        {
          name: 'default',
          runtime: 'qwenpaw',
          roomID: '!ops:test',
          matrixUserID: '@manager:test',
        },
      ],
      isLoading: false,
    });
    await renderWithQueryClient();
    const events = [
      {
        event_id: 'root',
        origin_server_ts: 1000,
        content: { msgtype: 'm.notice', body: '处理中...' },
      },
      {
        event_id: 'think',
        origin_server_ts: 2000,
        content: {
          msgtype: 'm.notice',
          body: '先查看配置',
          'm.relates_to': { rel_type: 'm.thread', event_id: 'root' },
        },
      },
      {
        event_id: 'tool',
        origin_server_ts: 3000,
        content: {
          msgtype: 'm.text',
          body: '🔧 **execute_shell_command**\n```json\n{"command":"pwd"}\n```',
          'm.relates_to': { rel_type: 'm.thread', event_id: 'root' },
        },
      },
      {
        event_id: 'answer',
        origin_server_ts: 4000,
        content: {
          msgtype: 'm.text',
          body: '* 已完成',
          'm.relates_to': { rel_type: 'm.replace', event_id: 'root' },
          'm.new_content': { msgtype: 'm.text', body: '已完成' },
        },
      },
    ].map((event) => ({
      ...event,
      sender: '@manager:test',
      type: 'm.room.message',
    })) as MatrixEvent[];
    const { messages } = assembleChatTimeline(
      formatMatrixEvents(events, '@user:test'),
      events,
      {
        currentUserId: '@user:test',
        runtimeMap: chatPanelSpy.runtimeMap,
      },
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      id: 'root',
      content: '已完成',
      turnState: 'finalized',
    });
    expect(messages[0]?.precomputedBlocks?.map((block) => block.type)).toEqual([
      'thinking',
      'tool_call',
      'text',
    ]);
    expect(chatPanelSpy.runtimeMap['@w1:test']).toMatchObject({
      workerName: 'w1',
    });
  });

  it('opens the platform assistant for an admin', async () => {
    hooksMock.useManagers.mockReturnValue({
      data: [
        { name: 'default', roomID: '!ops:test', matrixUserID: '@manager:test' },
      ],
      isLoading: false,
    });
    await renderWithQueryClient();
    expect(getByTestId('chat-panel-stub').textContent).toContain('!ops:test');
    expect(useRoomMetaStore.getState().activeRoomId).toBe('!ops:test');
  });

  it('does not show a team chat merely because a global admin can list its resource', async () => {
    hooksMock.useManagers.mockReturnValue({
      data: [{ name: 'default', roomID: '!ops:test' }],
      isLoading: false,
    });
    hooksMock.useTeams.mockReturnValue({
      data: [
        {
          name: 'private-team',
          teamRoomID: '!private-group:test',
          leaderDMRoomID: '!private-leader:test',
        },
      ],
      isLoading: false,
    });
    hooksMock.useRoomAccess.mockReturnValue({
      joinedRooms: ['!ops:test'],
      state: 'joined',
      refetch: vi.fn(),
    });
    await renderWithQueryClient();
    await click(getByRole('button', '打开空间列表'));
    expect(queryByText(/private-team/)).toBeNull();
    expect(getByTestId('chat-panel-stub').textContent).toContain('!ops:test');
  });

  it('opens the accessible leader DM for a team user without loading global managers', async () => {
    sessionMock.userLevel = 2;
    hooksMock.useManagers.mockReturnValue({
      data: undefined,
      isLoading: false,
    });
    hooksMock.useTeams.mockReturnValue({
      data: [
        {
          name: 'design',
          teamName: '设计团队',
          leaderName: 'leader',
          leaderDMRoomID: '!leader:test',
        },
      ],
      isLoading: false,
    });
    await renderWithQueryClient();
    expect(getByTestId('chat-panel-stub').textContent).toContain(
      '!leader:test',
    );
    expect(useRoomMetaStore.getState().activeRoomId).toBe('!leader:test');
  });

  it('keeps an explicit worker deep link instead of replacing it with the default assistant', async () => {
    hooksMock.useManagers.mockReturnValue({
      data: [{ name: 'default', roomID: '!ops:test' }],
      isLoading: false,
    });
    useHitlInboxStore.getState().setPendingChatRoomId(WORKER.roomID);
    await renderWithQueryClient();
    expect(getByTestId('chat-panel-stub').textContent).toContain(WORKER.roomID);
  });

  it('lists controller project rooms by source_room_id even without Matrix room meta', async () => {
    hooksMock.useManagers.mockReturnValue({
      data: [{ name: 'default', roomID: '!ops:test' }],
      isLoading: false,
    });
    hooksMock.useRoomAccess.mockReturnValue({
      joinedRooms: ['!ops:test', '!project:test'],
      state: 'joined',
      refetch: vi.fn(),
    });
    taskFeedMock.workflows = [
      {
        project_id: 'project-1',
        title: '网站改版',
        status: 'active',
        team_id: 'design',
        source_room_id: '!project:test',
        nodes: [],
        edges: [],
        next: [],
        interrupts: [],
      },
    ];
    await renderWithQueryClient();
    await click(getByRole('button', '打开空间列表'));
    const sidebar = getByTestId('sidebar-stub');
    expect(getByRole('button', '网站改版', sidebar)).toBeTruthy();
  });

  it('restores the same account selection and gives an explicit deep link priority', async () => {
    hooksMock.useManagers.mockReturnValue({
      data: [{ name: 'default', roomID: '!ops:test' }],
      isLoading: false,
    });
    hooksMock.useTeams.mockReturnValue({
      data: [{ name: 'design', leaderDMRoomID: '!leader:test' }],
      isLoading: false,
    });
    localStorage.setItem(
      conversationStorageKey('https://test', '@user:test')!,
      '!leader:test',
    );
    await renderWithQueryClient();
    expect(getByTestId('chat-panel-stub').textContent).toContain(
      '!leader:test',
    );
    cleanup();
    useHitlInboxStore.getState().setPendingChatRoomId(WORKER.roomID);
    await renderWithQueryClient();
    expect(getByTestId('chat-panel-stub').textContent).toContain(WORKER.roomID);
  });

  it('does not open an unjoined DM from a saved selection or deep link', async () => {
    sessionMock.userLevel = 2;
    hooksMock.useTeams.mockReturnValue({
      data: [{ name: 'design', leaderDMRoomID: '!leader:test' }],
      isLoading: false,
    });
    hooksMock.useRoomAccess.mockReturnValue({
      joinedRooms: [],
      state: 'joined',
      refetch: vi.fn(),
    });
    localStorage.setItem(
      conversationStorageKey('https://test', '@user:test')!,
      '!leader:test',
    );
    useHitlInboxStore.getState().setPendingChatRoomId('!leader:test');
    await renderWithQueryClient();
    expect(queryByTestId('chat-panel-stub')).toBeNull();
    expect(queryByText('design')).toBeNull();
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe('!leader:test');
  });

  it('falls back when membership is revoked and keeps another account selection separate', async () => {
    hooksMock.useManagers.mockReturnValue({
      data: [{ name: 'default', roomID: '!ops:test' }],
      isLoading: false,
    });
    hooksMock.useTeams.mockReturnValue({
      data: [{ name: 'design', leaderDMRoomID: '!leader:test' }],
      isLoading: false,
    });
    localStorage.setItem(
      conversationStorageKey('https://test', '@user:test')!,
      '!leader:test',
    );
    await renderWithQueryClient();
    expect(getByTestId('chat-panel-stub').textContent).toContain(
      '!leader:test',
    );
    cleanup();
    hooksMock.useRoomAccess.mockReturnValue({
      joinedRooms: ['!ops:test'],
      state: 'joined',
      refetch: vi.fn(),
    });
    await renderWithQueryClient();
    expect(getByTestId('chat-panel-stub').textContent).toContain('!ops:test');
    cleanup();
    sessionMock.userId = '@other:test';
    hooksMock.useRoomAccess.mockReturnValue({
      joinedRooms: ['!leader:test', '!ops:test'],
      state: 'joined',
      refetch: vi.fn(),
    });
    await renderWithQueryClient();
    expect(getByTestId('chat-panel-stub').textContent).toContain('!ops:test');
  });
});

describe('separate assistants and my teams with mixed roles', () => {
  beforeEach(() => {
    loaded();
    sessionMock.userLevel = 2;
    useHitlInboxStore.setState({ pendingChatRoomId: null });
    hooksMock.useWorkers.mockReturnValue({ data: [], isLoading: false });
    hooksMock.useTeams.mockReturnValue({
      data: ['a', 'b', 'c', 'd'].map((name, index) => ({
        name: `team-${name}`,
        teamName: `Team ${name.toUpperCase()}`,
        admin: { name: index < 2 ? 'alice' : 'bob' },
        teamRoomID: `!group-${name}:test`,
        leaderDMRoomID: `!dm-${name}:test`,
      })),
      isLoading: false,
    });
    hooksMock.useRoomAccess.mockReturnValue({
      joinedRooms: [
        '!dm-a:test',
        '!dm-b:test',
        '!group-a:test',
        '!group-b:test',
        '!group-c:test',
        '!group-d:test',
      ],
      state: 'joined',
      refetch: vi.fn(),
    });
  });
  afterEach(() => {
    sessionMock.userLevel = 3;
    cleanup();
  });

  it('shows only administered teams as private assistants', async () => {
    await renderWithQueryClient('assistants');
    await click(getByRole('button', '打开空间列表'));
    const sidebar = getByTestId('sidebar-stub');
    expect(getByRole('button', 'Team A助手', sidebar)).toBeTruthy();
    expect(getByRole('button', 'Team B助手', sidebar)).toBeTruthy();
    expect(queryByRole('button', /team-c|team-d/, sidebar)).toBeNull();
    expect(getByTestId('chat-panel-stub').textContent).toContain('!dm-a:test');
    await click(getByRole('button', '团队协作'));
    expect(useSectionStore.getState().activeSection).toBe('my-teams');
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe(
      '!group-a:test',
    );
  });

  it('shows every joined team, identifies each role, and opens ordinary member groups', async () => {
    await renderWithQueryClient('teams');
    const sidebar = getByTestId('sidebar-stub');
    expect(
      queryAllByRole('button', /team-[a-d] 团队房间/, sidebar),
    ).toHaveLength(4);
    expect(getByText('Team A · 管理员 · 团队协作')).toBeTruthy();
    await click(getByRole('button', 'team-c 团队房间', sidebar));
    await waitFor(() =>
      expect(getByTestId('chat-panel-stub').textContent).toContain(
        '!group-c:test',
      ),
    );
    expect(getByText('Team C · 成员 · 团队协作')).toBeTruthy();
    expect(queryByRole('button', '团队助手')).toBeNull();
  });

  it('routes an existing group deep link into my teams without losing the target', async () => {
    useHitlInboxStore.getState().setPendingChatRoomId('!group-c:test');
    await renderWithQueryClient('assistants');
    expect(useSectionStore.getState().activeSection).toBe('my-teams');
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe(
      '!group-c:test',
    );
  });
});

describe('project rooms in the teams view', () => {
  const projectWorkflow = {
    project_id: 'project-1',
    title: '网站改版',
    status: 'active',
    team_id: 'design',
    source_room_id: '!project:test',
    nodes: [],
    edges: [],
    next: [],
    interrupts: [],
  };

  beforeEach(() => {
    loaded();
    sessionMock.userLevel = 2;
    useHitlInboxStore.setState({ pendingChatRoomId: null });
    hooksMock.useTeams.mockReturnValue({
      data: [
        {
          name: 'design',
          teamName: '设计团队',
          teamRoomID: '!group:test',
          leaderDMRoomID: '!leader:test',
        },
      ],
      isLoading: false,
    });
    hooksMock.useRoomAccess.mockReturnValue({
      joinedRooms: ['!group:test', '!leader:test', '!project:test'],
      state: 'joined',
      refetch: vi.fn(),
    });
    taskFeedMock.workflows = [projectWorkflow];
  });
  afterEach(() => {
    sessionMock.userLevel = 3;
    cleanup();
  });

  it('includes project rooms in the teams view sidebar', async () => {
    await renderWithQueryClient('teams');
    const sidebar = getByTestId('sidebar-stub');
    expect(getByRole('button', /网站改版/, sidebar)).toBeTruthy();
    expect(getByRole('button', /design 团队房间/, sidebar)).toBeTruthy();
  });

  it('does not list project rooms in the assistants view', async () => {
    await renderWithQueryClient('assistants');
    await click(getByRole('button', '打开空间列表'));
    const sidebar = getByTestId('sidebar-stub');
    expect(queryByRole('button', /网站改版/, sidebar)).toBeNull();
  });

  it('routes a project deep link from the assistants view into my teams', async () => {
    useHitlInboxStore.getState().setPendingChatRoomId('!project:test');
    await renderWithQueryClient('assistants');
    expect(useSectionStore.getState().activeSection).toBe('my-teams');
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe(
      '!project:test',
    );
  });
});

describe('ChatSection mobile room drawer', () => {
  beforeEach(() => {
    loaded();
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query === '(max-width: 767px)',
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('opens an accessible room drawer and closes it with Escape', async () => {
    await renderWithQueryClient();
    expect(queryByTestId('sidebar-stub')).toBeNull();

    await click(getByRole('button', '打开空间列表'));
    await waitFor(() => expect(getByTestId('sidebar-stub')).toBeTruthy());
    expect(getByRole('dialog', '切换对话')).toBeTruthy();
    expect(getByRole('dialog', '切换对话').getAttribute('aria-modal')).toBe(
      'true',
    );
    document.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 'Escape',
      }),
    );
    await waitFor(() => expect(queryByTestId('sidebar-stub')).toBeNull());
    expect(document.activeElement).toBe(getByRole('button', '打开空间列表'));
  });
});

describe('ChatSection merged section chrome', () => {
  beforeEach(() => {
    loaded();
  });

  afterEach(() => {
    cleanup();
  });

  it('drops the standalone bar and parks the session cluster in the room list footer', async () => {
    await renderWithQueryClient();

    expect(queryByText('Agent Chat')).toBeNull();
    expect(queryByText('实时通信与人机协同')).toBeNull();

    expect(queryByTestId('sidebar-stub')).toBeNull();
    await click(getByRole('button', '打开空间列表'));
    const sidebar = getByTestId('sidebar-stub');
    expect(sidebar.textContent).toContain('SyncChip');
    expect(sidebar.textContent).toContain('MatrixAuth');
  });
});

describe('ChatSection projection failure notices', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useHitlInboxStore.setState({
      pendingChatRoomId: null,
      pendingProjectKey: null,
    });
    useRoomMetaStore.setState({ meta: {}, activeRoomId: null });
    loaded();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows an inline notice when managers projection fails, without hiding worker rooms', async () => {
    hooksMock.useManagers.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new ApiError('API Error 403: forbidden', 403, '/managers'),
      refetch: vi.fn(),
    });

    await renderWithQueryClient();
    expect(getByText(/Managers 投影失败（403）/)).toBeTruthy();
    // The chat section must stay mounted (sidebar + empty state), not be
    // replaced by a full-page ApiErrorState.
    await click(getByRole('button', '打开空间列表'));
    expect(queryAllByTestId('sidebar-stub').length).toBe(1);
    expect(getByTestId('empty-stub')).toBeTruthy();
  });

  it('does not show a notice when every projection succeeds', async () => {
    await renderWithQueryClient();
    expect(queryByRole('status', /投影失败/)).toBeNull();
    expect(document.body.textContent).not.toContain('投影失败');
    expect(getByTestId('empty-stub')).toBeTruthy();
  });

  it('retries the failed projection when the notice button is clicked', async () => {
    const refetch = vi.fn();
    hooksMock.useWorkers.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error('boom'),
      refetch,
    });

    await renderWithQueryClient();
    expect(getByText(/Workers 投影失败/)).toBeTruthy();
    await click(getByRole('button', '重试'));
    expect(refetch).toHaveBeenCalled();
  });
});
