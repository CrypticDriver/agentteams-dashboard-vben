import type { McpServerConfig } from '@/lib/agentteams-api';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import McpServersSection from './mcp-servers-section.vue';

// 真实 hooks + 真实接口层，只把 fetch 换成一个有状态的假服务端。
// 假服务端的语义照原版路由（app/api/agentteams/mcps/**）与模拟服务实测：
// 等级 < 3 的写操作 403；PUT 是「未传的字段保留原值」的合并；DELETE 幂等。

interface CatalogEntry {
  name: string;
  workers: Array<{ name: string; team?: string }>;
}

interface Sent {
  body?: unknown;
  method: string;
  path: string;
}

interface FakeOptions {
  /** `null` = 旧 Controller（404）。 */
  catalog?: CatalogEntry[] | null;
  level?: number;
  servers?: McpServerConfig[];
}

const QA: McpServerConfig = {
  name: 'qa-mcp',
  url: 'http://example.test/mcp',
  transport: 'streaminghttp',
  type: 'streamable-http-proxy',
  description: 'Existing MCP',
};
const FS: McpServerConfig = {
  name: 'filesystem-sse',
  url: 'https://gateway.example/mcp-servers/FileSystem/sse',
  transport: 'sse',
  timeout: 3000,
  headers: { Authorization: 'Bearer fs' },
};

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function createFakeServer(options: FakeOptions = {}) {
  const level = options.level ?? 3;
  const store = new Map<string, McpServerConfig>(
    (options.servers ?? [QA, FS]).map((s) => [s.name, { ...s }]),
  );
  const sent: Sent[] = [];
  const state = {
    catalog: options.catalog === undefined ? [] : options.catalog,
    /** 服务端落库前对记录的改写（证明界面显示的是重取回来的值）。 */
    onCreate: (record: McpServerConfig): McpServerConfig => record,
    /** 挂起下一次匹配的响应，直到调用返回的 release。 */
    gates: [] as Array<{ match: (req: Sent) => boolean; wait: Promise<void> }>,
    testReply: (_body: Record<string, unknown>): Response =>
      json({ success: true, message: 'OK', statusCode: 200, latencyMs: 12 }),
  };

  function denied(action: string, name: string): Response {
    return json(
      {
        success: false,
        error: `权限等级 ${level} 不允许 "${action}" mcp 操作`,
        action,
        resourceType: 'mcp',
        resourceName: name,
      },
      403,
    );
  }

  async function handle(req: Sent): Promise<Response> {
    const { method, path } = req;
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (path === '/api/agentteams/mcp-catalog') {
      return state.catalog === null
        ? json({ error: 'not found' }, 404)
        : json({ servers: state.catalog });
    }
    if (path === '/api/agentteams/mcps/test/' && method === 'POST') {
      return state.testReply(body);
    }
    if (path === '/api/agentteams/mcps/') {
      if (method === 'GET') return json({ servers: [...store.values()] });
      if (method === 'POST') {
        const name = String(body.name);
        if (level < 3) return denied('create', name);
        const now = '2026-11-30T00:00:00.000Z';
        const record = state.onCreate({
          ...(body as unknown as McpServerConfig),
          createdAt: now,
          updatedAt: now,
        });
        store.set(name, record);
        return json({ success: true, ...record }, 201);
      }
    }
    const match = /^\/api\/agentteams\/mcps\/([^/]+)\/$/.exec(path);
    if (match?.[1]) {
      const name = decodeURIComponent(match[1]);
      if (method === 'PUT') {
        if (level < 3) return denied('update', name);
        const existing = store.get(name);
        if (!existing) return json({ error: 'MCP 服务器不存在' }, 404);
        const record = {
          ...existing,
          ...(body as Partial<McpServerConfig>),
          updatedAt: '2026-11-30T00:00:01.000Z',
        };
        store.set(name, record);
        return json({ success: true, ...record });
      }
      if (method === 'DELETE') {
        if (level < 3) return denied('delete', name);
        store.delete(name);
        return json({ success: true });
      }
    }
    return json({ error: `unexpected ${method} ${path}` }, 500);
  }

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const req: Sent = {
        body:
          typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        method: (init?.method ?? 'GET').toUpperCase(),
        path: String(input),
      };
      sent.push(req);
      const index = state.gates.findIndex((gate) => gate.match(req));
      if (index !== -1) {
        const [gate] = state.gates.splice(index, 1);
        await gate?.wait;
      }
      return handle(req);
    },
  );
  vi.stubGlobal('fetch', fetchMock);

  return {
    count: (method: string, path: string) =>
      sent.filter((r) => r.method === method && r.path === path).length,
    hold(match: (req: Sent) => boolean): () => void {
      let release = () => {};
      const wait = new Promise<void>((resolve) => {
        release = resolve;
      });
      state.gates.push({ match, wait });
      return release;
    },
    sent,
    state,
    store,
    writes: () => sent.filter((r) => r.method !== 'GET'),
  };
}

