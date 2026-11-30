import {
  cleanup,
  mountBody,
  must,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerToolsPanel from './worker-tools-panel.vue';

const TOOLS = [
  {
    name: 'execute_shell_command',
    enabled: true,
    description: 'Execute a shell command in the worker workspace',
    asyncExecution: false,
    icon: '🔧',
    requiresConfig: false,
  },
  {
    name: 'web_search',
    enabled: false,
    description: 'Search the web',
    asyncExecution: false,
    icon: '🌐',
    requiresConfig: true,
  },
];

const HEADER = '内置工具（声明式保存，切换即生效）';

// ── testing-library 查询的等价物（同样的归一化：trim + 折叠空白）──

function norm(text: null | string | undefined): string {
  return (text ?? '').replaceAll(/\s+/g, ' ').trim();
}

function ownText(el: Element): string {
  return norm(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(''),
  );
}

type Matcher = RegExp | string;

function allByText(matcher: Matcher): HTMLElement[] {
  return queryAll('body *').filter((el) => {
    const text = ownText(el);
    return typeof matcher === 'string' ? text === matcher : matcher.test(text);
  });
}

/** `screen.getByText`：恰好一个元素的自身文本匹配，否则抛错。 */
function getByText(matcher: Matcher): HTMLElement {
  const found = allByText(matcher);
  if (found.length !== 1) {
    throw new Error(
      `文本 ${String(matcher)} 期望命中 1 个，实际 ${found.length}`,
    );
  }
  return found[0] as HTMLElement;
}

/** `screen.findByText`。 */
function findByText(matcher: Matcher): Promise<HTMLElement> {
  return vi.waitFor(() => getByText(matcher));
}

/** `screen.getByRole('switch', { name })`。 */
function getSwitch(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('[role="switch"]').filter(
    (el) => el.getAttribute('aria-label') === name,
  );
  if (found.length !== 1) {
    throw new Error(`开关 ${name} 期望命中 1 个，实际 ${found.length}`);
  }
  return found[0] as HTMLButtonElement;
}

function getButton(name: RegExp): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').filter((el) =>
    name.test(norm(el.getAttribute('aria-label') ?? el.textContent)),
  );
  if (found.length !== 1) {
    throw new Error(`按钮 ${String(name)} 期望命中 1 个，实际 ${found.length}`);
  }
  return found[0] as HTMLButtonElement;
}

const isChecked = (el: Element) => el.getAttribute('aria-checked') === 'true';

// ── 原版测试的 fetch 桩（按调用序号取应答）──

interface FetchResult {
  body: unknown;
  status: number;
}
interface Call {
  body?: string;
  method: string;
  url: string;
}
let results: FetchResult[] = [];
let calls: Call[] = [];
let inits: Array<RequestInit | undefined> = [];

function mockFetch(results_: FetchResult[]) {
  results = results_;
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const idx = calls.length;
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : undefined;
    calls.push({ url, method, body });
    inits.push(init);
    const r = results[idx] ?? results[0];
    const status = r ? r.status : 200;
    const payload = r ? r.body : { tools: TOOLS, total: TOOLS.length };
    return {
      ok: status < 400,
      status,
      json: async () => payload,
    } as Response;
  });
  vi.stubGlobal('fetch', fn);
}

// ── 补充用例的 fetch 桩：有状态的假后端（PATCH 真的落到下一次 GET）──

type ToolRow = (typeof TOOLS)[number];

function mockBackend(options: { patchStatus?: number } = {}) {
  const store: ToolRow[] = TOOLS.map((tool) => ({ ...tool }));
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : undefined;
    calls.push({ url, method, body });
    inits.push(init);
    if (method === 'PATCH') {
      const status = options.patchStatus ?? 200;
      if (status >= 400) {
        return {
          ok: false,
          status,
          json: async () => ({ error: 'denied' }),
        } as Response;
      }
      const name = decodeURIComponent(url.split('/').pop() ?? '');
      const row = store.find((tool) => tool.name === name);
      if (row && body) Object.assign(row, JSON.parse(body));
      return { ok: true, status: 200, json: async () => row } as Response;
    }
    const tools = store.map((tool) => ({ ...tool }));
    return {
      ok: true,
      status: 200,
      json: async () => ({ tools, total: tools.length }),
    } as Response;
  });
  vi.stubGlobal('fetch', fn);
  return { store };
}

