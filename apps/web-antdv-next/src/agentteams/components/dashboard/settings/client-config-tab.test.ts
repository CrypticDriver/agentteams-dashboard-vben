import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { atFetch } from '@/core/request';
import { __resetSessionForTests, getSessionAdapter } from '@/core/session';
import { apiUrl } from '@/lib/api-base';
import {
  CLIENT_CONFIG_KEY,
  loadClientConfig,
  saveClientConfig,
} from '@/lib/client-config-store';
import { useMatrixStore } from '@/lib/matrix-store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ClientConfigTab from './client-config-tab.vue';

function mustButton(pattern: RegExp): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find((button) =>
    pattern.test(button.textContent?.trim() ?? ''),
  );
  if (!found) throw new Error(`找不到按钮：${pattern}`);
  return found;
}

function loggedOut() {
  useMatrixStore.setState({
    homeserver: '',
    accessToken: '',
    userId: '',
    deviceId: '',
    isLoggedIn: false,
  });
}

function loggedIn(deviceId = 'DEV1') {
  useMatrixStore.setState({
    homeserver: 'http://hs.example:6867',
    accessToken: 'matrix-token',
    userId: '@alice:hs.example',
    deviceId,
    isLoggedIn: true,
  });
}

beforeEach(() => {
  __resetSessionForTests();
  loggedOut();
});