const wrappers: Array<{ unmount: () => void }> = [];

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
  useAgentTeamsStore.setState({ userLevel: 3 });
});

async function render(options: FakeOptions = {}) {
  const server = createFakeServer(options);
  useAgentTeamsStore.setState({ userLevel: options.level ?? 3 });
  const errorHandler = vi.fn();
  wrappers.push(
    mount(McpServersSection, {
      attachTo: document.body,
      global: {
        config: { errorHandler },
        plugins: [
          [
            VueQueryPlugin,
            {
              queryClient: new QueryClient({
                defaultOptions: { queries: { retry: false } },
              }),
            },
          ],
        ],
      },
    }),
  );
  await settle(30);
  return { errorHandler, server };
}

function clean(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

function button(name: string, root: ParentNode = document): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (el) => clean(el) === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

function byLabel<T extends HTMLElement = HTMLElement>(name: RegExp): T {
  const label = queryAll<HTMLLabelElement>('label').find((el) =>
    name.test(clean(el)),
  );
  const target = label?.htmlFor
    ? document.querySelector<T>(`#${label.htmlFor}`)
    : null;
  if (!target) throw new Error(`找不到标签对应的控件：${name}`);
  return target;
}

function rows(): HTMLElement[] {
  return queryAll('[data-slot="card"].glass-card');
}

function row(name: string): HTMLElement {
  const found = rows().find(
    (el) => el.querySelector('span.font-medium.text-sm')?.textContent === name,
  );
  if (!found) throw new Error(`找不到 MCP 行：${name}`);
  return found;
}

function rowNames(): Array<null | string | undefined> {
  return rows().map(
    (el) => el.querySelector('span.font-medium.text-sm')?.textContent,
  );
}

function action(name: string, title: string): HTMLButtonElement {
  const found = row(name).querySelector<HTMLButtonElement>(
    `button[title="${title}"]`,
  );
  if (!found) throw new Error(`找不到 ${name} 的「${title}」按钮`);
  return found;
}

function within(root: Element | null, selector: string): HTMLElement {
  const found = root?.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`找不到元素：${selector}`);
  return found;
}

function formDialog(): HTMLElement | null {
  return query('[role="dialog"]');
}

function confirmDialog(): HTMLElement | null {
  return query('[role="alertdialog"]');
}

async function choose(label: RegExp, name: string): Promise<void> {
  userClick(byLabel(label));
  await settle();
  const option = queryAll('[role="option"]').find((el) => clean(el) === name);
  if (!option) throw new Error(`找不到选项：${name}`);
  userClick(option);
  await settle();
}

async function save(): Promise<void> {
  button('保存').click();
  await settle(40);
}

const LIST = '/api/agentteams/mcps/';

describe('McpServersSection', () => {
  it('opens existing MCP values and saves the edited registration', async () => {
    const { server } = await render({ servers: [QA], catalog: null });
    action('qa-mcp', '编辑').click();
    await settle();
    expect(byLabel<HTMLInputElement>(/^服务器名称$/).value).toBe('qa-mcp');
    expect(byLabel<HTMLInputElement>(/服务端点 URL/).value).toBe(
      'http://example.test/mcp',
    );
    typeInto(byLabel<HTMLTextAreaElement>(/^描述（可选）$/), 'Edited MCP');
    await save();
    // 原版断言 update mutateAsync 的入参 { name, data }；这里落在实际发出的请求上。
    expect(server.writes()).toEqual([
      {
        method: 'PUT',
        path: '/api/agentteams/mcps/qa-mcp/',
        body: expect.objectContaining({
          description: 'Edited MCP',
          transport: 'streaminghttp',
          type: 'streamable-http-proxy',
        }),
      },
    ]);
  });
});

