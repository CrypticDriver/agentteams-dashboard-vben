import {
  cleanup,
  mountBody,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LoginPage from './login-page.vue';

const { setMatrixAuth } = vi.hoisted(() => ({ setMatrixAuth: vi.fn() }));

vi.mock('@/lib/matrix-store', () => {
  const state = { setMatrixAuth };
  const useMatrixStore = Object.assign(
    (selector: (_s: typeof state) => unknown) => selector(state),
    { getState: () => state },
  );
  return { useMatrixStore };
});

const TOKEN_ENTRY = '仅用 Controller 管理员 token 登录';
const ADMIN_ENTRY = 'L1 账号管理员验证（旧 Controller 需要）';
const ADMIN_COLLAPSE = '收起 L1 账号管理员验证';
const ADMIN_HINT =
  '旧 Controller 上使用 Matrix 账号登录 L1 时，必须填写这里的 Console 管理员账号/密码；admin 账号本身不需要重复填写。';

/** 去掉模板换行带来的空白后再比文案（中文之间不该有空格）。 */
function compact(text: null | string | undefined): string {
  return (text ?? '').replaceAll(/\s+/g, '');
}

function mockLoginResponse(status: number, body: Record<string, unknown>) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json(body, { status }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function queryButton(name: RegExp | string): HTMLButtonElement | null {
  return (
    queryAll<HTMLButtonElement>('button').find((button) => {
      const text = (button.textContent ?? '').trim();
      return typeof name === 'string' ? text === name : name.test(text);
    }) ?? null
  );
}

function getButton(name: RegExp | string): HTMLButtonElement {
  const button = queryButton(name);
  if (!button) throw new Error(`找不到按钮：${String(name)}`);
  return button;
}

function queryPlaceholder(placeholder: string): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>(
    `input[placeholder="${placeholder}"]`,
  );
}

function getPlaceholder(placeholder: string): HTMLInputElement {
  const input = queryPlaceholder(placeholder);
  if (!input) throw new Error(`找不到输入框：${placeholder}`);
  return input;
}

function getByLabel(label: string): HTMLInputElement {
  const el = queryAll<HTMLLabelElement>('label').find(
    (item) => (item.textContent ?? '').trim() === label,
  );
  const input = el?.htmlFor ? document.querySelector(`#${el.htmlFor}`) : null;
  if (!(input instanceof HTMLInputElement)) {
    throw new TypeError(`找不到标签对应的输入框：${label}`);
  }
  return input;
}

function hasText(text: string): boolean {
  const wanted = compact(text);
  return queryAll('p, span').some((el) => compact(el.textContent) === wanted);
}

async function openTokenEntry() {
  userClick(getButton(TOKEN_ENTRY));
  await settle(0);
  return getPlaceholder('Controller 管理员 token');
}

function openAdminEntry() {
  return getPlaceholder('管理员账号');
}

async function waitForCalls(mock: { mock: { calls: unknown[] } }, count = 1) {
  await vi.waitFor(() => expect(mock.mock.calls).toHaveLength(count));
}

function requestOf(
  fetchMock: ReturnType<typeof mockLoginResponse>,
): [string, RequestInit] {
  const call = fetchMock.mock.calls[0];
  if (!call) throw new Error('没有发出请求');
  return [String(call[0]), call[1] ?? {}];
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('loginPage Controller token-only login', () => {
  it('starts with an empty username and focuses the password for a fresh local install', async () => {
    mountBody(LoginPage);
    await settle(0);
    expect(getByLabel('用户名').value).toBe('');
    expect(document.activeElement).toBe(getByLabel('密码'));
  });

  it('keeps the token entry collapsed until expanded', async () => {
    mountBody(LoginPage);

    expect(queryPlaceholder('Controller 管理员 token')).toBeNull();
    expect(queryButton('Token 登录')).toBeNull();

    const tokenInput = await openTokenEntry();
    expect(tokenInput.isConnected).toBe(true);
    expect(getButton('Token 登录').isConnected).toBe(true);
  });

  it('submits only the controllerToken and runs the success callback', async () => {
    const onLoginSuccess = vi.fn();
    const fetchMock = mockLoginResponse(200, {
      mode: 'controller-token',
      success: true,
      user: { level: 3, username: 'controller-admin' },
    });
    mountBody(LoginPage, { onLoginSuccess });

    const tokenInput = await openTokenEntry();
    // The main username/password form stays untouched.
    typeInto(tokenInput, 'admin-token-1');
    await settle(0);
    userClick(getButton('Token 登录'));

    await waitForCalls(fetchMock);
    const [url, init] = requestOf(fetchMock);
    expect(url).toBe('/api/auth/login/');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      controllerToken: 'admin-token-1',
    });

    await waitForCalls(onLoginSuccess);
    // No Matrix auto-login payload on this track.
    expect(setMatrixAuth).not.toHaveBeenCalled();
  });

  it('shows the backend error text when the token is rejected', async () => {
    const onLoginSuccess = vi.fn();
    mockLoginResponse(401, {
      error: 'Controller 管理员 token 无效',
      success: false,
    });
    mountBody(LoginPage, { onLoginSuccess });

    const tokenInput = await openTokenEntry();
    typeInto(tokenInput, 'bad-token');
    await settle(0);
    userClick(getButton('Token 登录'));

    await vi.waitFor(() =>
      expect(hasText('Controller 管理员 token 无效')).toBe(true),
    );
    expect(onLoginSuccess).not.toHaveBeenCalled();
  });

  it('keeps the password form path unchanged when a token is not used', async () => {
    const fetchMock = mockLoginResponse(200, {
      mode: 'higress',
      success: true,
      user: { level: 3, username: 'admin' },
    });
    mountBody(LoginPage, { onLoginSuccess: vi.fn() });

    typeInto(getByLabel('用户名'), 'admin');
    typeInto(getPlaceholder('••••••••'), 'password');
    await settle(0);
    userClick(getButton(/登录工作区/));

    await waitForCalls(fetchMock);
    const [, init] = requestOf(fetchMock);
    expect(JSON.parse(String(init.body))).toEqual({
      password: 'password',
      username: 'admin',
    });
  });

  it('shows the actionable data-plane 401 notice (and nothing else auto-runs)', async () => {
    const fetchMock = mockLoginResponse(200, { success: true });
    mountBody(LoginPage, { dataPlaneRejected: true });
    await settle(0);

    expect(
      hasText(
        '登录凭据被 Controller 拒绝，请重新登录。若仍无法访问，请联系管理员检查 Human 权限和后端配置。',
      ),
    ).toBe(true);
    // Never retries by itself: no request is issued on mount.
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('loginPage L1 admin verification', () => {
  it('keeps the admin verification section collapsed until expanded', async () => {
    mountBody(LoginPage);

    // The legacy-Controller path is an extra: hidden by default, discoverable
    // through the entry button, and still collapsible once opened.
    expect(queryPlaceholder('管理员账号')).toBeNull();
    expect(queryPlaceholder('管理员密码')).toBeNull();
    expect(hasText(ADMIN_HINT)).toBe(false);
    expect(getButton(ADMIN_ENTRY).isConnected).toBe(true);

    userClick(getButton(ADMIN_ENTRY));
    await settle(0);
    expect(getPlaceholder('管理员账号').isConnected).toBe(true);
    expect(getPlaceholder('管理员密码').isConnected).toBe(true);
    expect(hasText(ADMIN_HINT)).toBe(true);
    expect(getButton(ADMIN_COLLAPSE).isConnected).toBe(true);

    userClick(getButton(ADMIN_COLLAPSE));
    await settle(0);
    expect(queryPlaceholder('管理员账号')).toBeNull();
    expect(queryPlaceholder('管理员密码')).toBeNull();
    expect(getButton(ADMIN_ENTRY).isConnected).toBe(true);
  });

  it('sends adminUsername/adminPassword when both are filled', async () => {
    const fetchMock = mockLoginResponse(200, {
      mode: 'matrix',
      success: true,
      user: { level: 3, username: 'luo' },
    });
    mountBody(LoginPage, { onLoginSuccess: vi.fn() });

    typeInto(getByLabel('用户名'), 'luo');
    typeInto(getPlaceholder('••••••••'), 'luo-pass');
    userClick(getButton(ADMIN_ENTRY));
    await settle(0);
    typeInto(openAdminEntry(), 'admin');
    typeInto(getPlaceholder('管理员密码'), 'admin-pass');
    await settle(0);
    userClick(getButton(/登录工作区/));

    await waitForCalls(fetchMock);
    const [, init] = requestOf(fetchMock);
    expect(JSON.parse(String(init.body))).toEqual({
      adminPassword: 'admin-pass',
      adminUsername: 'admin',
      password: 'luo-pass',
      username: 'luo',
    });
  });

  it('keeps the body unchanged while the admin fields are empty', async () => {
    const fetchMock = mockLoginResponse(200, {
      mode: 'higress',
      success: true,
      user: { level: 2, username: 'alice' },
    });
    mountBody(LoginPage, { onLoginSuccess: vi.fn() });

    typeInto(getByLabel('用户名'), 'alice');
    typeInto(getPlaceholder('••••••••'), 'password');
    userClick(getButton(ADMIN_ENTRY));
    await settle(0);
    // Expanded but left empty: no admin keys are added to the request body.
    expect(getPlaceholder('管理员账号').value).toBe('');
    userClick(getButton(/登录工作区/));

    await waitForCalls(fetchMock);
    const [, init] = requestOf(fetchMock);
    expect(JSON.parse(String(init.body))).toEqual({
      password: 'password',
      username: 'alice',
    });
  });

  it('omits the admin fields when only one side is filled', async () => {
    const fetchMock = mockLoginResponse(200, {
      mode: 'higress',
      success: true,
      user: { level: 3, username: 'admin' },
    });
    mountBody(LoginPage, { onLoginSuccess: vi.fn() });

    typeInto(getByLabel('用户名'), 'admin');
    typeInto(getPlaceholder('••••••••'), 'password');
    userClick(getButton(ADMIN_ENTRY));
    await settle(0);
    typeInto(openAdminEntry(), 'admin');
    await settle(0);
    userClick(getButton(/登录工作区/));

    await waitForCalls(fetchMock);
    const [, init] = requestOf(fetchMock);
    expect(JSON.parse(String(init.body))).toEqual({
      password: 'password',
      username: 'admin',
    });
  });
});
