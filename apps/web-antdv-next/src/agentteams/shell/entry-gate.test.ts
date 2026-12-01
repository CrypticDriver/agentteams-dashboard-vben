import type { EntryGateState } from './entry-gate';

import { __resetRequestForTests } from '@/core/request';
import { __resetSessionForTests } from '@/core/session';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  __resetEntryGateForTests,
  ensureEntryGate,
  entryGateView,
  isEntryGateEnabled,
  reloadEntry,
  setEntryGateEnabled,
  useEntryGate,
} from './entry-gate';

type Handler = () => Promise<Response> | Response;

function json(payload: unknown, status = 200): Response {
  return Response.json(payload, { status });
}

/** 按路径派发的 fetch 桩；没登记的路径抛网络错误。 */
function stubFetch(routes: Record<string, Handler>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    const handler = routes[path];
    if (!handler) throw new TypeError(`network error: ${path}`);
    return handler();
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function pathsOf(fetchMock: ReturnType<typeof stubFetch>): string[] {
  return fetchMock.mock.calls.map(
    ([input]) => new URL(String(input), 'http://localhost').pathname,
  );
}

const MODE = '/api/agentteams/mode/';
const SESSION = '/api/auth/session/';
const SETUP_STATUS = '/api/agentteams/setup/status/';
const BACKENDS = '/api/agentteams/setup/backends/';

function setSearch(search: string): void {
  window.history.replaceState(null, '', `/${search}`);
}

/** 探测尾巴（`void probeSetupStatus()` / `void probeBackends()`）落定。 */
async function settleView(expected: string): Promise<void> {
  const { view } = useEntryGate();
  await vi.waitFor(() => expect(view.value).toBe(expected));
}

function gate(overrides: Partial<EntryGateState>): EntryGateState {
  return {
    auth: { status: 'loading' },
    authMode: null,
    dataPlaneRejected: false,
    defaultHomeservers: null,
    forceSetup: false,
    preSetup: { status: 'loading' },
    setup: { status: 'loading' },
    staticDetail: undefined,
    staticReason: null,
    ...overrides,
  };
}

beforeEach(() => {
  __resetEntryGateForTests();
  __resetRequestForTests();
  __resetSessionForTests();
  useAgentTeamsStore.setState({ sessionUser: null, userLevel: 3 });
  useHitlInboxStore.setState({ pendingChatRoomId: null });
  setSearch('');
});

afterEach(() => {
  vi.unstubAllGlobals();
  __resetEntryGateForTests();
  setSearch('');
});

describe('entryGateView: 原版 Home 组件的渲染分支', () => {
  it('auth=unreachable → 后端不可达卡片（优先于其它状态）', () => {
    expect(
      entryGateView(
        gate({ auth: { status: 'unreachable' }, authMode: 'stateless' }),
      ),
    ).toBe('unreachable');
  });

  it('auth=loading → 什么都不渲染', () => {
    expect(entryGateView(gate({}))).toBe('loading');
  });

  it('已登录但 setup 还在查 → 什么都不渲染', () => {
    expect(entryGateView(gate({ auth: { status: 'authenticated' } }))).toBe(
      'loading',
    );
  });

  it('未登录 + stateless → 无状态登录页（不看 preSetup）', () => {
    expect(
      entryGateView(
        gate({ auth: { status: 'unauthenticated' }, authMode: 'stateless' }),
      ),
    ).toBe('stateless-login');
  });

  it('未登录 + stateful + preSetup 还在查 → 什么都不渲染', () => {
    expect(
      entryGateView(
        gate({ auth: { status: 'unauthenticated' }, authMode: 'stateful' }),
      ),
    ).toBe('loading');
  });

  it('未登录 + stateful + preSetup=required → 后端配置页', () => {
    expect(
      entryGateView(
        gate({
          auth: { status: 'unauthenticated' },
          authMode: 'stateful',
          preSetup: { status: 'required' },
        }),
      ),
    ).toBe('backend-setup');
  });

  it('未登录 + stateful + preSetup=complete → 登录页', () => {
    expect(
      entryGateView(
        gate({
          auth: { status: 'unauthenticated' },
          authMode: 'stateful',
          preSetup: { status: 'complete' },
        }),
      ),
    ).toBe('login');
  });

  it('已登录 + setup=required → 首次启动向导', () => {
    expect(
      entryGateView(
        gate({
          auth: { status: 'authenticated' },
          setup: { status: 'required' },
        }),
      ),
    ).toBe('setup-wizard');
  });

  it('已登录 + setup=complete → 放行', () => {
    expect(
      entryGateView(
        gate({
          auth: { status: 'authenticated' },
          setup: { status: 'complete' },
        }),
      ),
    ).toBe('ready');
  });
});

describe('入口探测：stateful 模式', () => {
  it('已登录：写入等级与用户名，setup 完成后放行', async () => {
    const fetchMock = stubFetch({
      [MODE]: () => json({ authMode: 'stateful' }),
      [SESSION]: () =>
        json({ authenticated: true, level: 2, username: 'alice' }),
      [SETUP_STATUS]: () => json({ setupRequired: false }),
    });
    const { ready, state, view } = useEntryGate();
    expect(view.value).toBe('loading');
    expect(ready.value).toBe(false);

    await ensureEntryGate();
    await settleView('ready');
    expect(ready.value).toBe(true);
    expect(state.authMode).toBe('stateful');
    expect(state.auth).toEqual({ status: 'authenticated', username: 'alice' });
    expect(useAgentTeamsStore.getState().userLevel).toBe(2);
    expect(useAgentTeamsStore.getState().sessionUser).toBe('alice');
    expect(pathsOf(fetchMock)).toEqual([MODE, SESSION, SETUP_STATUS]);
  });

  it('session 响应没有 level 字段 → 回落到 3（完整导航）', async () => {
    useAgentTeamsStore.setState({ userLevel: 1 });
    stubFetch({
      [MODE]: () => json({}),
      [SESSION]: () => json({ authenticated: true }),
      [SETUP_STATUS]: () => json({}),
    });
    await ensureEntryGate();
    await settleView('ready');
    expect(useAgentTeamsStore.getState().userLevel).toBe(3);
    expect(useAgentTeamsStore.getState().sessionUser).toBeNull();
  });

  it('setupRequired → 首次启动向导', async () => {
    stubFetch({
      [MODE]: () => json({ authMode: 'stateful' }),
      [SESSION]: () => json({ authenticated: true, level: 3 }),
      [SETUP_STATUS]: () => json({ setupRequired: true }),
    });
    await ensureEntryGate();
    await settleView('setup-wizard');
    const { ready, state } = useEntryGate();
    expect(state.setup).toEqual({ status: 'required' });
    expect(ready.value).toBe(false);
  });

  it('setup 状态接口失败 → 当作已完成', async () => {
    stubFetch({
      [MODE]: () => json({ authMode: 'stateful' }),
      [SESSION]: () => json({ authenticated: true, level: 3 }),
    });
    await ensureEntryGate();
    await settleView('ready');
    const { ready, state } = useEntryGate();
    expect(state.setup).toEqual({ status: 'complete' });
    expect(ready.value).toBe(true);
  });

  it('未登录 + 后端已配置 → 登录页', async () => {
    const fetchMock = stubFetch({
      [MODE]: () => json({ authMode: 'stateful' }),
      [SESSION]: () => json({ authenticated: false }),
      [BACKENDS]: () => json({ configured: true }),
    });
    await ensureEntryGate();
    await settleView('login');
    const { state } = useEntryGate();
    expect(state.forceSetup).toBe(false);
    expect(state.dataPlaneRejected).toBe(false);
    expect(pathsOf(fetchMock)).toEqual([MODE, SESSION, BACKENDS]);
  });

  it('未登录 + 后端未配置 → 后端配置页', async () => {
    stubFetch({
      [MODE]: () => json({ authMode: 'stateful' }),
      [SESSION]: () => json({ authenticated: false }),
      [BACKENDS]: () => json({ configured: false }),
    });
    await ensureEntryGate();
    await settleView('backend-setup');
    expect(useEntryGate().state.forceSetup).toBe(false);
  });

  it('未登录 + ?setup=1 → 强制后端配置页（即使已配置）', async () => {
    setSearch('?setup=1');
    stubFetch({
      [MODE]: () => json({ authMode: 'stateful' }),
      [SESSION]: () => json({ authenticated: false }),
      [BACKENDS]: () => json({ configured: true }),
    });
    await ensureEntryGate();
    await settleView('backend-setup');
    expect(useEntryGate().state.forceSetup).toBe(true);
  });

  it('后端配置接口失败：无 ?setup=1 → 登录页；有 → 后端配置页', async () => {
    stubFetch({
      [MODE]: () => json({ authMode: 'stateful' }),
      [SESSION]: () => json({ authenticated: false }),
    });
    await ensureEntryGate();
    await settleView('login');
    expect(useEntryGate().state.preSetup).toEqual({ status: 'complete' });

    __resetEntryGateForTests();
    setSearch('?setup=1');
    await ensureEntryGate();
    await settleView('backend-setup');
    expect(useEntryGate().state.forceSetup).toBe(true);
  });

  it('数据面 401 弹回（?reason=unauthorized&from=data401）→ 登录页带 dataPlaneRejected', async () => {
    setSearch('?reason=unauthorized&from=data401');
    stubFetch({
      [MODE]: () => json({ authMode: 'stateful' }),
      [SESSION]: () => json({ authenticated: false }),
      [BACKENDS]: () => json({ configured: true }),
    });
    await ensureEntryGate();
    await settleView('login');
    expect(useEntryGate().state.dataPlaneRejected).toBe(true);
  });

  it('session 请求失败 → 未登录（preSetup 不再探测，保持 loading → 什么都不渲染）', async () => {
    const fetchMock = stubFetch({
      [MODE]: () => json({ authMode: 'stateful' }),
    });
    await ensureEntryGate();
    const { state, view } = useEntryGate();
    expect(state.auth).toEqual({ status: 'unauthenticated' });
    expect(state.preSetup).toEqual({ status: 'loading' });
    expect(view.value).toBe('loading');
    expect(pathsOf(fetchMock)).toEqual([MODE, SESSION]);
  });

  it('mode 探测本身失败 → 按 stateful 降级到登录页，不再发后续请求', async () => {
    const fetchMock = stubFetch({});
    await ensureEntryGate();
    const { state, view } = useEntryGate();
    expect(view.value).toBe('login');
    expect(state.authMode).toBe('stateful');
    expect(state.preSetup).toEqual({ status: 'complete' });
    expect(pathsOf(fetchMock)).toEqual([MODE]);
  });
});

describe('入口探测：stateless 模式', () => {
  it('已登录：level 缺省回落到 1，setup 完成后放行', async () => {
    const fetchMock = stubFetch({
      [MODE]: () =>
        json({ authMode: 'stateless', defaultHomeservers: ['https://hs'] }),
      [SESSION]: () => json({ authenticated: true, username: 'bob' }),
      [SETUP_STATUS]: () => json({ setupRequired: false }),
    });
    await ensureEntryGate();
    await settleView('ready');
    const { state } = useEntryGate();
    expect(state.authMode).toBe('stateless');
    expect(state.defaultHomeservers).toEqual(['https://hs']);
    expect(useAgentTeamsStore.getState().userLevel).toBe(1);
    expect(useAgentTeamsStore.getState().sessionUser).toBe('bob');
    // 无状态模式不探测登录前的后端配置
    expect(pathsOf(fetchMock)).toEqual([MODE, SESSION, SETUP_STATUS]);
  });

  it('defaultHomeservers 不是数组时忽略', async () => {
    stubFetch({
      [MODE]: () => json({ authMode: 'stateless', defaultHomeservers: 'x' }),
      [SESSION]: () => json({ authenticated: false }),
    });
    await ensureEntryGate();
    expect(useEntryGate().state.defaultHomeservers).toBeNull();
  });

  it('未登录 → 无状态登录页，不探测后端配置', async () => {
    const fetchMock = stubFetch({
      [MODE]: () => json({ authMode: 'stateless' }),
      [SESSION]: () => json({ authenticated: false }),
    });
    await ensureEntryGate();
    const { state, view } = useEntryGate();
    expect(view.value).toBe('stateless-login');
    expect(state.staticReason).toBeNull();
    expect(state.staticDetail).toBeUndefined();
    expect(state.dataPlaneRejected).toBe(false);
    expect(pathsOf(fetchMock)).toEqual([MODE, SESSION]);
  });

  it('reason=invalid → staticReason=invalid，并带上 detail', async () => {
    stubFetch({
      [MODE]: () => json({ authMode: 'stateless' }),
      [SESSION]: () =>
        json({ authenticated: false, detail: 'bad token', reason: 'invalid' }),
    });
    await ensureEntryGate();
    const { state } = useEntryGate();
    expect(state.staticReason).toBe('invalid');
    expect(state.staticDetail).toBe('bad token');
  });

  it('?reason=unauthorized 弹回 → staticReason=unauthorized；带 from=data401 时 dataPlaneRejected', async () => {
    setSearch('?reason=unauthorized');
    stubFetch({
      [MODE]: () => json({ authMode: 'stateless' }),
      [SESSION]: () => json({ authenticated: false }),
    });
    await ensureEntryGate();
    expect(useEntryGate().state.staticReason).toBe('unauthorized');
    expect(useEntryGate().state.dataPlaneRejected).toBe(false);

    __resetEntryGateForTests();
    setSearch('?reason=unauthorized&from=data401');
    await ensureEntryGate();
    expect(useEntryGate().state.staticReason).toBe('unauthorized');
    expect(useEntryGate().state.dataPlaneRejected).toBe(true);
  });

  it('session 的 reason=invalid 优先于地址栏的 unauthorized', async () => {
    setSearch('?reason=unauthorized');
    stubFetch({
      [MODE]: () => json({ authMode: 'stateless' }),
      [SESSION]: () => json({ authenticated: false, reason: 'invalid' }),
    });
    await ensureEntryGate();
    expect(useEntryGate().state.staticReason).toBe('invalid');
  });

  it('reason=unreachable → 后端不可达卡片（不是登录页）', async () => {
    stubFetch({
      [MODE]: () => json({ authMode: 'stateless' }),
      [SESSION]: () => json({ authenticated: false, reason: 'unreachable' }),
    });
    await ensureEntryGate();
    expect(useEntryGate().view.value).toBe('unreachable');
  });

  it('session 请求失败 → 后端不可达卡片', async () => {
    stubFetch({
      [MODE]: () => json({ authMode: 'stateless' }),
    });
    await ensureEntryGate();
    expect(useEntryGate().view.value).toBe('unreachable');
  });
});

describe('登录前保住房间深链（路由桥在登录前就把 ?room= 收进 store 并从地址里去掉）', () => {
  const ROOM = '!team-alpha:agentteams.local';

  it('未登录：探测结束后把待打开的房间写回地址，其它参数不动', async () => {
    stubFetch({
      [MODE]: () => json({ authMode: 'stateful' }),
      [SESSION]: () => json({ authenticated: false }),
      [BACKENDS]: () => json({ configured: true }),
    });
    setSearch('?q=hello');
    useHitlInboxStore.getState().setPendingChatRoomId(ROOM);
    await ensureEntryGate();
    const params = new URLSearchParams(window.location.search);
    expect(params.get('room')).toBe(ROOM);
    expect(params.get('q')).toBe('hello');
  });

  it('已登录：不改地址（房间参数由路由桥按原版规则消费后去掉）', async () => {
    stubFetch({
      [MODE]: () => json({ authMode: 'stateful' }),
      [SESSION]: () => json({ authenticated: true, level: 3 }),
      [SETUP_STATUS]: () => json({ setupRequired: false }),
    });
    setSearch('?q=hello');
    useHitlInboxStore.getState().setPendingChatRoomId(ROOM);
    await ensureEntryGate();
    expect(window.location.search).toBe('?q=hello');
  });

  it('没有待打开的房间、或地址里本来就有 room：不改地址', async () => {
    stubFetch({
      [MODE]: () => json({ authMode: 'stateful' }),
      [SESSION]: () => json({ authenticated: false }),
      [BACKENDS]: () => json({ configured: true }),
    });
    setSearch('?room=other');
    useHitlInboxStore.getState().setPendingChatRoomId(ROOM);
    await ensureEntryGate();
    expect(window.location.search).toBe('?room=other');

    __resetEntryGateForTests();
    useHitlInboxStore.setState({ pendingChatRoomId: null });
    setSearch('?q=hello');
    await ensureEntryGate();
    expect(window.location.search).toBe('?q=hello');
  });

  it('reloadEntry()：刷新前同样写回（探测结束后才出现的待打开房间）', () => {
    const reload = vi.fn();
    vi.stubGlobal('location', {
      get href() {
        return window.document.URL;
      },
      reload,
    });
    setSearch('?q=hello');
    useHitlInboxStore.getState().setPendingChatRoomId(ROOM);
    reloadEntry();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(
      new URLSearchParams(window.document.location.search).get('room'),
    ).toBe(ROOM);
  });
});

describe('应用级单例', () => {
  it('全应用只探测一次：多次 useEntryGate / ensureEntryGate 共用同一次探测', async () => {
    const fetchMock = stubFetch({
      [MODE]: () => json({ authMode: 'stateful' }),
      [SESSION]: () => json({ authenticated: true, level: 3 }),
      [SETUP_STATUS]: () => json({ setupRequired: false }),
    });
    const first = ensureEntryGate();
    useEntryGate();
    useEntryGate();
    expect(ensureEntryGate()).toBe(first);
    await first;
    await settleView('ready');
    useEntryGate();
    await ensureEntryGate();
    expect(pathsOf(fetchMock)).toEqual([MODE, SESSION, SETUP_STATUS]);
  });

  it('各处 useEntryGate() 读到同一份状态', async () => {
    stubFetch({
      [MODE]: () => json({ authMode: 'stateless' }),
      [SESSION]: () => json({ authenticated: false }),
    });
    const a = useEntryGate();
    const b = useEntryGate();
    await ensureEntryGate();
    expect(a.view.value).toBe('stateless-login');
    expect(b.view.value).toBe('stateless-login');
    expect(a.ready).toBe(b.ready);
  });

  it('状态对外只读', () => {
    stubFetch({});
    const { state } = useEntryGate();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    (state as { authMode: unknown }).authMode = 'stateless';
    expect(state.authMode).not.toBe('stateless');
    warn.mockRestore();
  });
});

describe('关掉鉴权门（installAgentTeams 的 entryGate: false）', () => {
  it('恒为就绪，不发任何探测请求，不改 store 的等级与用户名', async () => {
    const fetchMock = stubFetch({});
    useAgentTeamsStore.setState({ sessionUser: 'host-user', userLevel: 2 });
    setEntryGateEnabled(false);
    expect(isEntryGateEnabled()).toBe(false);

    const { ready, view } = useEntryGate();
    await ensureEntryGate();
    expect(view.value).toBe('ready');
    expect(ready.value).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAgentTeamsStore.getState().userLevel).toBe(2);
    expect(useAgentTeamsStore.getState().sessionUser).toBe('host-user');
  });

  it('重新打开后按探测结果走', async () => {
    stubFetch({
      [MODE]: () => json({ authMode: 'stateless' }),
      [SESSION]: () => json({ authenticated: false }),
    });
    setEntryGateEnabled(false);
    const { view } = useEntryGate();
    expect(view.value).toBe('ready');
    setEntryGateEnabled(true);
    expect(view.value).toBe('loading');
    await ensureEntryGate();
    expect(view.value).toBe('stateless-login');
  });
});