describe('McpServersSection 列表', () => {
  it('说明行、流程面板、工具栏与每行内容；只请求一次列表与一次目录（无轮询）', async () => {
    const { server } = await render();
    expect(clean(must('div.space-y-4 > div.text-sm > span'))).toBe(
      '登记已接入的 MCP 地址',
    );
    expect(must('[aria-label="MCP 登记说明"]')).toBeTruthy();
    expect(clean(must('button[aria-expanded="false"]'))).toBe(
      '接入与授权流程（登记 ≠ 可用）',
    );
    expect(button('刷新').disabled).toBe(false);
    expect(button('登记 MCP 地址').disabled).toBe(false);
    expect(
      must<HTMLInputElement>('input[placeholder="搜索 MCP 服务器..."]')
        .className,
    ).toContain('pl-9');

    expect(rowNames()).toEqual(['qa-mcp', 'filesystem-sse']);
    const qa = row('qa-mcp');
    expect(
      [...qa.querySelectorAll('[data-slot="badge"]')].map((el) => clean(el)),
    ).toEqual(['streaminghttp', 'streamable-http-proxy']);
    const [url, description] = [...qa.querySelectorAll('p')];
    expect(clean(url as Element)).toBe('http://example.test/mcp');
    expect(url?.getAttribute('title')).toBe('http://example.test/mcp');
    expect(clean(description as Element)).toBe('Existing MCP');
    expect(qa.querySelector('div.bg-muted')?.getAttribute('title')).toBe(
      '已在目录登记；网关接入、授权与可用性需在 Worker 编辑页验证',
    );
    expect(
      [...qa.querySelectorAll('button')].map((el) => el.getAttribute('title')),
    ).toEqual(['测试连接', '编辑', '删除']);

    // 无 type → 只有传输方式徽标；无描述 → 只有 URL 一行
    const fs = row('filesystem-sse');
    expect(
      [...fs.querySelectorAll('[data-slot="badge"]')].map((el) => clean(el)),
    ).toEqual(['sse']);
    expect(fs.querySelectorAll('p').length).toBe(1);

    await settle(80);
    expect(server.count('GET', LIST)).toBe(1);
    expect(server.count('GET', '/api/agentteams/mcp-catalog')).toBe(1);
    expect(server.writes()).toEqual([]);
  });

  it('「已配置 Worker（未验证）」：按部署目录显示，带团队则「名字 · 团队」；无人接线的行不显示', async () => {
    await render({
      catalog: [
        {
          name: 'qa-mcp',
          workers: [{ name: 'coder', team: 'alpha' }, { name: 'night-owl' }],
        },
        { name: 'filesystem-sse', workers: [] },
      ],
    });
    const line = within(row('qa-mcp'), String.raw`div.mt-1\.5`);
    expect(clean(within(line, 'span'))).toBe('已配置 Worker（未验证）：');
    expect(
      [...line.querySelectorAll('[data-slot="badge"]')].map((el) => clean(el)),
    ).toEqual(['coder · alpha', 'night-owl']);
    expect(
      row('filesystem-sse').querySelector(String.raw`div.mt-1\.5`),
    ).toBeNull();
  });

  it('旧 Controller（目录 404）：整列隐藏', async () => {
    await render({ catalog: null });
    expect(rowNames()).toEqual(['qa-mcp', 'filesystem-sse']);
    expect(document.body.textContent).not.toMatch(/已配置 Worker/);
  });

  it('搜索：名称 / URL / 描述，不区分大小写；无匹配时空态不带说明与按钮', async () => {
    await render();
    const search = must<HTMLInputElement>(
      'input[placeholder="搜索 MCP 服务器..."]',
    );
    typeInto(search, 'QA-');
    await settle(0);
    expect(rowNames()).toEqual(['qa-mcp']);
    typeInto(search, 'filesystem/SSE');
    await settle(0);
    expect(rowNames()).toEqual(['filesystem-sse']);
    typeInto(search, 'existing');
    await settle(0);
    expect(rowNames()).toEqual(['qa-mcp']);

    typeInto(search, 'zzz');
    await settle(0);
    expect(rows()).toEqual([]);
    expect(document.body.textContent).toMatch(/没有匹配的 MCP 服务器/);
    expect(document.body.textContent).not.toMatch(
      /登记一条网关上的 MCP 地址，Worker 才能引用它/,
    );
    expect(
      queryAll('button').filter((el) => clean(el) === '登记 MCP 地址').length,
    ).toBe(1);

    typeInto(search, '');
    await settle(0);
    expect(rowNames()).toEqual(['qa-mcp', 'filesystem-sse']);
  });

  it('目录为空：空态带说明与「登记 MCP 地址」按钮，点它打开新建弹窗', async () => {
    await render({ servers: [] });
    expect(document.body.textContent).toMatch(/暂无 MCP 服务器配置/);
    expect(document.body.textContent).toMatch(
      /登记一条网关上的 MCP 地址，Worker 才能引用它/,
    );
    const entries = queryAll<HTMLButtonElement>('button').filter(
      (el) => clean(el) === '登记 MCP 地址',
    );
    expect(entries.length).toBe(2);
    entries[1]?.click();
    await settle();
    expect(clean(within(formDialog(), 'h2'))).toBe('添加 MCP 服务器');
  });

  it('刷新：重新拉列表并显示服务端的新状态；拉取期间按钮禁用、图标旋转', async () => {
    const { server } = await render();
    server.store.set('late', {
      name: 'late',
      url: 'https://late.example/mcp',
      transport: 'sse',
    });
    const release = server.hold((r) => r.method === 'GET' && r.path === LIST);
    button('刷新').click();
    await settle();
    expect(button('刷新').disabled).toBe(true);
    expect(button('刷新').querySelector('svg.animate-spin')).toBeTruthy();
    expect(rowNames()).toEqual(['qa-mcp', 'filesystem-sse']);

    release();
    await settle(30);
    expect(button('刷新').disabled).toBe(false);
    expect(button('刷新').querySelector('svg.animate-spin')).toBeNull();
    expect(rowNames()).toEqual(['qa-mcp', 'filesystem-sse', 'late']);
    expect(server.count('GET', LIST)).toBe(2);
  });
});