afterEach(() => {
  cleanup();
  __resetSessionForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('client config tab', () => {
  it('hydrates the form from at_cfg', () => {
    saveClientConfig({
      matrix_homeservers: ['http://m1:6867', 'http://m2:6867'],
      controller_urls: ['http://c1:8090'],
      controller_token: 'old-token',
      sglang: { enabled: true, urls: ['http://gpu:30000'] },
    });
    mountBody(ClientConfigTab);
    expect(must<HTMLTextAreaElement>('#cfg-matrix-urls').value).toBe(
      'http://m1:6867\nhttp://m2:6867',
    );
    expect(must<HTMLTextAreaElement>('#cfg-controller-urls').value).toBe(
      'http://c1:8090',
    );
    expect(must<HTMLInputElement>('#cfg-controller-token').value).toBe(
      'old-token',
    );
    expect(must<HTMLInputElement>('input[type="checkbox"]').checked).toBe(true);
    expect(queryAll<HTMLTextAreaElement>('textarea')).toHaveLength(3);
    expect(queryAll<HTMLTextAreaElement>('textarea')[2]?.value).toBe(
      'http://gpu:30000',
    );
    expect(document.body.textContent).toContain(
      '未登录。回到登录页使用无状态登录建立本浏览器凭据。',
    );
  });

  it('saving takes effect: data-plane requests carry the new controller token', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    const adapter = getSessionAdapter();
    expect(adapter.getAuthHeaders().authorization).toBeUndefined();

    mountBody(ClientConfigTab);
    typeInto(must<HTMLTextAreaElement>('#cfg-matrix-urls'), 'http://m1:6867\n');
    typeInto(
      must<HTMLTextAreaElement>('#cfg-controller-urls'),
      ' http://c1:8090 \n\nhttp://c2:8090',
    );
    typeInto(must<HTMLInputElement>('#cfg-controller-token'), '  new-token  ');
    await settle();
    userClick(mustButton(/保存地址配置/));
    await settle();

    expect(document.body.textContent).toContain('已保存（数据面请求立即生效）');
    expect(loadClientConfig()).toEqual({
      matrix_homeservers: ['http://m1:6867'],
      controller_urls: ['http://c1:8090', 'http://c2:8090'],
      controller_token: 'new-token',
      sglang: { enabled: false, urls: [] },
    });
    // 生效点一：会话适配器给出的数据面请求头已经是新 token。
    expect(getSessionAdapter().getAuthHeaders()).toEqual({
      authorization: 'Bearer new-token',
    });
    // 生效点二：下一次数据面请求真的带上它。
    await atFetch(apiUrl('/api/agentteams/workers'));
    const init = fetchMock.mock.calls.at(-1)?.[1] as RequestInit | undefined;
    expect(new Headers(init?.headers).get('authorization')).toBe(
      'Bearer new-token',
    );

    // 再改一次：不用刷新、不用重挂，头跟着变。
    typeInto(must<HTMLInputElement>('#cfg-controller-token'), 'rotated');
    await settle();
    userClick(mustButton(/保存地址配置/));
    await settle();
    expect(getSessionAdapter().getAuthHeaders().authorization).toBe(
      'Bearer rotated',
    );
  });

  it('clearing the token falls back to the Matrix credential', async () => {
    saveClientConfig({
      matrix_homeservers: [],
      controller_urls: [],
      controller_token: 'old-token',
      sglang: { enabled: false, urls: [] },
    });
    loggedIn();
    expect(getSessionAdapter().getAuthHeaders().authorization).toBe(
      'Bearer old-token',
    );
    mountBody(ClientConfigTab);
    typeInto(must<HTMLInputElement>('#cfg-controller-token'), '');
    await settle();
    userClick(mustButton(/保存地址配置/));
    await settle();
    expect(loadClientConfig()?.controller_token).toBe('');
    expect(getSessionAdapter().getAuthHeaders()).toEqual({
      authorization: 'Bearer matrix-token',
      'x-agentteams-homeserver': 'http://hs.example:6867',
    });
  });

  it('rejects invalid addresses without persisting', async () => {
    mountBody(ClientConfigTab);
    typeInto(
      must<HTMLTextAreaElement>('#cfg-matrix-urls'),
      'http://m1:6867/path',
    );
    await settle();
    userClick(mustButton(/保存地址配置/));
    await settle();
    expect(document.body.textContent).toContain(
      'Matrix 地址 http://m1:6867/path：Matrix 地址应为服务器根地址（不带路径）',
    );
    expect(document.body.textContent).not.toContain('已保存');
    expect(localStorage.getItem(CLIENT_CONFIG_KEY)).toBeNull();

    typeInto(must<HTMLTextAreaElement>('#cfg-matrix-urls'), 'http://m1:6867');
    typeInto(must<HTMLTextAreaElement>('#cfg-controller-urls'), 'ftp://c1');
    await settle();
    userClick(mustButton(/保存地址配置/));
    await settle();
    expect(document.body.textContent).toContain(
      '地址 ftp://c1：仅支持 http/https',
    );
    expect(localStorage.getItem(CLIENT_CONFIG_KEY)).toBeNull();
  });

  it('sglang urls are only saved (and validated) while the checkbox is on', async () => {
    mountBody(ClientConfigTab);
    expect(queryAll('textarea')).toHaveLength(2);
    const checkbox = must<HTMLInputElement>('input[type="checkbox"]');
    checkbox.click();
    await settle();
    const sglang = queryAll<HTMLTextAreaElement>('textarea')[2];
    if (!sglang) throw new Error('SGLang 输入框没有出现');
    typeInto(sglang, 'not a url');
    await settle();
    userClick(mustButton(/保存地址配置/));
    await settle();
    expect(document.body.textContent).toContain(
      '地址 not a url：不是合法的 URL',
    );

    typeInto(sglang, 'http://gpu:30000');
    await settle();
    userClick(mustButton(/保存地址配置/));
    await settle();
    expect(loadClientConfig()?.sglang).toEqual({
      enabled: true,
      urls: ['http://gpu:30000'],
    });

    checkbox.click();
    await settle();
    expect(queryAll('textarea')).toHaveLength(2);
    userClick(mustButton(/保存地址配置/));
    await settle();
    expect(loadClientConfig()?.sglang).toEqual({ enabled: false, urls: [] });
  });

  it('shows the Matrix account and revokes the device after confirmation', async () => {
    loggedIn();
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const replace = vi.fn();
    vi.stubGlobal('location', {
      ...window.location,
      href: 'http://localhost/agentteams?reason=unauthorized&from=data401&x=1',
      replace,
    });

    mountBody(ClientConfigTab);
    expect(document.body.textContent).toContain('@alice:hs.example');
    expect(document.body.textContent).toContain(
      '服务器：http://hs.example:6867 · 设备：DEV1',
    );
    expect(document.body.textContent).toContain('已登录');

    // 取消确认：不发请求。
    userClick(mustButton(/撤销此设备/));
    await settle();
    expect(confirm).toHaveBeenCalledWith(
      '确定撤销此设备？撤销后本浏览器的登录立即失效，需要重新登录。',
    );
    expect(fetchMock).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    userClick(mustButton(/撤销此设备/));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('/api/matrix/delete-devices/');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('authorization')).toBe(
      'Bearer matrix-token',
    );
    expect(JSON.parse(String(init.body))).toEqual({
      homeserver: 'http://hs.example:6867',
      deviceId: 'DEV1',
    });
    expect(useMatrixStore.getState().isLoggedIn).toBe(false);
    expect(useMatrixStore.getState().accessToken).toBe('');
    expect(replace).toHaveBeenCalledWith('http://localhost/agentteams?x=1');
  });

  it('surfaces a revoke failure and keeps the session', async () => {
    loggedIn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ error: 'homeserver 拒绝' }, { status: 403 }),
      ),
    );
    vi.stubGlobal(
      'confirm',
      vi.fn(() => true),
    );
    mountBody(ClientConfigTab);
    userClick(mustButton(/撤销此设备/));
    await settle();
    expect(document.body.textContent).toContain('homeserver 拒绝');
    expect(useMatrixStore.getState().isLoggedIn).toBe(true);
    expect(mustButton(/撤销此设备/).disabled).toBe(false);
  });

  it('disables revoke for sessions without a device id', () => {
    loggedIn('');
    mountBody(ClientConfigTab);
    expect(mustButton(/撤销此设备/).disabled).toBe(true);
    expect(query('.text-destructive.text-xs')).toBeNull();
  });
});
