import {
  cleanup,
  mountBody,
  queryAll,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import BackendSetupPage from './backend-setup-page.vue';

// 设置页的两个实测缺陷（2026-11-07）：
// 1) 保存成功后离开本页，重开 ?setup=1 地址全空 —— setup token 只在内存
//    state 里，而 PR-91 之后匿名 GET 不返回已存拓扑 → 必须把 token 留在
//    sessionStorage 并在挂载时读回来做带 Authorization 的重取。
// 2) 草稿 Basic 凭据不进探测通道 → 门后地址测试永远 401（后端测试另有
//    route.test.ts 覆盖；这里只锁前端是否把凭据一起送出去）。
const TOKEN_KEY = 'agentteams.setupToken';

const GATE_SHAPE = {
  configured: true,
  setupTokenRequired: true,
  embedded: { defaults: {}, healthy: null },
};

const AUTHORIZED_SHAPE = {
  configured: true,
  setupTokenRequired: true,
  backends: {
    controller: { configured: true, candidates: ['http://10.0.0.5:8090'] },
  },
  entries: {
    controller: { internal: 'http://10.0.0.5:8090' },
  },
  effective: { controller: 'http://10.0.0.5:8090' },
  embedded: { defaults: {}, healthy: null },
};

function jsonResponse(payload: unknown, status = 200): Response {
  return Response.json(payload, { status });
}

function authorizationOf(init: RequestInit | undefined): null | string {
  return new Headers(init?.headers).get('authorization');
}

const TOKEN_PLACEHOLDER = '见服务器日志或 DASHBOARD_SETUP_TOKEN';
const ADDR_PLACEHOLDER = 'host:port（自动识别 https / http）';

type FetchMock = ReturnType<
  typeof vi.fn<
    (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  >
>;

function stubFetch(
  impl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): FetchMock {
  const fetchMock = vi.fn(impl);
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

function allButtons(name: string): HTMLButtonElement[] {
  return queryAll<HTMLButtonElement>('button').filter(
    (button) => (button.textContent ?? '').trim() === name,
  );
}

/** 等价于 `screen.findByRole('button', { name })`。 */
async function findButton(name: RegExp | string): Promise<HTMLButtonElement> {
  return vi.waitFor(() => {
    const button = queryButton(name);
    if (!button) throw new Error(`找不到按钮：${String(name)}`);
    return button;
  });
}

function allByPlaceholder(placeholder: string): HTMLInputElement[] {
  return queryAll<HTMLInputElement>('input').filter(
    (input) => input.placeholder === placeholder,
  );
}

/** 等价于 `screen.findAllByPlaceholderText(placeholder)`。 */
async function findAllByPlaceholder(
  placeholder: string,
): Promise<HTMLInputElement[]> {
  return vi.waitFor(() => {
    const inputs = allByPlaceholder(placeholder);
    if (inputs.length === 0) throw new Error(`找不到输入框：${placeholder}`);
    return inputs;
  });
}

/** 等价于 `screen.findByDisplayValue(value, undefined, { timeout })`。 */
async function findByDisplayValue(
  value: string,
  timeout = 1000,
): Promise<HTMLInputElement> {
  return vi.waitFor(
    () => {
      const input = queryAll<HTMLInputElement>('input').find(
        (el) => el.value === value,
      );
      if (!input) throw new Error(`找不到值为 ${value} 的输入框`);
      return input;
    },
    { timeout },
  );
}

/** 等价于 `screen.findByText(pattern)`。 */
async function findByText(pattern: RegExp): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const el = queryAll('p, span, div').find(
      (node) =>
        node.children.length === 0 && pattern.test(node.textContent ?? ''),
    );
    if (!el) throw new Error(`找不到文案：${String(pattern)}`);
    return el;
  });
}

function allByLabel(label: string): HTMLSelectElement[] {
  return queryAll<HTMLSelectElement>(`select[aria-label="${label}"]`);
}