describe('McpServersSection 保存后实际生效（admin）', () => {
  it('新建：POST 成功 → 列表失效重取 → 新行按服务端返回的状态显示，弹窗关闭', async () => {
    const { errorHandler, server } = await render();
    button('登记 MCP 地址').click();
    await settle();
    expect(clean(within(formDialog(), 'h2'))).toBe('添加 MCP 服务器');
    expect(byLabel<HTMLInputElement>(/服务器名称/).value).toBe('');

    typeInto(byLabel<HTMLInputElement>(/服务器名称/), 'c1-new');
    typeInto(
      byLabel<HTMLInputElement>(/服务端点 URL/),
      'https://mcp.example.com/new',
    );
    typeInto(byLabel<HTMLInputElement>(/超时/), '4500');
    typeInto(byLabel<HTMLTextAreaElement>(/描述/), '新登记');
    await settle(0);
    await choose(/^服务器类型/, 'REST to MCP');
    await choose(/^传输方式 \*/, 'Streamable HTTP (推荐)');
    button('添加').click();
    await settle(0);
    typeInto(
      must<HTMLInputElement>('input[placeholder="Header 名称"]'),
      'X-API-Key',
    );
    await settle(0);
    typeInto(must<HTMLInputElement>('input[placeholder="值"]'), 'k1');
    await settle(0);

    const before = server.count('GET', LIST);
    await save();

    expect(server.writes()).toEqual([
      {
        method: 'POST',
        path: LIST,
        body: {
          name: 'c1-new',
          url: 'https://mcp.example.com/new',
          transport: 'streaminghttp',
          type: 'rest-to-mcp',
          timeout: 4500,
          description: '新登记',
          headers: { 'X-API-Key': 'k1' },
        },
      },
    ]);
    expect(formDialog()).toBeNull();
    expect(server.count('GET', LIST)).toBeGreaterThan(before);
    expect(rowNames()).toEqual(['qa-mcp', 'filesystem-sse', 'c1-new']);
    const created = row('c1-new');
    expect(
      [...created.querySelectorAll('[data-slot="badge"]')].map((el) =>
        clean(el),
      ),
    ).toEqual(['streaminghttp', 'rest-to-mcp']);
    expect([...created.querySelectorAll('p')].map((el) => clean(el))).toEqual([
      'https://mcp.example.com/new',
      '新登记',
    ]);
    expect(errorHandler).not.toHaveBeenCalled();

    // 再点「登记」是一张空表单（按 key 重挂）
    button('登记 MCP 地址').click();
    await settle();
    expect(byLabel<HTMLInputElement>(/服务器名称/).value).toBe('');
    expect(queryAll('input[placeholder="Header 名称"]')).toEqual([]);
  });

  it('新建：界面显示的是重取回来的服务端状态，不是表单里填的值', async () => {
    const { server } = await render({ servers: [] });
    button('登记 MCP 地址').click();
    await settle();
    typeInto(byLabel<HTMLInputElement>(/服务器名称/), 'c1-new');
    typeInto(
      byLabel<HTMLInputElement>(/服务端点 URL/),
      'https://mcp.example.com/new',
    );
    await settle(0);
    // 服务端落库时改写了 URL
    server.state.onCreate = (record) => ({
      ...record,
      url: 'https://canonical.example/mcp-servers/c1-new/mcp',
    });
    const release = server.hold((r) => r.method === 'POST' && r.path === LIST);
    button('保存').click();
    await settle();
    expect(button('保存中...').disabled).toBe(true);
    expect(rows()).toEqual([]);
    release();
    await settle(40);

    expect(rowNames()).toEqual(['c1-new']);
    expect(clean(within(row('c1-new'), 'p'))).toBe(
      'https://canonical.example/mcp-servers/c1-new/mcp',
    );
    // 可选项留空：请求体 type 空串、timeout null、description 空串
    expect(server.writes()[0]?.body).toEqual({
      name: 'c1-new',
      url: 'https://mcp.example.com/new',
      transport: 'sse',
      type: '',
      timeout: null,
      description: '',
    });
  });

  it('编辑：PUT 成功 → 列表重取 → 该行显示新值；再次打开编辑回填的是服务端新值', async () => {
    const { errorHandler, server } = await render();
    action('qa-mcp', '编辑').click();
    await settle();
    expect(clean(within(formDialog(), 'h2'))).toBe('编辑 MCP 服务器');
    expect(byLabel<HTMLInputElement>(/^服务器名称$/).disabled).toBe(true);
    expect(clean(byLabel(/^服务器类型/))).toBe('Streamable HTTP 代理');
    expect(clean(byLabel(/^传输方式 \*/))).toBe('Streamable HTTP (推荐)');

    typeInto(
      byLabel<HTMLInputElement>(/服务端点 URL/),
      'https://edited.example/mcp',
    );
    typeInto(byLabel<HTMLTextAreaElement>(/描述/), 'Edited MCP');
    typeInto(byLabel<HTMLInputElement>(/超时/), '9000');
    await settle(0);
    await choose(/^服务器类型/, 'SSE 代理');
    await choose(/^传输方式 \*/, 'SSE');

    const before = server.count('GET', LIST);
    await save();

    expect(server.writes()).toEqual([
      {
        method: 'PUT',
        path: '/api/agentteams/mcps/qa-mcp/',
        body: {
          url: 'https://edited.example/mcp',
          transport: 'sse',
          type: 'sse-proxy',
          timeout: 9000,
          description: 'Edited MCP',
        },
      },
    ]);
    expect(formDialog()).toBeNull();
    expect(server.count('GET', LIST)).toBeGreaterThan(before);
    const qa = row('qa-mcp');
    expect(
      [...qa.querySelectorAll('[data-slot="badge"]')].map((el) => clean(el)),
    ).toEqual(['sse', 'sse-proxy']);
    expect([...qa.querySelectorAll('p')].map((el) => clean(el))).toEqual([
      'https://edited.example/mcp',
      'Edited MCP',
    ]);
    expect(rowNames()).toEqual(['qa-mcp', 'filesystem-sse']);
    expect(errorHandler).not.toHaveBeenCalled();

    action('qa-mcp', '编辑').click();
    await settle();
    expect(byLabel<HTMLInputElement>(/服务端点 URL/).value).toBe(
      'https://edited.example/mcp',
    );
    expect(byLabel<HTMLInputElement>(/超时/).value).toBe('9000');
    expect(byLabel<HTMLTextAreaElement>(/描述/).value).toBe('Edited MCP');
    expect(clean(byLabel(/^服务器类型/))).toBe('SSE 代理');
    expect(clean(byLabel(/^传输方式 \*/))).toBe('SSE');
  });

  it('编辑：换一行打开是另一份回填；取消不发请求', async () => {
    const { server } = await render();
    action('filesystem-sse', '编辑').click();
    await settle();
    expect(byLabel<HTMLInputElement>(/^服务器名称$/).value).toBe(
      'filesystem-sse',
    );
    expect(byLabel<HTMLInputElement>(/超时/).value).toBe('3000');
    expect(
      queryAll<HTMLInputElement>('input[placeholder="Header 名称"]').map(
        (el) => el.value,
      ),
    ).toEqual(['Authorization']);
    expect(
      queryAll<HTMLInputElement>('input[placeholder="值"]').map(
        (el) => el.value,
      ),
    ).toEqual(['Bearer fs']);
    button('取消').click();
    await settle();
    expect(formDialog()).toBeNull();

    action('qa-mcp', '编辑').click();
    await settle();
    expect(byLabel<HTMLInputElement>(/^服务器名称$/).value).toBe('qa-mcp');
    expect(byLabel<HTMLInputElement>(/超时/).value).toBe('');
    expect(queryAll('input[placeholder="Header 名称"]')).toEqual([]);
    expect(server.writes()).toEqual([]);
  });

  it('原版行为（保留）：编辑时删光请求头再保存，请求体不带 headers，服务端仍保留旧请求头', async () => {
    const { server } = await render();
    action('filesystem-sse', '编辑').click();
    await settle();
    button('移除').click();
    await settle(0);
    expect(queryAll('input[placeholder="Header 名称"]')).toEqual([]);
    await save();
    expect(server.writes()).toEqual([
      {
        method: 'PUT',
        path: '/api/agentteams/mcps/filesystem-sse/',
        body: {
          url: FS.url,
          transport: 'sse',
          type: '',
          timeout: 3000,
          description: '',
        },
      },
    ]);
    expect(server.store.get('filesystem-sse')?.headers).toEqual({
      Authorization: 'Bearer fs',
    });
    action('filesystem-sse', '编辑').click();
    await settle();
    expect(
      queryAll<HTMLInputElement>('input[placeholder="Header 名称"]').map(
        (el) => el.value,
      ),
    ).toEqual(['Authorization']);
  });

  it('删除：确认框文案带受影响 Worker；取消不发请求；确认 → DELETE → 列表重取 → 行消失', async () => {
    const { errorHandler, server } = await render({
      catalog: [
        {
          name: 'qa-mcp',
          workers: [
            { name: 'coder', team: 'alpha' },
            { name: 'reviewer', team: 'alpha' },
          ],
        },
      ],
    });
    expect(confirmDialog()).toBeNull();
    action('qa-mcp', '删除').click();
    await settle();
    const dialog = confirmDialog() as HTMLElement;
    expect(clean(within(dialog, 'h2'))).toBe('确认删除');
    expect(
      clean(within(dialog, '[data-slot="alert-dialog-description"]')),
    ).toBe(
      '仅删除目录登记，不撤销网关授权，也不修改 Worker 配置。受影响 Worker：coder、reviewer。 确定要删除 MCP 服务器"qa-mcp"吗？此操作不可撤销。',
    );
    expect(button('删除', dialog).className).toContain(
      'bg-destructive text-destructive-foreground hover:bg-destructive/90',
    );

    button('取消', dialog).click();
    await settle();
    expect(confirmDialog()).toBeNull();
    expect(server.writes()).toEqual([]);
    expect(rowNames()).toEqual(['qa-mcp', 'filesystem-sse']);

    // 目录里查不到接线的行：提示去核对
    action('filesystem-sse', '删除').click();
    await settle();
    expect(clean(must('[data-slot="alert-dialog-description"]'))).toBe(
      '仅删除目录登记，不撤销网关授权，也不修改 Worker 配置。受影响 Worker：未查询到，请核对 Worker 配置。 确定要删除 MCP 服务器"filesystem-sse"吗？此操作不可撤销。',
    );
    const before = server.count('GET', LIST);
    button('删除', confirmDialog() as HTMLElement).click();
    await settle(40);

    expect(server.writes()).toEqual([
      { method: 'DELETE', path: '/api/agentteams/mcps/filesystem-sse/' },
    ]);
    expect(confirmDialog()).toBeNull();
    expect(server.count('GET', LIST)).toBeGreaterThan(before);
    expect(rowNames()).toEqual(['qa-mcp']);
    expect(errorHandler).not.toHaveBeenCalled();
  });

  it('删除最后一条后落到空态', async () => {
    await render({ servers: [QA] });
    action('qa-mcp', '删除').click();
    await settle();
    button('删除', confirmDialog() as HTMLElement).click();
    await settle(40);
    expect(rows()).toEqual([]);
    expect(document.body.textContent).toMatch(/暂无 MCP 服务器配置/);
  });
});

