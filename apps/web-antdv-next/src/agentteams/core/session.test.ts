import type { SessionAdapter } from './session';

import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { clearClientConfig, saveClientConfig } from '@/lib/client-config-store';
import { useMatrixStore } from '@/lib/matrix-store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { __resetRequestForTests, atFetch, AUTH_BOUNCE_KEY } from './request';
import {
  __resetSessionForTests,
  activeClientBearerToken,
  createDefaultSessionAdapter,
  entryUrl,
  getSessionAdapter,
  readAuthBounceParams,
  setSessionAdapter,
} from './session';

type FetchArgs = [input: RequestInfo | URL, init?: RequestInit];

const fetchMock = vi.fn<(...args: FetchArgs) => Promise<Response>>();

function urlOf(input: RequestInfo | URL): string {
  return input instanceof Request ? input.url : String(input);
}

function calledUrls(): string[] {
  return fetchMock.mock.calls.map(([input]) => urlOf(input));
}

function lastHeaders(): Headers {
  return new Headers(fetchMock.mock.calls.at(-1)?.[1]?.headers);
}

/** 把 `window.location` 换成可观察的桩（同 `client-config-tab.test.ts` 的做法）。 */
function stubLocation(href = 'http://localhost/') {
  const url = new URL(href);
  const replace = vi.fn<(target: string) => void>();
  vi.stubGlobal('location', {
    href: url.href,
    origin: url.origin,
    pathname: url.pathname,
    replace,
    search: url.search,
  });
  return replace;
}

function matrixLogin(): void {
  useMatrixStore.getState().setMatrixAuth({
    homeserver: 'http://hs:6867',
    userId: '@u:hs',
    deviceId: 'DEV',
    accessToken: 'matrix-tok',
  });
}

function saveControllerToken(token: string): void {
  saveClientConfig({
    matrix_homeservers: [],
    controller_urls: [],
    controller_token: token,
    sglang: { enabled: false, urls: [] },
  });
}

