import type { ConsumerResponse } from '@/lib/agentteams-api';
import type { AiRoute, LlmProviderResponse } from '@/lib/higress-api';

import type { Component } from 'vue';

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
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ModelsSection from './models-section.vue';

// 转写新增的两组用例（原版没有）：
// 1. 保存后实际生效：真实 hooks + 一个有状态的假服务端（只替换 fetch），断言
//    写请求发出 → 列表重新读取 → 页面显示新值、再次打开表单也是新值。
// 2. 只读 / 非管理员账号下的门控。
// 与保存链路无关的三个读接口（Manager / Worker / 基础设施）用假 hook。

vi.mock('@/hooks/use-agentteams-managers', async () => {
  const { ref } = await import('vue');
  return { useManagers: () => ({ data: ref([{ model: 'team-chat' }]) }) };
});
vi.mock('@/hooks/use-agentteams-workers', async () => {
  const { ref } = await import('vue');
  return { useWorkers: () => ({ data: ref([]) }) };
});
vi.mock('@/hooks/use-agentteams-infrastructure', async () => {
  const { ref } = await import('vue');
  return { useInfrastructure: () => ({ data: ref(undefined) }) };
});

interface StoredProvider extends LlmProviderResponse {
  tokens: string[];
}

interface FakeServer {
  calls: Array<{ body?: unknown; method: string; path: string }>;
  catalogStatus: number;
  consumers: ConsumerResponse[];
  failNextDelete: null | string;
  providers: StoredProvider[];
  routes: AiRoute[];
  session: { authenticated: boolean; level?: number };
}

function createServer(): FakeServer {
  return {
    calls: [],
    catalogStatus: 200,
    consumers: [{ name: 'web-crawler', status: 'active' }],
    failNextDelete: null,
    providers: [
      {
        name: 'openai',
        type: 'openai',
        protocol: 'openai/v1',
        tokenCount: 1,
        tokens: ['sk-1'],
      },
      {
        name: 'deepseek',
        type: 'deepseek',
        protocol: 'openai/v1',
        tokenCount: 1,
        tokens: ['sk-2'],
      },
    ],
    routes: [
      {
        name: 'team-chat',
        pathPredicate: { matchType: 'PRE', matchValue: '/v1' },
        upstreams: [
          {
            provider: 'openai',
            weight: 100,
            modelMapping: { 'team-chat': 'gpt-4.1' },
          },
        ],
        modelPredicates: [{ matchType: 'EXACT', matchValue: 'team-chat' }],
        authConfig: { enabled: true, allowedCredentialTypes: ['key-auth'] },
      },
    ],
    session: { authenticated: true, level: 3 },
  };
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function handle(
  server: FakeServer,
  method: string,
  path: string,
  body: any,
): Response {
  if (path === '/api/auth/session') return json(server.session);
  if (path === '/api/agentteams/gateway/ai-routes') {
    return server.catalogStatus === 200
      ? json({
          routes: server.routes.map((route) => ({
            name: route.name,
            upstreams: route.upstreams,
            allowedConsumers: route.authConfig?.allowedConsumers,
          })),
        })
      : json({ error: 'denied' }, server.catalogStatus);
  }
  if (path === '/api/higress/ai-providers') {
    if (method === 'GET') {
      return json({
        providers: server.providers.map(({ tokens, ...rest }) => ({
          ...rest,
          tokenCount: tokens.length,
        })),
      });
    }
    server.providers.push({ ...body, tokenCount: body.tokens.length });
    return json(body);
  }
  const providerName = path.match(/^\/api\/higress\/ai-providers\/(.+)$/)?.[1];
  if (providerName) {
    const name = decodeURIComponent(providerName);
    if (method === 'DELETE') {
      if (server.failNextDelete) {
        const message = server.failNextDelete;
        server.failNextDelete = null;
        return json({ error: message }, 500);
      }
      server.providers = server.providers.filter((item) => item.name !== name);
      return json({ success: true });
    }
    server.providers = server.providers.map((item) =>
      item.name === name
        ? { ...item, ...body, tokens: body.tokens ?? item.tokens }
        : item,
    );
    return json(body);
  }
  if (path === '/api/higress/ai-routes') {
    if (method === 'GET') {
      return json({ fallbackConfigWritable: true, routes: server.routes });
    }
    server.routes.push(body);
    return json(body);
  }
  const routeName = path.match(/^\/api\/higress\/ai-routes\/(.+)$/)?.[1];
  if (routeName) {
    const name = decodeURIComponent(routeName);
    if (method === 'DELETE') {
      server.routes = server.routes.filter((item) => item.name !== name);
      return json({ success: true });
    }
    server.routes = server.routes.map((item) =>
      item.name === name ? { ...body, name } : item,
    );
    return json(body);
  }
  if (path === '/api/agentteams/gateway/consumers') {
    if (method === 'GET') return json({ consumers: server.consumers });
    const created = {
      name: body.name,
      api_key: body.credential_key ?? 'sk-generated-0001',
      status: 'active',
    };
    server.consumers.push({ name: created.name, status: 'active' });
    return json(created);
  }
  const consumer = path.match(
    /^\/api\/agentteams\/gateway\/consumers\/([^/]+)(\/bind)?$/,
  );
  if (consumer?.[1]) {
    if (consumer[2]) return json({ ok: true });
    server.consumers = server.consumers.filter(
      (item) => item.name !== decodeURIComponent(consumer[1] ?? ''),
    );
    return json({ ok: true });
  }
  return json({ error: `unexpected ${method} ${path}` }, 404);
}

const wrappers: Array<{ unmount: () => void }> = [];

async function render(server: FakeServer) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : null;
      const url = new URL(
        request ? request.url : String(input),
        'http://localhost',
      );
      const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
      const path = url.pathname.replace(/\/+$/, '');
      const raw = init?.body ?? (request ? await request.text() : undefined);
      const body = typeof raw === 'string' && raw ? JSON.parse(raw) : undefined;
      server.calls.push({ body, method, path });
      return handle(server, method, path, body);
    }),
  );
  wrappers.push(
    mount(ModelsSection as Component, {
      attachTo: document.body,
      global: {
        plugins: [
          [
            VueQueryPlugin,
            {
              queryClient: new QueryClient({
                defaultOptions: {
                  queries: { retry: false },
                  mutations: { retry: false },
                },
              }),
            },
          ],
        ],
      },
    }),
  );
  await settle(50);
}