describe('McpServersSection 行内「测试连接」', () => {
  it('带上登记里的 url / transport / headers / timeout；成功显示绿色结果', async () => {
    const { server } = await render();
    server.state.testReply = () =>
      json({
        success: true,
        message: 'SSE 通道已打开: filesystem (协议 2025-03-26)',
        statusCode: 200,
        latencyMs: 86,
      });
    const release = server.hold((r) => r.path.endsWith('/mcps/test/'));
    action('filesystem-sse', '测试连接').click();
    await settle();
    expect(action('filesystem-sse', '测试连接').disabled).toBe(true);
    expect(
      action('filesystem-sse', '测试连接').querySelector('svg.animate-spin'),
    ).toBeTruthy();
    expect(action('qa-mcp', '测试连接').disabled).toBe(false);
    release();
    await settle(30);

    expect(server.writes()).toEqual([
      {
        method: 'POST',
        path: '/api/agentteams/mcps/test/',
        body: {
          url: FS.url,
          transport: 'sse',
          headers: { Authorization: 'Bearer fs' },
          timeout: 3000,
        },
      },
    ]);
    expect(action('filesystem-sse', '测试连接').disabled).toBe(false);
    const result = within(row('filesystem-sse'), 'div.mt-3');
    expect(result.className).toContain('text-emerald-600');
    expect(clean(result)).toBe(
      '连接成功: SSE 通道已打开: filesystem (协议 2025-03-26)',
    );
    expect(result.querySelector('svg')).toBeNull();
    expect(row('qa-mcp').querySelector('div.mt-3')).toBeNull();
    // 测试不触发列表重取
    expect(server.count('GET', LIST)).toBe(1);
  });

  it('服务端回 success:false：红色「连接失败」带图标；各行结果互不覆盖', async () => {
    const { server } = await render();
    server.state.testReply = (body) =>
      body.url === QA.url
        ? json({
            success: false,
            message: '无法连接: fetch failed',
            latencyMs: 35,
          })
        : json({ success: true, message: 'OK' });
    action('qa-mcp', '测试连接').click();
    await settle(30);
    action('filesystem-sse', '测试连接').click();
    await settle(30);

    const failed = within(row('qa-mcp'), 'div.mt-3');
    expect(failed.className).toContain('text-red-600');
    expect(clean(failed)).toBe('连接失败: 无法连接: fetch failed');
    expect(failed.querySelector('svg')).toBeTruthy();
    expect(clean(within(row('filesystem-sse'), 'div.mt-3'))).toBe(
      '连接成功: OK',
    );
    // 没有 headers / timeout 的登记：请求体里就没有这两个键
    expect(server.writes()[0]?.body).toEqual({
      url: QA.url,
      transport: 'streaminghttp',
    });
  });

  it('接口报错（400）：显示服务端 message；没有 message 时显示「连通性测试失败」', async () => {
    const { errorHandler, server } = await render();
    server.state.testReply = () =>
      json(
        {
          success: false,
          message: 'MCP Server 地址不合法（需以 http:// 或 https:// 开头）',
        },
        400,
      );
    action('qa-mcp', '测试连接').click();
    await settle(30);
    expect(clean(within(row('qa-mcp'), 'div.mt-3'))).toBe(
      '连接失败: MCP Server 地址不合法（需以 http:// 或 https:// 开头）',
    );

    server.state.testReply = () => json({}, 500);
    action('qa-mcp', '测试连接').click();
    await settle(30);
    expect(clean(within(row('qa-mcp'), 'div.mt-3'))).toBe(
      '连接失败: 连通性测试失败',
    );
    expect(errorHandler).not.toHaveBeenCalled();
  });
});