beforeEach(() => {
  __resetSessionForTests();
  __resetRequestForTests();
  clearClientConfig();
  useMatrixStore.getState().logout();
  useMatrixStore.setState({ homeserver: '' });
  useAgentTeamsStore.setState({ sessionUser: null, userLevel: 3 });
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response('{}', { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  __resetSessionForTests();
  __resetRequestForTests();
  vi.unstubAllGlobals();
});

describe('activeClientBearerToken (F7 client credential priority)', () => {
  it('returns null with no stored credentials', () => {
    expect(activeClientBearerToken()).toBeNull();
  });

  it('prefers the at_cfg controller_token (L1 full view) over the matrix token', () => {
    matrixLogin();
    saveControllerToken('l1-token');
    expect(activeClientBearerToken()).toBe('l1-token');
  });

  it('falls back to the matrix-store token when no controller_token', () => {
    matrixLogin();
    saveControllerToken('');
    expect(activeClientBearerToken()).toBe('matrix-tok');
  });

  it('ignores a stale matrix token when logged out', () => {
    matrixLogin();
    useMatrixStore.getState().logout();
    expect(activeClientBearerToken()).toBeNull();

    // 持久化里残留了 token、但登录标记已清：同样不用。
    useMatrixStore.setState({ accessToken: 'stale-tok', isLoggedIn: false });
    expect(activeClientBearerToken()).toBeNull();
  });
});

describe('缺省适配器：数据面请求头', () => {
  it('没有任何凭据时不给头', () => {
    expect(createDefaultSessionAdapter().getAuthHeaders()).toEqual({});
  });

  it('Bearer 优先用 at_cfg.controller_token，homeserver 仍取已登录的 matrix', () => {
    matrixLogin();
    saveControllerToken('l1-token');
    expect(createDefaultSessionAdapter().getAuthHeaders()).toEqual({
      authorization: 'Bearer l1-token',
      'x-agentteams-homeserver': 'http://hs:6867',
    });
  });

  it('没有 controller_token 时回落到 matrix token', () => {
    matrixLogin();
    expect(createDefaultSessionAdapter().getAuthHeaders()).toEqual({
      authorization: 'Bearer matrix-tok',
      'x-agentteams-homeserver': 'http://hs:6867',
    });
  });

  it('未登录时不注入 x-agentteams-homeserver（即使 store 里留着地址）', () => {
    useMatrixStore.getState().setHomeserver('http://hs:6867');
    saveControllerToken('l1-token');
    expect(createDefaultSessionAdapter().getAuthHeaders()).toEqual({
      authorization: 'Bearer l1-token',
    });
  });

  it('登出后陈旧的 matrix token 不进请求头', () => {
    matrixLogin();
    useMatrixStore.getState().logout();
    useMatrixStore.setState({ accessToken: 'stale-tok' });
    expect(createDefaultSessionAdapter().getAuthHeaders()).toEqual({});
  });

  it('injects the bearer and the logged-in homeserver into /api/agentteams/* (through atFetch)', async () => {
    matrixLogin();
    getSessionAdapter();
    await atFetch('/api/agentteams/teams');
    expect(lastHeaders().get('authorization')).toBe('Bearer matrix-tok');
    expect(lastHeaders().get('x-agentteams-homeserver')).toBe('http://hs:6867');
  });

  it('ignores non-data-plane URLs', async () => {
    matrixLogin();
    getSessionAdapter();
    await atFetch('/api/matrix/sync');
    expect(lastHeaders().get('authorization')).toBeNull();
    expect(lastHeaders().get('x-agentteams-homeserver')).toBeNull();
  });
});

describe('缺省适配器：其余成员', () => {
  it('clearCredentials 清掉 matrix 凭据并作废在途的 sync', () => {
    matrixLogin();
    const generation = useMatrixStore.getState().syncGeneration;
    createDefaultSessionAdapter().clearCredentials();
    const matrix = useMatrixStore.getState();
    expect(matrix.isLoggedIn).toBe(false);
    expect(matrix.accessToken).toBe('');
    expect(matrix.syncGeneration).toBe(generation + 1);
  });

  it('getLevel / getUser / hasSessionUser 读 agentteams-store 的当前值', () => {
    const adapter = createDefaultSessionAdapter();
    expect(adapter.getLevel()).toBe(3);
    expect(adapter.getUser()).toBeNull();
    expect(adapter.hasSessionUser()).toBe(false);

    useAgentTeamsStore.setState({ sessionUser: 'alice', userLevel: 1 });
    expect(adapter.getLevel()).toBe(1);
    expect(adapter.getUser()).toBe('alice');
    expect(adapter.hasSessionUser()).toBe(true);
  });

  it('useLevel 跟随 store 变化', () => {
    const level = createDefaultSessionAdapter().useLevel();
    expect(level.value).toBe(3);
    useAgentTeamsStore.getState().setUserLevel(2);
    expect(level.value).toBe(2);
  });

  it('logout 先清服务端会话，再回到去掉弹回参数的当前地址', async () => {
    const replace = stubLocation(
      'http://localhost/agentteams/workers?reason=unauthorized&from=data401&x=1',
    );
    let replaceCallsAtLogout = -1;
    fetchMock.mockImplementation(async () => {
      replaceCallsAtLogout = replace.mock.calls.length;
      return new Response('{}', { status: 200 });
    });

    await createDefaultSessionAdapter().logout();

    expect(calledUrls()).toEqual(['/api/auth/logout/']);
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(replaceCallsAtLogout).toBe(0);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(
      'http://localhost/agentteams/workers?x=1',
    );
  });

  it('logout 请求失败也照样离开页面', async () => {
    const replace = stubLocation('http://localhost/agentteams/workers');
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await createDefaultSessionAdapter().logout();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith('http://localhost/agentteams/workers');
  });

  it('onUnauthorized 整页回到当前地址并带上原因参数', async () => {
    const replace = stubLocation(
      'http://localhost/agentteams/workers?tab=logs',
    );
    await createDefaultSessionAdapter().onUnauthorized({
      from: 'data401',
      reason: 'unauthorized',
      url: '/api/agentteams/teams',
    });
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(
      'http://localhost/agentteams/workers?tab=logs&reason=unauthorized&from=data401',
    );
  });
});

describe('createDefaultSessionAdapter 的覆盖项', () => {
  it('只替换传入的成员，其余保持缺省实现', () => {
    matrixLogin();
    useAgentTeamsStore.setState({ sessionUser: 'alice', userLevel: 2 });
    const onUnauthorized = vi.fn<SessionAdapter['onUnauthorized']>();
    const adapter = createDefaultSessionAdapter({
      getLevel: () => 1,
      onUnauthorized,
    });

    expect(adapter.getLevel()).toBe(1);
    expect(adapter.onUnauthorized).toBe(onUnauthorized);
    expect(adapter.getUser()).toBe('alice');
    expect(adapter.hasSessionUser()).toBe(true);
    expect(adapter.useLevel().value).toBe(2);
    expect(adapter.getAuthHeaders()).toEqual({
      authorization: 'Bearer matrix-tok',
      'x-agentteams-homeserver': 'http://hs:6867',
    });
  });

  it('覆盖 getAuthHeaders / clearCredentials 后不再碰 matrix-store', () => {
    matrixLogin();
    const clearCredentials = vi.fn<() => void>();
    const adapter = createDefaultSessionAdapter({
      clearCredentials,
      getAuthHeaders: () => ({ authorization: 'Bearer host-tok' }),
    });

    expect(adapter.getAuthHeaders()).toEqual({
      authorization: 'Bearer host-tok',
    });
    adapter.clearCredentials();
    expect(clearCredentials).toHaveBeenCalledTimes(1);
    expect(useMatrixStore.getState().isLoggedIn).toBe(true);
  });

  it('每次调用给出互不影响的新对象', () => {
    const first = createDefaultSessionAdapter({ getLevel: () => 1 });
    const second = createDefaultSessionAdapter();
    expect(second).not.toBe(first);
    expect(second.getLevel()).toBe(3);
  });
});

describe('getSessionAdapter / setSessionAdapter', () => {
  it('getSessionAdapter 未安装时惰性装上缺省实现，之后返回同一个', async () => {
    matrixLogin();
    // 还没人取过适配器：请求层不注入。
    await atFetch('/api/agentteams/teams');
    expect(fetchMock.mock.calls[0]?.[1]).toBeUndefined();

    const adapter = getSessionAdapter();
    expect(getSessionAdapter()).toBe(adapter);
    expect(adapter.getAuthHeaders().authorization).toBe('Bearer matrix-tok');

    // 惰性安装的同时接到了请求层上。
    await atFetch('/api/agentteams/teams');
    expect(lastHeaders().get('authorization')).toBe('Bearer matrix-tok');
  });

  it('setSessionAdapter 替换当前适配器，请求层改用它注入凭据', async () => {
    matrixLogin();
    getSessionAdapter();
    const host = createDefaultSessionAdapter({
      getAuthHeaders: () => ({ authorization: 'Bearer host-tok' }),
    });

    setSessionAdapter(host);

    expect(getSessionAdapter()).toBe(host);
    await atFetch('/api/agentteams/teams');
    expect(lastHeaders().get('authorization')).toBe('Bearer host-tok');
    expect(lastHeaders().get('x-agentteams-homeserver')).toBeNull();
  });

  it('setSessionAdapter 之后数据面 401 走新适配器的清理与回调', async () => {
    matrixLogin();
    const clearCredentials = vi.fn<() => void>();
    const onUnauthorized = vi.fn<SessionAdapter['onUnauthorized']>();
    setSessionAdapter(
      createDefaultSessionAdapter({ clearCredentials, onUnauthorized }),
    );
    fetchMock.mockImplementation(
      async () => new Response('unauthorized', { status: 401 }),
    );

    await atFetch('/api/agentteams/teams');

    expect(clearCredentials).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalledWith({
      from: 'data401',
      reason: 'unauthorized',
      url: '/api/agentteams/teams',
    });
    // 被覆盖掉的缺省清理没有执行。
    expect(useMatrixStore.getState().isLoggedIn).toBe(true);
  });

  it('__resetSessionForTests 卸载适配器：请求层不再注入，下次取到新的缺省实现', async () => {
    matrixLogin();
    const before = getSessionAdapter();
    __resetSessionForTests();

    await atFetch('/api/agentteams/teams');
    expect(fetchMock.mock.calls[0]?.[1]).toBeUndefined();
    expect(getSessionAdapter()).not.toBe(before);
  });
});

describe('数据面 401（缺省适配器端到端）', () => {
  function bounceTargets(replace: ReturnType<typeof stubLocation>): URL[] {
    return replace.mock.calls.map(
      ([target]) => new URL(target, window.location.href),
    );
  }

  function expectBouncedOnce(replace: ReturnType<typeof stubLocation>): void {
    expect(replace).toHaveBeenCalledTimes(1);
    const [target] = bounceTargets(replace);
    expect(target?.searchParams.get('reason')).toBe('unauthorized');
    expect(target?.searchParams.get('from')).toBe('data401');
  }

  it('on a data-plane 401: clears the server session, then the matrix credential, then bounces once', async () => {
    const replace = stubLocation();
    matrixLogin();
    getSessionAdapter();
    let replaceCallsAtLogout = -1;
    let loggedInAtLogout: boolean | null = null;
    fetchMock.mockImplementation(async (input) => {
      if (urlOf(input).includes('/api/auth/logout')) {
        replaceCallsAtLogout = replace.mock.calls.length;
        loggedInAtLogout = useMatrixStore.getState().isLoggedIn;
      }
      return new Response('unauthorized', { status: 401 });
    });

    await atFetch('/api/agentteams/teams');

    const logoutCall = fetchMock.mock.calls.find(([input]) =>
      urlOf(input).includes('/api/auth/logout'),
    );
    expect(logoutCall).toBeDefined();
    expect(logoutCall?.[1]?.method).toBe('POST');
    expect(logoutCall?.[1]?.credentials).toBe('same-origin');
    // the HttpOnly session cookie is cleared BEFORE the page reloads, else
    // the reloaded page authenticates again and the bounce loops forever.
    expect(replaceCallsAtLogout).toBe(0);
    expect(loggedInAtLogout).toBe(true);
    expect(useMatrixStore.getState().isLoggedIn).toBe(false);
    expect(useMatrixStore.getState().accessToken).toBe('');
    expectBouncedOnce(replace);
    expect(window.sessionStorage.getItem(AUTH_BOUNCE_KEY)).not.toBeNull();
  });

  // 差异（已记录的有意偏差，parity/B2a-shell.md §2.3）：原版弹回固定回入口 `/?reason=unauthorized&from=data401`；目标留在当前路径并保留原有查询参数。
  it.fails('bounces to the entry page `/` (original bounce target)', async () => {
    const replace = stubLocation(
      'http://localhost/agentteams/workers?tab=logs',
    );
    matrixLogin();
    getSessionAdapter();
    fetchMock.mockImplementation(
      async () => new Response('unauthorized', { status: 401 }),
    );

    await atFetch('/api/agentteams/teams');

    expect(replace).toHaveBeenCalledWith('/?reason=unauthorized&from=data401');
  });

  it('does not bounce a second time within 10s (hands the 401 back to the caller)', async () => {
    const replace = stubLocation();
    matrixLogin();
    getSessionAdapter();
    // Simulates the reloaded page: the in-realm `redirecting` flag is gone,
    // but the sessionStorage bounce timestamp survives.
    window.sessionStorage.setItem(AUTH_BOUNCE_KEY, String(Date.now()));
    fetchMock.mockImplementation(
      async () => new Response('still unauthorized', { status: 401 }),
    );

    const res = await atFetch('/api/agentteams/teams');

    expect(res.status).toBe(401);
    expect(replace).not.toHaveBeenCalled();
    // credentials stay intact: the page decides what to show, we do not
    // silently log the user out on a repeated 401.
    expect(useMatrixStore.getState().isLoggedIn).toBe(true);
    expect(
      calledUrls().filter((url) => url.includes('/api/auth/logout')),
    ).toHaveLength(0);
  });

  it('keeps a valid session when an upstream request answers 401 (skills permission)', async () => {
    const replace = stubLocation();
    matrixLogin();
    getSessionAdapter();
    fetchMock.mockImplementation(async (input) => {
      if (urlOf(input).includes('/api/auth/session')) {
        return Response.json({
          authenticated: true,
          username: 'alice',
          level: 2,
        });
      }
      return Response.json(
        { error: 'forbidden', detail: 'skills are not permitted' },
        { status: 401 },
      );
    });

    const res = await atFetch('/api/agentteams/workers/w1/skills');

    // The 401 is handed to the page; the credential stays intact.
    expect(res.status).toBe(401);
    expect(replace).not.toHaveBeenCalled();
    expect(useMatrixStore.getState().isLoggedIn).toBe(true);
    expect(calledUrls().some((url) => url.includes('/api/auth/logout'))).toBe(
      false,
    );
    // The authoritative session probe was consulted before deciding.
    expect(calledUrls().some((url) => url.includes('/api/auth/session'))).toBe(
      true,
    );
  });

  it('does not reload the login form when the anonymous reconnect probe receives 401', async () => {
    const replace = stubLocation();
    getSessionAdapter();
    fetchMock.mockImplementation(
      async () => new Response('unauthorized', { status: 401 }),
    );
    await atFetch('/api/agentteams/healthz/');
    expect(replace).not.toHaveBeenCalled();
  });

  it('still redirects an expired stateful session without a browser bearer token', async () => {
    const replace = stubLocation();
    getSessionAdapter();
    useAgentTeamsStore.setState({ sessionUser: 'admin' });
    fetchMock.mockImplementation(
      async () => new Response('unauthorized', { status: 401 }),
    );
    await atFetch('/api/agentteams/teams');
    expect(replace).toHaveBeenCalledTimes(1);
    expectBouncedOnce(replace);
  });

  it('does not let an anonymous in-flight probe log out a newly authenticated user', async () => {
    const replace = stubLocation();
    getSessionAdapter();
    fetchMock.mockImplementation(async () => {
      useAgentTeamsStore.setState({ sessionUser: 'admin' });
      return new Response('unauthorized', { status: 401 });
    });
    await atFetch('/api/agentteams/healthz/');
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('入口地址参数', () => {
  it('readAuthBounceParams 识别数据面 401 弹回', () => {
    stubLocation(
      'http://localhost/agentteams?reason=unauthorized&from=data401',
    );
    expect(readAuthBounceParams()).toEqual({
      fromData401: true,
      reason: 'unauthorized',
      setup: false,
    });
  });

  it('readAuthBounceParams：只有 reason 不算数据面弹回，setup=1 单独识别', () => {
    stubLocation('http://localhost/agentteams?reason=unauthorized&setup=1');
    expect(readAuthBounceParams()).toEqual({
      fromData401: false,
      reason: 'unauthorized',
      setup: true,
    });

    stubLocation('http://localhost/agentteams');
    expect(readAuthBounceParams()).toEqual({
      fromData401: false,
      reason: null,
      setup: false,
    });
  });

  it('entryUrl 去掉弹回参数，其余查询参数保留', () => {
    stubLocation(
      'http://localhost/agentteams?reason=unauthorized&from=data401&x=1',
    );
    expect(entryUrl()).toBe('http://localhost/agentteams?x=1');
  });
});