function writes(server: FakeServer) {
  return server.calls.filter((call) => call.method !== 'GET');
}

function button(name: string): HTMLButtonElement {
  const found =
    query<HTMLButtonElement>(`button[aria-label="${name}"]`) ??
    queryAll<HTMLButtonElement>('button').find(
      (item) => item.textContent?.trim() === name,
    );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

function hasButton(name: string): boolean {
  return (
    Boolean(query(`button[aria-label="${name}"]`)) ||
    queryAll('button').some((item) => item.textContent?.trim() === name)
  );
}

async function click(name: string) {
  userClick(button(name));
  await settle();
}

function selectValue(el: HTMLSelectElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function row(name: string): HTMLTableRowElement {
  const found = queryAll<HTMLTableRowElement>('tr').find(
    (item) => item.querySelector('td')?.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到表格行：${name}`);
  return found;
}

function hasRow(name: string): boolean {
  return queryAll('tr').some(
    (item) => item.querySelector('td')?.textContent?.trim() === name,
  );
}

function dialogOpen(): boolean {
  return queryAll('[role="dialog"], [role="alertdialog"]').some(
    (item) => item.textContent?.trim() !== '',
  );
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
});

describe('ModelsSection 保存后实际生效', { timeout: 20_000 }, () => {
  it('编辑提供商：PUT 发出后列表重新读取，表格和再次打开的表单都是新值', async () => {
    const server = createServer();
    await render(server);
    expect(row('openai').textContent).toContain('openai/v1');

    await click('编辑 openai');
    const protocol = queryAll<HTMLSelectElement>('select').find((item) =>
      [...item.options].some((option) => option.value === 'original'),
    );
    if (!protocol) throw new Error('找不到协议下拉');
    selectValue(protocol, 'original');
    typeInto(
      must<HTMLInputElement>('input[placeholder="sk-... 或 ark-..."]'),
      'sk-new-a, sk-new-b',
    );
    await settle();
    await click('保存修改');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'PUT',
          path: '/api/higress/ai-providers/openai',
          body: expect.objectContaining({
            type: 'openai',
            protocol: 'original',
            tokens: ['sk-new-a', 'sk-new-b'],
          }),
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(row('openai').textContent).toContain('original');
      expect(row('openai').textContent).toContain('2 个');
    });
    expect(dialogOpen()).toBe(false);

    await click('编辑 openai');
    const reopened = queryAll<HTMLSelectElement>('select').find((item) =>
      [...item.options].some((option) => option.value === 'original'),
    );
    expect(reopened?.value).toBe('original');
    expect(document.body.textContent).toContain(
      '新增 Token（当前 2 个，留空保留）',
    );
  });

  it('新建提供商：POST 后新行出现；没填模型映射时不自动建路由', async () => {
    const server = createServer();
    await render(server);
    await click('添加提供商');
    typeInto(
      must<HTMLInputElement>('input[placeholder="例如 my-provider"]'),
      'moonshot',
    );
    typeInto(
      must<HTMLInputElement>('input[placeholder="sk-... 或 ark-..."]'),
      'sk-moon',
    );
    await settle();
    await click('创建提供商');

    await vi.waitFor(() => expect(hasRow('moonshot')).toBe(true));
    expect(writes(server)).toEqual([
      {
        method: 'POST',
        path: '/api/higress/ai-providers',
        body: expect.objectContaining({
          name: 'moonshot',
          type: 'openai',
          tokens: ['sk-moon'],
        }),
      },
    ]);
    expect(row('moonshot').textContent).toContain('1 个');
    expect(document.body.textContent).toContain('共 3 个提供商');
    expect(dialogOpen()).toBe(false);
  });

  it('编辑路由的授权 Consumer：PUT 后表格显示新名单，再次打开仍是新名单', async () => {
    const server = createServer();
    await render(server);
    expect(row('team-chat').textContent).toContain('未限定 Consumer');

    await click('编辑 team-chat');
    typeInto(
      must<HTMLInputElement>('#route-consumers'),
      'worker-alice, worker-bob',
    );
    await settle();
    await click('保存修改');

    await vi.waitFor(() => {
      expect(row('team-chat').textContent).toContain('worker-alice');
      expect(row('team-chat').textContent).toContain('worker-bob');
    });
    expect(row('team-chat').textContent).not.toContain('未限定 Consumer');
    expect(writes(server)).toEqual([
      {
        method: 'PUT',
        path: '/api/higress/ai-routes/team-chat',
        body: expect.objectContaining({
          authConfig: {
            enabled: true,
            allowedCredentialTypes: ['key-auth'],
            allowedConsumers: ['worker-alice', 'worker-bob'],
          },
        }),
      },
    ]);

    await click('编辑 team-chat');
    expect(must<HTMLInputElement>('#route-consumers').value).toBe(
      'worker-alice, worker-bob',
    );
  });

  it('切换路由提供商：保存后上游权重按新值显示，绑定表跟着变', async () => {
    const server = createServer();
    await render(server);
    expect(row('team-chat').textContent).toContain('openai (100%)');

    await click('切换 team-chat 提供商');
    selectValue(
      must<HTMLSelectElement>('select[aria-label="目标提供商"]'),
      'deepseek',
    );
    await settle();
    await click('切换并保存');

    await vi.waitFor(() => {
      expect(row('team-chat').textContent).toContain('openai (0%)');
      expect(row('team-chat').textContent).toContain('deepseek (100%)');
    });
    expect(dialogOpen()).toBe(false);
  });

  it('新建路由后可删除：新行出现，确认删除后消失', async () => {
    const server = createServer();
    await render(server);
    await click('添加路由');
    typeInto(
      must<HTMLInputElement>('input[placeholder="例如 agentteams-ark"]'),
      'spare-route',
    );
    selectValue(
      must<HTMLSelectElement>('select[aria-label="上游提供商"]'),
      'deepseek',
    );
    await settle();
    await click('创建路由');
    await vi.waitFor(() => expect(hasRow('spare-route')).toBe(true));
    expect(document.body.textContent).toContain('共 2 条路由');

    await click('删除 spare-route');
    expect(document.body.textContent).toContain(
      '将删除 spare-route，此操作无法撤销。',
    );
    userClick(must('[data-slot="alert-dialog-action"]'));
    await vi.waitFor(() => expect(hasRow('spare-route')).toBe(false));
    expect(writes(server).map((call) => `${call.method} ${call.path}`)).toEqual(
      [
        'POST /api/higress/ai-routes',
        'DELETE /api/higress/ai-routes/spare-route',
      ],
    );
    expect(document.body.textContent).toContain('共 1 条路由');
  });

  it('删除提供商失败：确认框立即关闭、行保留，错误文字在下次打开确认框时才出现（原版问题行为）', async () => {
    const server = createServer();
    server.failNextDelete = 'provider is referenced';
    await render(server);

    await click('删除 deepseek');
    userClick(must('[data-slot="alert-dialog-action"]'));
    await settle(50);
    expect(dialogOpen()).toBe(false);
    expect(hasRow('deepseek')).toBe(true);
    expect(document.body.textContent).not.toContain('provider is referenced');

    await click('删除 deepseek');
    expect(document.body.textContent).toContain('provider is referenced');

    userClick(must('[data-slot="alert-dialog-action"]'));
    await vi.waitFor(() => expect(hasRow('deepseek')).toBe(false));
  });

  it('新建 Consumer：POST 后列表出现新行并自动绑定；删除后消失', async () => {
    const server = createServer();
    await render(server);
    await click('添加 Consumer');
    typeInto(
      must<HTMLInputElement>('input[placeholder="consumer-name"]'),
      'batch-runner',
    );
    await settle();
    await click('创建');

    await vi.waitFor(() => expect(hasRow('batch-runner')).toBe(true));
    await vi.waitFor(() =>
      expect(
        writes(server).map((call) => `${call.method} ${call.path}`),
      ).toEqual([
        'POST /api/agentteams/gateway/consumers',
        'POST /api/agentteams/gateway/consumers/batch-runner/bind',
      ]),
    );
    expect(writes(server)[0]?.body).toEqual({ name: 'batch-runner' });
    expect(document.body.textContent).toContain('sk-generated-0001');

    await click('删除 batch-runner');
    userClick(must('[data-slot="alert-dialog-action"]'));
    await vi.waitFor(() => expect(hasRow('batch-runner')).toBe(false));
    expect(writes(server).at(-1)).toEqual({
      body: undefined,
      method: 'DELETE',
      path: '/api/agentteams/gateway/consumers/batch-runner',
    });
  });
});

describe('ModelsSection 权限门控', { timeout: 20_000 }, () => {
  const WRITE_ENTRIES = ['添加提供商', '添加路由', '添加 Consumer'];

  function expectNoManagement(server: FakeServer) {
    for (const name of WRITE_ENTRIES) expect(hasButton(name)).toBe(false);
    expect(query('button[aria-label="编辑 openai"]')).toBeNull();
    expect(query('button[aria-label="删除 openai"]')).toBeNull();
    expect(query('button[aria-label="切换 team-chat 提供商"]')).toBeNull();
    // 管理接口在非管理员下根本不请求（useModels / useAiRoutes 的 enabled）。
    expect(
      server.calls.some((call) => call.path.startsWith('/api/higress/')),
    ).toBe(false);
    expect(writes(server)).toEqual([]);
  }

  it('只读账号（level 1）：整页换成降级视图，只读路由目录可见，没有任何写入口', async () => {
    const server = createServer();
    server.session = { authenticated: true, level: 1 };
    await render(server);

    expect(document.body.textContent).toContain('Higress Console 管理');
    expect(document.body.textContent).toContain(
      '模型网关管理需要 L1 管理员权限。',
    );
    expect(document.body.textContent).toContain('模型网关路由（只读降级视图）');
    expect(row('team-chat').textContent).toContain('openai (100%)');
    expectNoManagement(server);
  });

  it('操作员账号（level 2）且目录接口 403：显示无权限提示', async () => {
    const server = createServer();
    server.session = { authenticated: true, level: 2 };
    server.catalogStatus = 403;
    await render(server);

    expect(document.body.textContent).toContain(
      '模型网关管理需要 L1 管理员权限。',
    );
    expect(document.body.textContent).toContain(
      '仅 L1 管理员可查看只读路由目录（当前会话无权限）。',
    );
    expect(document.body.textContent).not.toContain(
      '模型网关路由（只读降级视图）',
    );
    expectNoManagement(server);
  });

  it('未登录且目录接口 404：只剩登录提示', async () => {
    const server = createServer();
    server.session = { authenticated: false };
    server.catalogStatus = 404;
    await render(server);

    expect(document.body.textContent).toContain('请先登录后再使用模型管理。');
    expect(document.body.textContent).not.toContain(
      '模型网关路由（只读降级视图）',
    );
    expect(document.body.textContent).not.toContain('仅 L1 管理员可查看');
    expectNoManagement(server);
  });

  it('管理员（level 3）：管理视图和写入口都在', async () => {
    const server = createServer();
    await render(server);

    expect(document.body.textContent).toContain('模型管理');
    for (const name of WRITE_ENTRIES) expect(hasButton(name)).toBe(true);
    expect(button('编辑 openai').disabled).toBe(false);
    expect(button('删除 openai').disabled).toBe(false);
    expect(document.body.textContent).not.toContain('Higress Console 管理');
  });
});