function changeSelect(el: HTMLSelectElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function first<T>(items: T[]): T {
  const item = items[0];
  if (item === undefined) throw new Error('列表为空');
  return item;
}

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('backendSetupPage: setup token 在会话内记住（重开回填）', () => {
  it('sessionStorage 有 token 时挂载会用 Authorization 重新 GET 并回填已存地址', async () => {
    window.sessionStorage.setItem(TOKEN_KEY, 'tok-abc');
    const fetchMock = stubFetch(async (_input, init) => {
      return authorizationOf(init) === 'Bearer tok-abc'
        ? jsonResponse(AUTHORIZED_SHAPE)
        : jsonResponse(GATE_SHAPE);
    });

    mountBody(BackendSetupPage, { onDone: () => {}, reconfigure: true });

    await findButton(/保存并进入登录/);
    // 匿名首取只回门形状 → 地址为空；token 驱动的重取把已存地址填回来。
    const filled = await findByDisplayValue('http://10.0.0.5:8090', 3000);
    expect(filled.isConnected).toBe(true);
    const authorized = fetchMock.mock.calls.filter(
      ([, init]) => authorizationOf(init) === 'Bearer tok-abc',
    );
    expect(authorized.length).toBeGreaterThan(0);
  });

  it('保存成功后把 setup token 写入 sessionStorage（下次重开才有得读）', async () => {
    const onDone = vi.fn();
    stubFetch(async (_input, init) => {
      if (init?.method === 'POST') return jsonResponse({ ok: true });
      return jsonResponse(GATE_SHAPE);
    });

    mountBody(BackendSetupPage, { onDone });

    const tokenInput = first(await findAllByPlaceholder(TOKEN_PLACEHOLDER));
    typeInto(tokenInput, 'tok-save');
    userClick(await findButton(/保存并进入登录/));

    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(window.sessionStorage.getItem(TOKEN_KEY)).toBe('tok-save');
  });

  it('保存返回 invalid-token 时删除 sessionStorage 里的 token', async () => {
    window.sessionStorage.setItem(TOKEN_KEY, 'tok-stale');
    stubFetch(async (_input, init) => {
      if (init?.method === 'POST') {
        return jsonResponse({ ok: false, error: 'invalid-token' }, 403);
      }
      return jsonResponse(AUTHORIZED_SHAPE);
    });

    mountBody(BackendSetupPage, { onDone: () => {}, reconfigure: true });

    // 带 token 的 GET 成功 → 已存地址回填、token 仍留着
    await findByDisplayValue('http://10.0.0.5:8090', 3000);
    expect(window.sessionStorage.getItem(TOKEN_KEY)).toBe('tok-stale');

    userClick(await findButton(/保存并进入登录/));
    await findByText(/首次启动 token 不正确/);
    await vi.waitFor(() =>
      expect(window.sessionStorage.getItem(TOKEN_KEY)).toBeNull(),
    );
  });
});

describe('backendSetupPage: 地址按槽位回填（外网不猜进内网）', () => {
  // 2026-11-07 实测缺陷：只填外网地址并保存后，重开配置页外网地址被回填到
  // 内网槽 —— `candidates` 是去掉空槽后的紧凑列表（只存外网时
  // candidates[0] = 外网），按 internal/external 下标回填即错位。

  /** controller 是第一个后端，所以地址输入框 [0]=内网、[1]=外网。 */
  async function controllerInputs() {
    await findButton(/保存并进入登录/);
    const inputs = await findAllByPlaceholder(ADDR_PLACEHOLDER);
    expect(inputs.length).toBeGreaterThanOrEqual(2);
    return {
      internal: inputs[0] as HTMLInputElement,
      external: inputs[1] as HTMLInputElement,
    };
  }

  it('entries 只有 external → 外网有值、内网保持空（不回退 candidates）', async () => {
    stubFetch(async () =>
      jsonResponse({
        configured: true,
        setupTokenRequired: true,
        // 只存外网时服务端的紧凑候选列表首项就是外网地址
        backends: {
          controller: {
            configured: true,
            candidates: ['https://wan.example.com'],
          },
        },
        entries: { controller: { external: 'https://wan.example.com' } },
        embedded: { defaults: {}, healthy: null },
      }),
    );

    mountBody(BackendSetupPage, { onDone: () => {} });

    const { internal, external } = await controllerInputs();
    expect(external.value).toBe('https://wan.example.com');
    expect(internal.value).toBe('');
  });

  it('entries 只有 internal → 内网有值、外网保持空', async () => {
    stubFetch(async () =>
      jsonResponse({
        configured: true,
        setupTokenRequired: true,
        backends: {
          controller: {
            configured: true,
            candidates: ['http://10.0.0.5:8090'],
          },
        },
        entries: { controller: { internal: 'http://10.0.0.5:8090' } },
        embedded: { defaults: {}, healthy: null },
      }),
    );

    mountBody(BackendSetupPage, { onDone: () => {} });

    const { internal, external } = await controllerInputs();
    expect(internal.value).toBe('http://10.0.0.5:8090');
    expect(external.value).toBe('');
  });

  it('老响应（无 entries）仍按 config 槽位回填，不拿 candidates 猜空槽', async () => {
    stubFetch(async () =>
      jsonResponse({
        configured: true,
        setupTokenRequired: true,
        backends: {
          controller: {
            configured: true,
            candidates: ['https://wan.example.com'],
          },
        },
        config: { controller: { external: 'https://wan.example.com' } },
        embedded: { defaults: {}, healthy: null },
      }),
    );

    mountBody(BackendSetupPage, { onDone: () => {} });

    const { internal, external } = await controllerInputs();
    expect(external.value).toBe('https://wan.example.com');
    expect(internal.value).toBe('');
  });
});

describe('backendSetupPage: 草稿凭据参与「测试」', () => {
  it('点「测试」时把表单里刚填的 Basic 凭据一起送出（否则门后地址永远 401）', async () => {
    const fetchMock = stubFetch(async (_input, init) => {
      if (init?.method === 'POST') {
        return jsonResponse({
          ok: true,
          results: {
            controller: [
              {
                url: 'http://10.0.0.5:8090',
                ok: true,
                httpOk: true,
                ms: 12,
                detail: 'HTTP 200，正常',
              },
            ],
          },
        });
      }
      return jsonResponse(GATE_SHAPE);
    });

    mountBody(BackendSetupPage, { onDone: () => {} });

    const addrInput = first(await findAllByPlaceholder(ADDR_PLACEHOLDER));
    typeInto(addrInput, 'http://10.0.0.5:8090');
    changeSelect(first(allByLabel('内网地址认证方式')), 'basic');
    typeInto(first(await findAllByPlaceholder('用户名')), 'ops');
    typeInto(first(await findAllByPlaceholder('密码')), 's3cret');

    // 等「测试」按钮随地址输入解除禁用后再点（原版 fireEvent 之间自带 act 刷新）。
    await vi.waitFor(() =>
      expect(first(allButtons('测试')).disabled).toBe(false),
    );
    userClick(first(allButtons('测试')));

    await vi.waitFor(() => {
      const post = fetchMock.mock.calls.find(
        ([, init]) => init?.method === 'POST',
      );
      expect(post).toBeTruthy();
      const body = JSON.parse(String(post?.[1]?.body)) as {
        backends: Record<string, { internal?: unknown }>;
      };
      expect(body.backends.controller?.internal).toEqual({
        url: 'http://10.0.0.5:8090',
        auth: { type: 'basic', username: 'ops', password: 's3cret' },
      });
    });
  });
});