describe.each([
  [1, '只读'],
  [2, '操作员'],
])('McpServersSection 权限：userLevel=%i（%s）', (level) => {
  // 原版本页不读 userLevel：按钮不隐藏、不禁用，由服务端 403 拒绝；
  // 失败没有 toast，也不回滚任何东西（没有乐观更新）。
  it('所有入口照常可见可点', async () => {
    await render({ level });
    expect(useAgentTeamsStore.getState().userLevel).toBe(level);
    expect(button('刷新').disabled).toBe(false);
    expect(button('登记 MCP 地址').disabled).toBe(false);
    for (const name of ['qa-mcp', 'filesystem-sse']) {
      for (const title of ['测试连接', '编辑', '删除']) {
        expect(action(name, title).disabled).toBe(false);
      }
    }
  });

  it('新建被 403：弹窗不关、表单保留、无提示，列表不变', async () => {
    const { errorHandler, server } = await render({ level });
    button('登记 MCP 地址').click();
    await settle();
    typeInto(byLabel<HTMLInputElement>(/服务器名称/), 'c1-denied');
    typeInto(
      byLabel<HTMLInputElement>(/服务端点 URL/),
      'https://mcp.example.com/denied',
    );
    await settle(0);
    await save();

    expect(server.writes().map((r) => [r.method, r.path])).toEqual([
      ['POST', LIST],
    ]);
    expect(formDialog()).not.toBeNull();
    expect(byLabel<HTMLInputElement>(/服务器名称/).value).toBe('c1-denied');
    expect(button('保存').disabled).toBe(false);
    expect(queryAll('form p.text-destructive')).toEqual([]);
    expect(query('.ant-message-notice')).toBeNull();
    expect(query('.ant-notification-notice')).toBeNull();
    expect(rowNames()).toEqual(['qa-mcp', 'filesystem-sse']);
    expect(server.store.has('c1-denied')).toBe(false);
    expect(server.count('GET', LIST)).toBe(1);
    expect(errorHandler).toHaveBeenCalledTimes(1);
    expect(String(errorHandler.mock.calls[0]?.[0]?.message)).toBe(
      `创建 MCP 服务器失败: 403 {"success":false,"error":"权限等级 ${level} 不允许 \\"create\\" mcp 操作","action":"create","resourceType":"mcp","resourceName":"c1-denied"}`,
    );
  });

  it('编辑被 403：弹窗不关，行内容不变', async () => {
    const { errorHandler, server } = await render({ level });
    action('qa-mcp', '编辑').click();
    await settle();
    typeInto(byLabel<HTMLTextAreaElement>(/描述/), 'should not stick');
    await settle(0);
    await save();

    expect(server.writes().map((r) => [r.method, r.path])).toEqual([
      ['PUT', '/api/agentteams/mcps/qa-mcp/'],
    ]);
    expect(formDialog()).not.toBeNull();
    expect(query('.ant-message-notice')).toBeNull();
    expect(
      [...row('qa-mcp').querySelectorAll('p')].map((el) => clean(el)),
    ).toEqual(['http://example.test/mcp', 'Existing MCP']);
    expect(server.store.get('qa-mcp')?.description).toBe('Existing MCP');
    expect(server.count('GET', LIST)).toBe(1);
    expect(errorHandler).toHaveBeenCalledTimes(1);
    expect(String(errorHandler.mock.calls[0]?.[0]?.message)).toMatch(
      /^更新 MCP 服务器失败: 403 /,
    );
  });

  it('删除被 403：确认框照常关闭，行还在，无提示', async () => {
    const { errorHandler, server } = await render({ level });
    action('qa-mcp', '删除').click();
    await settle();
    button('删除', confirmDialog() as HTMLElement).click();
    await settle(40);

    expect(server.writes().map((r) => [r.method, r.path])).toEqual([
      ['DELETE', '/api/agentteams/mcps/qa-mcp/'],
    ]);
    expect(confirmDialog()).toBeNull();
    expect(query('.ant-message-notice')).toBeNull();
    expect(rowNames()).toEqual(['qa-mcp', 'filesystem-sse']);
    expect(server.count('GET', LIST)).toBe(1);
    expect(errorHandler).toHaveBeenCalledTimes(1);
    expect(String(errorHandler.mock.calls[0]?.[0]?.message)).toMatch(
      /^删除 MCP 服务器失败: 403 /,
    );
  });

  it('测试连接不受等级限制', async () => {
    const { server } = await render({ level });
    action('qa-mcp', '测试连接').click();
    await settle(30);
    expect(server.writes().map((r) => [r.method, r.path])).toEqual([
      ['POST', '/api/agentteams/mcps/test/'],
    ]);
    expect(clean(within(row('qa-mcp'), 'div.mt-3'))).toBe('连接成功: OK');
  });
});
