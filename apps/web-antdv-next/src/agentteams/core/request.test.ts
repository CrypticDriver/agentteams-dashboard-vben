import type { RequestSession, UnauthorizedInfo } from './request';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  __resetRequestForTests,
  atFetch,
  AUTH_BOUNCE_KEY,
  AUTH_BOUNCE_WINDOW_MS,
  configureRequest,
  getRequestBaseUrl,
  resetUnauthorizedState,
  resolveApiUrl,
} from './request';

type FetchArgs = [input: RequestInfo | URL, init?: RequestInit];

const fetchMock = vi.fn<(...args: FetchArgs) => Promise<Response>>();

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

/** 按请求地址里的片段给响应；没匹配上的回 200 `{}`。 */
function route(table: Record<string, () => Response>): void {
  fetchMock.mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    for (const [fragment, make] of Object.entries(table)) {
      if (url.includes(fragment)) return make();
    }
    return json({});
  });
}

function calledUrls(): string[] {
  return fetchMock.mock.calls.map(([input]) =>
    input instanceof Request ? input.url : String(input),
  );
}

function headersOfCall(index: number): Headers {
  return new Headers(fetchMock.mock.calls[index]?.[1]?.headers);
}

interface TestSession extends RequestSession {
  clearCredentials: ReturnType<typeof vi.fn<() => void>>;
  onUnauthorized: ReturnType<typeof vi.fn<(info: UnauthorizedInfo) => void>>;
}

function makeSession(
  options: { headers?: Record<string, string>; user?: boolean } = {},
): TestSession {
  return {
    clearCredentials: vi.fn<() => void>(),
    getAuthHeaders: () => options.headers ?? {},
    hasSessionUser: () => options.user ?? false,
    onUnauthorized: vi.fn<(info: UnauthorizedInfo) => void>(),
  };
}