describe('B6 WorkerToolsPanel（#1255 消费）', () => {
  beforeEach(() => {
    calls = [];
    inits = [];
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('① GET 200 → 工具列表载入（名称/描述/需配置徽章）', async () => {
    mockFetch([{ status: 200, body: { tools: TOOLS, total: 2 } }]);
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    const header = await findByText(HEADER);
    expect(header.isConnected).toBe(true);
    expect(getByText('execute_shell_command').isConnected).toBe(true);
    expect(getByText('web_search').isConnected).toBe(true);
    expect(getByText('需配置').isConnected).toBe(true);
    expect(calls[0]?.url).toBe('/api/agentteams/workers/w1/tools');
  });

  it('② GET 404（旧 Controller / L2 跨团队隐藏）→ 占位横幅不报错', async () => {
    mockFetch([{ status: 404, body: { error: 'not found' } }]);
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    const banner = await findByText(/当前无法加载工具设置/);
    expect(banner.isConnected).toBe(true);
    expect(allByText(HEADER)).toHaveLength(0);
  });

  it('③ GET 400（非 qwenpaw 运行时）→ 错误横幅 + 重试按钮', async () => {
    mockFetch([{ status: 400, body: { error: 'unsupported runtime' } }]);
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    const banner = await findByText(/加载失败：unsupported runtime/);
    expect(banner.isConnected).toBe(true);
    expect(getButton(/重试/).isConnected).toBe(true);
  });

  it('④ GET 502（worker-local API 不可用）→ 错误横幅带详情', async () => {
    mockFetch([{ status: 502, body: { error: 'tools API unavailable' } }]);
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    const banner = await findByText(/tools API unavailable/);
    expect(banner.isConnected).toBe(true);
  });

  it('⑤ 切换启用 → 声明式单字段 PATCH {enabled:false}（路径含编码工具名）', async () => {
    mockFetch([
      { status: 200, body: { tools: TOOLS, total: 2 } },
      {
        status: 200,
        body: {
          name: 'execute_shell_command',
          enabled: false,
          description: 'Execute a shell command in the worker workspace',
          asyncExecution: false,
          icon: '🔧',
          requiresConfig: false,
        },
      },
    ]);
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    await findByText(HEADER);
    userClick(getSwitch('启用 execute_shell_command'));
    await vi.waitFor(() =>
      expect(getByText('execute_shell_command 已停用').isConnected).toBe(true),
    );
    expect(calls[1]).toEqual({
      url: '/api/agentteams/workers/w1/tools/execute_shell_command',
      method: 'PATCH',
      body: '{"enabled":false}',
    });
  });

  it('⑥ 切换异步 → PATCH {asyncExecution:true}', async () => {
    mockFetch([
      { status: 200, body: { tools: TOOLS, total: 2 } },
      {
        status: 200,
        body: {
          name: 'web_search',
          enabled: false,
          asyncExecution: true,
          description: 'Search the web',
          icon: '🌐',
          requiresConfig: true,
        },
      },
    ]);
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    await findByText(HEADER);
    userClick(getSwitch('web_search 异步执行'));
    await vi.waitFor(() =>
      expect(getByText('web_search 已设为异步执行').isConnected).toBe(true),
    );
    expect(calls[1]).toEqual({
      url: '/api/agentteams/workers/w1/tools/web_search',
      method: 'PATCH',
      body: '{"asyncExecution":true}',
    });
  });

  it('⑦ PATCH 403（Leader 只读）→ 整面板转只读 + 提示 + 本地回滚', async () => {
    mockFetch([
      { status: 200, body: { tools: TOOLS, total: 2 } },
      { status: 403, body: { error: 'read only' } },
    ]);
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    await findByText(HEADER);
    userClick(getSwitch('启用 execute_shell_command'));
    await vi.waitFor(() =>
      expect(getByText('当前角色仅可查看，不能修改工具设置').isConnected).toBe(
        true,
      ),
    );
    // 只读横幅出现后所有开关禁用
    const sw = getSwitch('启用 execute_shell_command');
    expect(sw.disabled).toBe(true);
  });

  it('⑧ PATCH 502 → 错误提示 + 本地回滚（开关回到原状态）', async () => {
    mockFetch([
      { status: 200, body: { tools: TOOLS, total: 2 } },
      { status: 502, body: { error: 'tools API unavailable' } },
    ]);
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    await findByText(HEADER);
    const sw = getSwitch('启用 execute_shell_command');
    expect(isChecked(sw)).toBe(true);
    userClick(sw);
    await vi.waitFor(() =>
      expect(getByText(/修改失败：tools API unavailable/).isConnected).toBe(
        true,
      ),
    );
    await vi.waitFor(() => expect(isChecked(sw)).toBe(true));
    expect(sw.isConnected).toBe(true);
  });

  it('⑨ 工具图标走 SVG（不渲染后端 emoji，未知工具按组回退）', async () => {
    const unknownTool = {
      name: 'mystery_tool',
      enabled: true,
      description: 'Unknown tool',
      asyncExecution: false,
      icon: '🧪',
      requiresConfig: false,
    };
    mockFetch([
      { status: 200, body: { tools: [...TOOLS, unknownTool], total: 3 } },
    ]);
    mountBody(WorkerToolsPanel, { workerName: 'w1', runtime: 'qwenpaw' });
    await findByText(HEADER);

    // 后端 emoji 不再出现在 DOM。
    expect(allByText('🔧')).toHaveLength(0);
    expect(allByText('🌐')).toHaveLength(0);
    expect(allByText('🧪')).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/🔧|🌐|🧪/u);

    // 已收录工具 → 专属 SVG；未收录工具 → 分组兜底 SVG（同样不是 emoji）。
    expect(
      must('[data-testid="tool-icon-execute_shell_command"]').querySelector(
        'svg',
      ),
    ).not.toBeNull();
    expect(
      must('[data-testid="tool-icon-web_search"]').querySelector('svg'),
    ).not.toBeNull();
    expect(
      must('[data-testid="tool-icon-mystery_tool"]').querySelector('svg'),
    ).not.toBeNull();
  });
});

describe('WorkerToolsPanel：保存后实际生效', () => {
  beforeEach(() => {
    calls = [];
    inits = [];
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('切换启用 → PATCH 落库 → 刷新重读 → 开关显示新值', async () => {
    const { store } = mockBackend();
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    await findByText(HEADER);
    expect(isChecked(getSwitch('启用 execute_shell_command'))).toBe(true);

    userClick(getSwitch('启用 execute_shell_command'));
    await findByText('execute_shell_command 已停用');
    expect(calls[1]).toEqual({
      url: '/api/agentteams/workers/w1/tools/execute_shell_command',
      method: 'PATCH',
      body: '{"enabled":false}',
    });
    expect(inits[1]?.headers).toEqual({ 'content-type': 'application/json' });
    expect(store[0]?.enabled).toBe(false);

    userClick(getButton(/刷新/));
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2]).toEqual({
      url: '/api/agentteams/workers/w1/tools',
      method: 'GET',
      body: undefined,
    });
    expect(inits[2]).toEqual({ cache: 'no-store' });
    await vi.waitFor(() =>
      expect(isChecked(getSwitch('启用 execute_shell_command'))).toBe(false),
    );
    expect(isChecked(getSwitch('启用 web_search'))).toBe(false);
  });

  it('切换异步 → PATCH 落库 → 刷新重读 → 异步开关显示新值；再切回走同步文案', async () => {
    const { store } = mockBackend();
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    await findByText(HEADER);
    userClick(getSwitch('web_search 异步执行'));
    await findByText('web_search 已设为异步执行');
    expect(store[1]?.asyncExecution).toBe(true);

    userClick(getButton(/刷新/));
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    await vi.waitFor(() =>
      expect(isChecked(getSwitch('web_search 异步执行'))).toBe(true),
    );

    userClick(getSwitch('web_search 异步执行'));
    await findByText('web_search 已设为同步执行');
    expect(calls[3]).toEqual({
      url: '/api/agentteams/workers/w1/tools/web_search',
      method: 'PATCH',
      body: '{"asyncExecution":false}',
    });
    expect(isChecked(getSwitch('web_search 异步执行'))).toBe(false);
  });

  it('启用已停用的工具 → 文案「已启用」，PATCH {enabled:true}', async () => {
    mockBackend();
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    await findByText(HEADER);
    userClick(getSwitch('启用 web_search'));
    await findByText('web_search 已启用');
    expect(calls[1]?.body).toBe('{"enabled":true}');
    expect(isChecked(getSwitch('启用 web_search'))).toBe(true);
  });

  it('工具名与 Worker 名按 encodeURIComponent 进路径', async () => {
    const odd = { ...TOOLS[0], name: 'a b/c' };
    mockFetch([
      { status: 200, body: { tools: [odd], total: 1 } },
      { status: 200, body: { ...odd, enabled: false } },
    ]);
    mountBody(WorkerToolsPanel, { workerName: 'w 1/x' });
    await findByText(HEADER);
    expect(calls[0]?.url).toBe('/api/agentteams/workers/w%201%2Fx/tools');
    userClick(getSwitch('启用 a b/c'));
    await findByText('a b/c 已停用');
    expect(calls[1]?.url).toBe(
      '/api/agentteams/workers/w%201%2Fx/tools/a%20b%2Fc',
    );
  });

  it('PATCH 200 但响应不是 JSON → 仍视为成功，保留乐观值', async () => {
    const fn = vi.fn(async (url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url, method });
      if (method === 'PATCH') {
        return {
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError('Unexpected end of JSON input');
          },
        } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ tools: TOOLS, total: 2 }),
      } as Response;
    });
    vi.stubGlobal('fetch', fn);
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    await findByText(HEADER);
    userClick(getSwitch('启用 execute_shell_command'));
    await findByText('execute_shell_command 已停用');
    expect(isChecked(getSwitch('启用 execute_shell_command'))).toBe(false);
  });

  it('PATCH 网络错误 → 显示错误 message + 本地回滚', async () => {
    const fn = vi.fn(async (url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url, method });
      if (method === 'PATCH') throw new Error('socket hang up');
      return {
        ok: true,
        status: 200,
        json: async () => ({ tools: TOOLS, total: 2 }),
      } as Response;
    });
    vi.stubGlobal('fetch', fn);
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    await findByText(HEADER);
    userClick(getSwitch('启用 execute_shell_command'));
    await findByText('socket hang up');
    expect(isChecked(getSwitch('启用 execute_shell_command'))).toBe(true);
    expect(getSwitch('启用 execute_shell_command').disabled).toBe(false);
  });

  it('失败详情优先级：message > error > HTTP <status>', async () => {
    mockFetch([
      { status: 200, body: { tools: TOOLS, total: 2 } },
      { status: 500, body: { message: 'boom', error: 'ignored' } },
      { status: 500, body: {} },
    ]);
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    await findByText(HEADER);
    userClick(getSwitch('启用 execute_shell_command'));
    await findByText('修改失败：boom');
    userClick(getSwitch('启用 execute_shell_command'));
    await findByText('修改失败：HTTP 500');
    expect(isChecked(getSwitch('启用 execute_shell_command'))).toBe(true);
  });
});