beforeEach(() => {
  __resetRequestForTests();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(json({}));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('atFetch 透传', () => {
  it('未配置会话与基址时参数原样交给 fetch', async () => {
    const init: RequestInit = { body: '{}', method: 'POST' };
    await atFetch('/api/agentteams/workers/', init);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, passedInit] = fetchMock.mock.calls[0] as FetchArgs;
    expect(input).toBe('/api/agentteams/workers/');
    expect(passedInit).toBe(init);
  });

  it('URL 与 Request 入参也原样透传', async () => {
    const url = new URL('http://localhost/api/agentteams/teams/');
    await atFetch(url);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(url);

    const request = new Request('http://localhost/api/agentteams/teams/');
    await atFetch(request);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(request);
  });

  it('有会话但没有可注入的头时仍原样透传', async () => {
    configureRequest({ session: makeSession() });
    const init: RequestInit = { method: 'GET' };
    await atFetch('/api/agentteams/workers/', init);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/agentteams/workers/');
    expect(fetchMock.mock.calls[0]?.[1]).toBe(init);
  });

  it('每次调用取当时的 globalThis.fetch（测试里的 stub 生效）', async () => {
    const other = vi.fn<(...args: FetchArgs) => Promise<Response>>();
    other.mockResolvedValue(json({ ok: true }));
    vi.stubGlobal('fetch', other);
    await atFetch('/api/agentteams/workers/');
    expect(other).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('接口基址', () => {
  it('去掉基址末尾的斜杠', () => {
    configureRequest({ baseUrl: 'https://api.example.com//' });
    expect(getRequestBaseUrl()).toBe('https://api.example.com');
  });

  it('只给 /api/ 开头的相对路径拼基址', async () => {
    configureRequest({ baseUrl: 'https://api.example.com/' });
    expect(resolveApiUrl('/api/agentteams/workers/')).toBe(
      'https://api.example.com/api/agentteams/workers/',
    );
    expect(resolveApiUrl('/favicon.ico')).toBe('/favicon.ico');

    await atFetch('/api/agentteams/workers/');
    await atFetch('/assets/logo.svg');
    await atFetch('https://other.example.com/x');
    expect(calledUrls()).toEqual([
      'https://api.example.com/api/agentteams/workers/',
      '/assets/logo.svg',
      'https://other.example.com/x',
    ]);
  });

  it('路径的尾斜杠不改', async () => {
    configureRequest({ baseUrl: '/gateway' });
    await atFetch('/api/agentteams/workers');
    await atFetch('/api/agentteams/workers/?limit=5');
    expect(calledUrls()).toEqual([
      '/gateway/api/agentteams/workers',
      '/gateway/api/agentteams/workers/?limit=5',
    ]);
  });

  it('跨源基址：缺省或 same-origin 的 credentials 改成 include，显式值保留', async () => {
    configureRequest({ baseUrl: 'https://api.example.com' });
    await atFetch('/api/agentteams/a/');
    await atFetch('/api/agentteams/b/', { credentials: 'same-origin' });
    await atFetch('/api/agentteams/c/', { credentials: 'omit' });
    expect(fetchMock.mock.calls.map(([, init]) => init?.credentials)).toEqual([
      'include',
      'include',
      'omit',
    ]);
  });

  it('crossOriginCredentials 可配置', async () => {
    configureRequest({
      baseUrl: 'https://api.example.com',
      crossOriginCredentials: 'omit',
    });
    await atFetch('/api/agentteams/a/');
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('omit');
  });

  it('同源基址不改 credentials', async () => {
    configureRequest({ baseUrl: '/gateway' });
    const init: RequestInit = { method: 'GET' };
    await atFetch('/api/agentteams/a/', init);
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBeUndefined();
  });

  it('已带基址的绝对地址不重复拼接，仍按数据面处理', async () => {
    configureRequest({
      baseUrl: 'https://api.example.com',
      session: makeSession({ headers: { authorization: 'Bearer t' } }),
    });
    await atFetch('https://api.example.com/api/agentteams/workers/');
    expect(calledUrls()).toEqual([
      'https://api.example.com/api/agentteams/workers/',
    ]);
    expect(headersOfCall(0).get('authorization')).toBe('Bearer t');
  });
});

describe('凭据头注入', () => {
  const authHeaders = {
    authorization: 'Bearer tok',
    'x-agentteams-homeserver': 'https://hs.example.com',
  };

  it('给 /api/agentteams/* 与 /api/auth/* 补头，其它参数保留', async () => {
    configureRequest({ session: makeSession({ headers: authHeaders }) });
    await atFetch('/api/agentteams/workers/', {
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    });
    await atFetch('/api/auth/session/');

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/agentteams/workers/');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
    const first = headersOfCall(0);
    expect(first.get('authorization')).toBe('Bearer tok');
    expect(first.get('x-agentteams-homeserver')).toBe('https://hs.example.com');
    expect(first.get('content-type')).toBe('application/json');
    expect(headersOfCall(1).get('authorization')).toBe('Bearer tok');
  });

  it('已有的同名头不覆盖', async () => {
    configureRequest({ session: makeSession({ headers: authHeaders }) });
    await atFetch('/api/agentteams/workers/', {
      headers: { Authorization: 'Bearer mine' },
    });
    const headers = headersOfCall(0);
    expect(headers.get('authorization')).toBe('Bearer mine');
    expect(headers.get('x-agentteams-homeserver')).toBe(
      'https://hs.example.com',
    );
  });

  it('空值的头不注入', async () => {
    configureRequest({
      session: makeSession({
        headers: { authorization: '', 'x-agentteams-homeserver': 'hs' },
      }),
    });
    await atFetch('/api/agentteams/workers/');
    const headers = headersOfCall(0);
    expect(headers.has('authorization')).toBe(false);
    expect(headers.get('x-agentteams-homeserver')).toBe('hs');
  });

  it('非数据面路径与跨源地址不注入', async () => {
    configureRequest({ session: makeSession({ headers: authHeaders }) });
    await atFetch('/api/config/');
    await atFetch('https://other.example.com/api/agentteams/workers/');
    expect(fetchMock.mock.calls[0]?.[1]).toBeUndefined();
    expect(fetchMock.mock.calls[1]?.[1]).toBeUndefined();
  });

  it('未配置基址时，写成绝对地址的同源请求不注入（原版只认相对路径）', async () => {
    configureRequest({ session: makeSession({ headers: authHeaders }) });
    await atFetch(`${window.location.origin}/api/agentteams/workers/`);
    expect(fetchMock.mock.calls[0]?.[1]).toBeUndefined();
  });

  it('getAuthHeaders 抛错时当作没有头', async () => {
    const session = makeSession();
    session.getAuthHeaders = () => {
      throw new Error('store not ready');
    };
    configureRequest({ session });
    const response = await atFetch('/api/agentteams/workers/');
    expect(response.status).toBe(200);
    expect(fetchMock.mock.calls[0]?.[1]).toBeUndefined();
  });
});

describe('401 探测与弹回', () => {
  const DATA = '/api/agentteams/workers/';
  const tokenHeaders = { authorization: 'Bearer tok' };

  it('会话端点确认已失效：清服务端会话、清凭据、回调一次，原响应交还', async () => {
    const session = makeSession({ headers: tokenHeaders });
    configureRequest({ session });
    route({
      '/api/auth/session': () => json({ authenticated: false }),
      [DATA]: () => json({ error: 'nope' }, 401),
    });

    const response = await atFetch(DATA);

    expect(response.status).toBe(401);
    expect(calledUrls()).toEqual([
      DATA,
      '/api/auth/session/',
      '/api/auth/logout/',
    ]);
    // 探测带着与失败请求相同的凭据头。
    expect(headersOfCall(1).get('authorization')).toBe('Bearer tok');
    expect(fetchMock.mock.calls[1]?.[1]?.cache).toBe('no-store');
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe('POST');
    expect(session.clearCredentials).toHaveBeenCalledTimes(1);
    expect(session.onUnauthorized).toHaveBeenCalledTimes(1);
    expect(session.onUnauthorized).toHaveBeenCalledWith({
      from: 'data401',
      reason: 'unauthorized',
      url: DATA,
    });
    expect(sessionStorage.getItem(AUTH_BOUNCE_KEY)).not.toBeNull();
  });

  it('会话端点说仍然有效：不清理、不回调（权限/上游 401）', async () => {
    const session = makeSession({ headers: tokenHeaders });
    configureRequest({ session });
    route({
      '/api/auth/session': () => json({ authenticated: true }),
      [DATA]: () => json({ error: 'unauthorized' }, 401),
    });

    const response = await atFetch(DATA);

    expect(response.status).toBe(401);
    expect(calledUrls()).toEqual([DATA, '/api/auth/session/']);
    expect(session.clearCredentials).not.toHaveBeenCalled();
    expect(session.onUnauthorized).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(AUTH_BOUNCE_KEY)).toBeNull();
  });

  it.each([
    ['5xx', () => json({}, 503)],
    [
      'unreachable',
      () => json({ authenticated: false, reason: 'unreachable' }),
    ],
    [
      'no-credential',
      () => json({ authenticated: false, reason: 'no-credential' }),
    ],
    ['缺 authenticated 字段', () => json({})],
  ])('会话端点答不上来（%s）：看 401 响应体', async (_name, probe) => {
    const session = makeSession({ headers: tokenHeaders });
    configureRequest({ session });

    route({
      '/api/auth/session': probe,
      [DATA]: () => json({ error: 'upstream denied' }, 401),
    });
    await atFetch(DATA);
    expect(session.onUnauthorized).not.toHaveBeenCalled();

    route({
      '/api/auth/session': probe,
      [DATA]: () => json({ error: 'Invalid session' }, 401),
    });
    await atFetch(DATA);
    expect(session.onUnauthorized).toHaveBeenCalledTimes(1);
    expect(session.clearCredentials).toHaveBeenCalledTimes(1);
  });

  it('会话端点请求本身失败也按答不上来处理', async () => {
    const session = makeSession({ headers: tokenHeaders });
    configureRequest({ session });
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/auth/session')) throw new TypeError('offline');
      if (url.includes(DATA)) return json({ error: 'forbidden' }, 401);
      return json({});
    });
    const response = await atFetch(DATA);
    expect(response.status).toBe(401);
    expect(session.onUnauthorized).not.toHaveBeenCalled();
  });

  it('响应体不被探测消耗', async () => {
    configureRequest({ session: makeSession({ headers: tokenHeaders }) });
    route({
      '/api/auth/session': () => json({ authenticated: true }),
      [DATA]: () => json({ error: 'session expired' }, 401),
    });
    const response = await atFetch(DATA);
    await expect(response.json()).resolves.toEqual({
      error: 'session expired',
    });
  });

  it('没带凭据也没有登录用户的请求不探测', async () => {
    const session = makeSession();
    configureRequest({ session });
    route({ [DATA]: () => json({ error: 'unauthorized' }, 401) });
    await atFetch(DATA);
    expect(calledUrls()).toEqual([DATA]);
    expect(session.onUnauthorized).not.toHaveBeenCalled();
  });

  it('没有 bearer 但已有登录用户（cookie 会话）也探测', async () => {
    const session = makeSession({ user: true });
    configureRequest({ session });
    route({
      '/api/auth/session': () => json({ authenticated: false }),
      [DATA]: () => json({}, 401),
    });
    await atFetch(DATA);
    expect(session.onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('/api/auth/* 的 401 永不触发（登录页内联显示错误）', async () => {
    const session = makeSession({ headers: tokenHeaders, user: true });
    configureRequest({ session });
    route({ '/api/auth/login': () => json({ error: 'unauthorized' }, 401) });
    const response = await atFetch('/api/auth/login/', { method: 'POST' });
    expect(response.status).toBe(401);
    expect(calledUrls()).toEqual(['/api/auth/login/']);
    expect(session.clearCredentials).not.toHaveBeenCalled();
    expect(session.onUnauthorized).not.toHaveBeenCalled();
  });

  it('非数据面路径的 401 不处理', async () => {
    const session = makeSession({ headers: tokenHeaders, user: true });
    configureRequest({ session });
    route({ '/api/config': () => json({}, 401) });
    await atFetch('/api/config/');
    expect(calledUrls()).toEqual(['/api/config/']);
    expect(session.onUnauthorized).not.toHaveBeenCalled();
  });

  it('未配置会话时 401 原样返回', async () => {
    route({ [DATA]: () => json({ error: 'unauthorized' }, 401) });
    const response = await atFetch(DATA, {
      headers: { authorization: 'Bearer x' },
    });
    expect(response.status).toBe(401);
    expect(calledUrls()).toEqual([DATA]);
  });

  it('configureRequest 的 onUnauthorized 优先于适配器的', async () => {
    const session = makeSession({ headers: tokenHeaders });
    const override = vi.fn<(info: UnauthorizedInfo) => void>();
    configureRequest({ onUnauthorized: override, session });
    route({
      '/api/auth/session': () => json({ authenticated: false }),
      [DATA]: () => json({}, 401),
    });
    await atFetch(DATA);
    expect(override).toHaveBeenCalledTimes(1);
    expect(session.onUnauthorized).not.toHaveBeenCalled();
  });

  it('探测与登出走接口基址和 basePath', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/dash');
    configureRequest({
      baseUrl: 'https://api.example.com',
      session: makeSession({ headers: tokenHeaders }),
    });
    route({
      '/api/auth/session': () => json({ authenticated: false }),
      [DATA]: () => json({}, 401),
    });
    await atFetch(DATA);
    expect(calledUrls()).toEqual([
      `https://api.example.com${DATA}`,
      '/dash/api/auth/session/',
      '/dash/api/auth/logout/',
    ]);
  });
});

describe('弹回防抖', () => {
  const DATA = '/api/agentteams/teams/';
  const tokenHeaders = { authorization: 'Bearer tok' };

  function deadSession(): void {
    route({
      '/api/auth/session': () => json({ authenticated: false }),
      [DATA]: () => json({}, 401),
    });
  }

  it('弹回后同一页面内的后续 401 不再探测', async () => {
    const session = makeSession({ headers: tokenHeaders });
    configureRequest({ session });
    deadSession();

    await atFetch(DATA);
    fetchMock.mockClear();
    const again = await atFetch(DATA);

    expect(again.status).toBe(401);
    expect(calledUrls()).toEqual([DATA]);
    expect(session.onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('并发的 401 只弹回一次', async () => {
    const session = makeSession({ headers: tokenHeaders });
    configureRequest({ session });
    deadSession();

    const responses = await Promise.all([
      atFetch(DATA),
      atFetch(DATA),
      atFetch(DATA),
    ]);

    expect(responses.map((r) => r.status)).toEqual([401, 401, 401]);
    expect(session.onUnauthorized).toHaveBeenCalledTimes(1);
    expect(session.clearCredentials).toHaveBeenCalledTimes(1);
    expect(
      calledUrls().filter((url) => url.includes('/api/auth/logout')),
    ).toHaveLength(1);
  });

  it('刷新后窗口期内的 401 原样交还，不探测也不再弹', async () => {
    const session = makeSession({ headers: tokenHeaders });
    configureRequest({ session });
    deadSession();
    // 上一次页面生命周期里刚弹回过（标记跨刷新存活在 sessionStorage）。
    sessionStorage.setItem(AUTH_BOUNCE_KEY, String(Date.now() - 1000));

    const response = await atFetch(DATA);

    expect(response.status).toBe(401);
    expect(calledUrls()).toEqual([DATA]);
    expect(session.onUnauthorized).not.toHaveBeenCalled();
  });

  it('窗口期过后恢复正常处理', async () => {
    const session = makeSession({ headers: tokenHeaders });
    configureRequest({ session });
    deadSession();
    sessionStorage.setItem(
      AUTH_BOUNCE_KEY,
      String(Date.now() - AUTH_BOUNCE_WINDOW_MS - 1),
    );

    await atFetch(DATA);

    expect(session.onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('标记不是数字时不拦', async () => {
    const session = makeSession({ headers: tokenHeaders });
    configureRequest({ session });
    deadSession();
    sessionStorage.setItem(AUTH_BOUNCE_KEY, 'garbage');
    await atFetch(DATA);
    expect(session.onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('resetUnauthorizedState 之后可再次弹回（宿主内重新登录）', async () => {
    const session = makeSession({ headers: tokenHeaders });
    configureRequest({ session });
    deadSession();

    await atFetch(DATA);
    resetUnauthorizedState();
    expect(sessionStorage.getItem(AUTH_BOUNCE_KEY)).toBeNull();
    await atFetch(DATA);

    expect(session.onUnauthorized).toHaveBeenCalledTimes(2);
  });

  it('重新配置会话会解除本页的弹回锁', async () => {
    const first = makeSession({ headers: tokenHeaders });
    configureRequest({ session: first });
    deadSession();
    await atFetch(DATA);

    sessionStorage.removeItem(AUTH_BOUNCE_KEY);
    const second = makeSession({ headers: tokenHeaders });
    configureRequest({ session: second });
    await atFetch(DATA);

    expect(second.onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('登出请求失败不影响弹回', async () => {
    const session = makeSession({ headers: tokenHeaders });
    configureRequest({ session });
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/auth/logout')) throw new TypeError('offline');
      if (url.includes('/api/auth/session')) {
        return json({ authenticated: false });
      }
      return json({}, 401);
    });
    await atFetch(DATA);
    expect(session.clearCredentials).toHaveBeenCalledTimes(1);
    expect(session.onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