describe('WorkerToolsPanel：只读门控与加载边界', () => {
  beforeEach(() => {
    calls = [];
    inits = [];
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('PATCH 403 后：只读横幅 + 全部开关禁用 + 再点不发请求 + 值回滚', async () => {
    mockBackend({ patchStatus: 403 });
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    await findByText(HEADER);
    expect(allByText('当前角色仅可查看工具设置，不能修改。')).toHaveLength(0);
    for (const sw of queryAll<HTMLButtonElement>('[role="switch"]')) {
      expect(sw.disabled).toBe(false);
    }

    userClick(getSwitch('启用 execute_shell_command'));
    await findByText('当前角色仅可查看，不能修改工具设置');
    expect(getByText('当前角色仅可查看工具设置，不能修改。').isConnected).toBe(
      true,
    );
    const switches = queryAll<HTMLButtonElement>('[role="switch"]');
    expect(switches).toHaveLength(4);
    for (const sw of switches) expect(sw.disabled).toBe(true);
    expect(isChecked(getSwitch('启用 execute_shell_command'))).toBe(true);

    const before = calls.length;
    userClick(getSwitch('启用 web_search'));
    userClick(getSwitch('web_search 异步执行'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls).toHaveLength(before);
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(1);
  });

  it('PATCH 进行中：全部开关禁用，行内出现转圈；完成后恢复', async () => {
    let release: (value: Response) => void = () => {};
    const fn = vi.fn((url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url, method });
      if (method === 'PATCH') {
        return new Promise<Response>((resolve) => {
          release = resolve;
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ tools: TOOLS, total: 2 }),
      } as Response);
    });
    vi.stubGlobal('fetch', fn);
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    await findByText(HEADER);
    userClick(getSwitch('启用 execute_shell_command'));
    await vi.waitFor(() =>
      expect(getSwitch('启用 web_search').disabled).toBe(true),
    );
    expect(isChecked(getSwitch('启用 execute_shell_command'))).toBe(false);
    expect(queryAll('.animate-spin')).toHaveLength(1);

    release({
      ok: true,
      status: 200,
      json: async () => ({ ...TOOLS[0], enabled: false }),
    } as Response);
    await findByText('execute_shell_command 已停用');
    expect(getSwitch('启用 web_search').disabled).toBe(false);
    expect(queryAll('.animate-spin')).toHaveLength(0);
  });

  it('加载中文案；GET 网络错误 → 错误横幅；重试成功后进入列表', async () => {
    let attempt = 0;
    const fn = vi.fn(async (url: string) => {
      calls.push({ url, method: 'GET' });
      attempt += 1;
      if (attempt === 1) throw new Error('fetch failed');
      return {
        ok: true,
        status: 200,
        json: async () => ({ tools: [], total: 0 }),
      } as Response;
    });
    vi.stubGlobal('fetch', fn);
    mountBody(WorkerToolsPanel, { workerName: 'w1' });
    expect(getByText('内置工具加载中…').isConnected).toBe(true);
    await findByText('加载失败：fetch failed');
    userClick(getButton(/重试/));
    await findByText(HEADER);
    expect(getByText('该 Worker 未返回工具列表。').isConnected).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('卸载先于首个定时器触发 → 不发请求', async () => {
    mockFetch([{ status: 200, body: { tools: TOOLS, total: 2 } }]);
    const wrapper = mountBody(WorkerToolsPanel, { workerName: 'w1' });
    wrapper.unmount();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls).toHaveLength(0);
  });
});
