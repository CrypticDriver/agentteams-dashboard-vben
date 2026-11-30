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
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { __resetManagerDetailCacheForTests } from '@/lib/manager-detail';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ManagersSection from './managers-section.vue';
import ManagerDrawer from './managers/manager-drawer.vue';

// 转写新增的两组用例（原版没有）：
// 1. 保存后实际生效：真实 hooks + 一个有状态的假服务端（只替换 fetch），断言
//    写请求（方法 / 路径 / 请求体）发出 → 重新读取 → 列表、抽屉和再次打开的
//    弹窗都是新值。
// 2. 只读 / 低等级账号下的门控。
// 模型候选目录（use-model-selection）与保存链路无关，用假 hook 给空候选。

vi.mock('@/hooks/use-model-selection', async () => {
  const { ref } = await import('vue');
  return {
    useModelSelection: () => ({
      options: ref([]),
      providers: ref([]),
      aiRoutes: ref([]),
      isLoading: ref(false),
      sessionIssue: ref(null),
    }),
  };
});

type Json = Record<string, unknown>;

interface FakeServer {
  calls: Array<{ body?: unknown; method: string; path: string }>;
  /** true = 模拟真实 Controller：PUT 里的 env 被静默忽略。 */
  ignoreEnv: boolean;
  managers: Json[];
}

const MANAGERS = '/api/agentteams/managers';
const MANAGER_A = `${MANAGERS}/manager-a`;

function seedManager(overrides: Json = {}): Json {
  return {
    name: 'manager-a',
    phase: 'Running',
    state: 'Running',
    model: 'team-chat',
    modelProvider: 'apig-team',
    runtime: 'qwenpaw',
    image: 'registry.example.com/agentteams/manager:2.2.2',
    matrixUserID: '@manager-a:hs',
    roomID: '!dm-manager-a:hs',
    version: '2.2.2',
    message: 'ready',
    welcomeSent: true,
    soul: 'old soul',
    agents: 'rules',
    skills: ['old-skill'],
    mcpServers: [{ name: 'ctx7', url: 'http://mcp', transport: 'http' }],
    env: { A: '1' },
    config: { heartbeatInterval: '15m' },
    ...overrides,
  };
}

function createServer(managers: Json[] = [seedManager()]): FakeServer {
  return { calls: [], ignoreEnv: false, managers };
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function handle(
  server: FakeServer,
  method: string,
  path: string,
  body: Json | undefined,
): Response {
  if (path === '/api/auth/session') {
    return json({ authenticated: true, level: 3 });
  }
  if (path === '/api/agentteams/skills') {
    return json({ skills: [], total: 0 });
  }
  if (path === MANAGERS) {
    if (method === 'GET') return json(server.managers);
    const created = {
      phase: 'Pending',
      state: 'Running',
      welcomeSent: false,
      ...body,
    };
    server.managers.push(created);
    return json(created);
  }
  const sub = path.match(
    /^\/api\/agentteams\/managers\/([^/]+)\/(restart|logs)$/,
  );
  if (sub) {
    return sub[2] === 'restart' ? json({ success: true }) : json([]);
  }
  const managerName = path.match(/^\/api\/agentteams\/managers\/([^/]+)$/)?.[1];
  if (managerName) {
    const name = decodeURIComponent(managerName);
    const index = server.managers.findIndex((item) => item.name === name);
    if (index === -1) return json({ error: 'not found' }, 404);
    if (method === 'GET') return json(server.managers[index]);
    if (method === 'DELETE') {
      server.managers.splice(index, 1);
      return json({ ok: true });
    }
    // PUT = merge-patch：出现的字段整体替换，没出现的保持不变。
    const patch = { ...body };
    if (server.ignoreEnv) delete patch.env;
    server.managers[index] = { ...server.managers[index], ...patch };
    return json(server.managers[index]);
  }
  return json({ error: `unexpected ${method} ${path}` }, 404);
}

const wrappers: Array<{ unmount: () => void }> = [];

function stubFetch(server: FakeServer) {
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
      const body: Json | undefined =
        typeof raw === 'string' && raw ? JSON.parse(raw) : undefined;
      server.calls.push({ body, method, path });
      return handle(server, method, path, body);
    }),
  );
}

async function mountWithQuery(component: Component) {
  wrappers.push(
    mount(component, {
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

async function render(server: FakeServer, userLevel = 3) {
  useAgentTeamsStore.setState({ userLevel, isConnected: true });
  stubFetch(server);
  await mountWithQuery(ManagersSection);
}

/** 直接挂抽屉（页面在会话级别 < 3 时没有列表，进不到抽屉）。 */
async function renderDrawer(server: FakeServer, userLevel: number) {
  stubFetch(server);
  const onEdit = vi.fn();
  await mountWithQuery({
    components: { ManagerDrawer },
    setup: () => ({ manager: stored(server, 'manager-a'), onEdit, userLevel }),
    template: `
      <ManagerDrawer
        :manager="manager"
        :model-options="[]"
        :user-level="userLevel"
        @edit="onEdit"
      />
    `,
  });
  await vi.waitFor(() => expect(reads(server, MANAGER_A)).toBe(1));
  await settle();
  return { onEdit };
}

function writes(server: FakeServer) {
  return server.calls.filter((call) => call.method !== 'GET');
}

function reads(server: FakeServer, path: string): number {
  return server.calls.filter(
    (call) => call.method === 'GET' && call.path === path,
  ).length;
}

/** 最后一次写请求之后，列表与单个详情都重新读过。 */
function rereadAfterLastWrite(server: FakeServer, name = 'manager-a') {
  const last = server.calls.findLastIndex((call) => call.method !== 'GET');
  const after = server.calls.slice(last + 1).filter((c) => c.method === 'GET');
  return {
    detail: after.some((call) => call.path === `${MANAGERS}/${name}`),
    list: after.some((call) => call.path === MANAGERS),
  };
}

function stored(server: FakeServer, name: string): Json {
  const found = server.managers.find((item) => item.name === name);
  if (!found) throw new Error(`假服务端里没有 ${name}`);
  return found;
}

/** 按可访问名找按钮：有 aria-label 用 aria-label，否则用文字。 */
function findButton(name: string): HTMLButtonElement | undefined {
  return queryAll<HTMLButtonElement>('button').find(
    (el) => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name,
  );
}

function button(name: string): HTMLButtonElement {
  const found = findButton(name);
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

async function click(name: string) {
  userClick(button(name));
  await settle();
}

function hasTitle(text: string): boolean {
  return queryAll('h2').some((el) => el.textContent?.trim() === text);
}

function hasText(text: string): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
}

function field(label: string) {
  return must<HTMLInputElement | HTMLTextAreaElement>(
    `[aria-label="${label}"]`,
  );
}

async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  typeInto(el, value);
  await settle(0);
}

/** 列表里的一张 Manager 卡片。 */
function listCard(name: string): HTMLElement | null {
  return (
    query(`button[aria-label="编辑 ${name}"]`)?.closest<HTMLElement>(
      '.manager-card-enter',
    ) ?? null
  );
}

function drawer(): HTMLElement {
  return must('[data-testid="manager-drawer"]');
}

/** 抽屉里的配置卡摘要。 */
function summary(title: string): string {
  return (
    drawer()
      .querySelector(`button[aria-label="${title}"] span[title]`)
      ?.textContent?.trim() ?? ''
  );
}

/** 抽屉状态卡里某一行的值。 */
function statusRow(label: string): string {
  const row = [
    ...drawer().querySelectorAll('section[aria-label="状态"] > div'),
  ].find((el) => el.firstElementChild?.textContent?.trim() === label);
  return row?.lastElementChild?.textContent?.trim() ?? '';
}

async function openDrawer(server: FakeServer, name = 'manager-a') {
  const before = reads(server, `${MANAGERS}/${name}`);
  const view = [...(listCard(name)?.querySelectorAll('button') ?? [])].find(
    (el) => el.textContent?.trim() === '详情',
  );
  if (!view) throw new Error(`找不到 ${name} 的「详情」按钮`);
  userClick(view);
  await vi.waitFor(() =>
    expect(query('[data-testid="manager-drawer"]')).toBeTruthy(),
  );
  // 抽屉打开即重读单个 Manager，等读完再操作。
  await vi.waitFor(() =>
    expect(reads(server, `${MANAGERS}/${name}`)).toBe(before + 1),
  );
  await settle();
}

async function openConfig(title: string, dialogTitle: string) {
  userClick(must(`button[aria-label="${title}"]`));
  await vi.waitFor(() => expect(hasTitle(dialogTitle)).toBe(true));
  await settle();
}

async function choose(trigger: HTMLElement, value: string) {
  userClick(trigger);
  await settle();
  userClick(must(`[role="option"][data-value="${value}"]`));
  await settle();
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
  __resetManagerDetailCacheForTests();
});

describe('ManagersSection 保存后实际生效', { timeout: 20_000 }, () => {
  it('创建：POST 发出后列表重新读取，新卡片出现，弹窗关闭', async () => {
    const server = createServer([]);
    await render(server);
    expect(hasText('暂无 Manager')).toBe(true);
    expect(listCard('manager-b')).toBeNull();

    await click('创建第一个 Manager');
    expect(hasTitle('创建 Manager')).toBe(true);
    expect(button('创建').disabled).toBe(true);
    await type(
      must<HTMLInputElement>('input[placeholder="manager-name"]'),
      'manager-b',
    );
    await type(field('请求模型别名'), 'team-chat');
    await choose(must('[role="dialog"] button[role="combobox"]'), 'qwenpaw');
    await type(
      must<HTMLInputElement>('input[placeholder="容器镜像地址（可选）"]'),
      'registry/manager:1',
    );
    const listReads = reads(server, MANAGERS);
    await click('创建');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'POST',
          path: MANAGERS,
          body: {
            name: 'manager-b',
            model: 'team-chat',
            runtime: 'qwenpaw',
            image: 'registry/manager:1',
          },
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(reads(server, MANAGERS)).toBeGreaterThan(listReads);
      expect(listCard('manager-b')).not.toBeNull();
      expect(hasTitle('创建 Manager')).toBe(false);
    });
    expect(listCard('manager-b')?.textContent).toContain('team-chat');
    expect(listCard('manager-b')?.textContent).toContain('QwenPaw');
    expect(hasText('暂无 Manager')).toBe(false);
    // 原版的创建入口只在空态里，列表非空后页面上没有创建按钮。
    expect(findButton('创建第一个 Manager')).toBeUndefined();
  });

  it('编辑：PUT 发出后列表重新读取，卡片、抽屉和再次打开的弹窗都是新值', async () => {
    const server = createServer();
    await render(server);
    expect(listCard('manager-a')?.textContent).toContain('team-chat');

    await click('编辑 manager-a');
    expect(hasTitle('编辑 Manager - manager-a')).toBe(true);
    expect(field('Provider').value).toBe('apig-team');
    await type(field('请求模型别名'), 'team-chat-v3');
    await type(
      must<HTMLInputElement>('input[placeholder="容器镜像地址"]'),
      'registry/manager:3',
    );
    const listReads = reads(server, MANAGERS);
    await click('更新');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'PUT',
          path: MANAGER_A,
          body: {
            model: 'team-chat-v3',
            runtime: 'qwenpaw',
            image: 'registry/manager:3',
          },
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(reads(server, MANAGERS)).toBeGreaterThan(listReads);
      expect(hasTitle('编辑 Manager - manager-a')).toBe(false);
      expect(listCard('manager-a')?.textContent).toContain('team-chat-v3');
    });
    // 没改的字段原样保留。
    expect(stored(server, 'manager-a').modelProvider).toBe('apig-team');
    expect(stored(server, 'manager-a').soul).toBe('old soul');

    await openDrawer(server);
    expect(statusRow('镜像')).toBe('registry/manager:3');
    expect(summary('模型配置')).toBe('team-chat-v3 · apig-team');

    // 抽屉里的「编辑」= 关抽屉 + 打开列表页的编辑弹窗，表单是新值。
    await click('编辑');
    expect(query('[data-testid="manager-drawer"]')).toBeNull();
    expect(hasTitle('编辑 Manager - manager-a')).toBe(true);
    expect(field('请求模型别名').value).toBe('team-chat-v3');
    expect(
      must<HTMLInputElement>('input[placeholder="容器镜像地址"]').value,
    ).toBe('registry/manager:3');
  });

  it('改模型：PUT 只带 model，详情与列表重新读取，摘要、卡片和再次打开的弹窗都是新值', async () => {
    const server = createServer();
    await render(server);
    await openDrawer(server);
    expect(summary('模型配置')).toBe('team-chat · apig-team');

    await openConfig('模型配置', '编辑模型 - manager-a');
    expect(button('保存').disabled).toBe(true);
    await type(field('请求模型别名'), 'team-chat-v2');
    await click('保存');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        { method: 'PUT', path: MANAGER_A, body: { model: 'team-chat-v2' } },
      ]),
    );
    await vi.waitFor(() => {
      expect(rereadAfterLastWrite(server)).toEqual({
        detail: true,
        list: true,
      });
      expect(hasTitle('编辑模型 - manager-a')).toBe(false);
      expect(summary('模型配置')).toBe('team-chat-v2 · apig-team');
      expect(listCard('manager-a')?.textContent).toContain('team-chat-v2');
    });

    await openConfig('模型配置', '编辑模型 - manager-a');
    expect(field('请求模型别名').value).toBe('team-chat-v2');
    expect(field('Provider').value).toBe('apig-team');
    expect(button('保存').disabled).toBe(true);
  });

  it('改模型并手改 Provider：PUT 同时带 model 与 modelProvider', async () => {
    const server = createServer();
    await render(server);
    await openDrawer(server);

    await openConfig('模型配置', '编辑模型 - manager-a');
    await type(field('Provider'), 'apig-other');
    await type(field('请求模型别名'), 'team-chat-v2');
    await click('保存');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'PUT',
          path: MANAGER_A,
          body: { model: 'team-chat-v2', modelProvider: 'apig-other' },
        },
      ]),
    );
    await vi.waitFor(() =>
      expect(summary('模型配置')).toBe('team-chat-v2 · apig-other'),
    );
  });

  it('Env：PUT 整表替换，回读一致 → 不提示未生效，再次打开的弹窗是新值', async () => {
    const server = createServer();
    await render(server);
    await openDrawer(server);
    expect(summary('Env')).toBe('1 项');

    await openConfig('Env', 'Env 配置 - manager-a');
    expect(field('变量值 1').value).toBe('1');
    await type(field('变量值 1'), '2');
    await click('添加环境变量');
    await type(field('变量名 2'), 'B');
    await type(field('变量值 2'), 'x');
    await click('保存');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        { method: 'PUT', path: MANAGER_A, body: { env: { A: '2', B: 'x' } } },
      ]),
    );
    await vi.waitFor(() => {
      expect(rereadAfterLastWrite(server)).toEqual({
        detail: true,
        list: true,
      });
      expect(hasTitle('Env 配置 - manager-a')).toBe(false);
      expect(summary('Env')).toBe('2 项');
    });
    expect(drawer().querySelector('[role="status"]')).toBeNull();

    await openConfig('Env', 'Env 配置 - manager-a');
    expect(field('变量值 1').value).toBe('2');
    expect(field('变量名 2').value).toBe('B');
    expect(field('变量值 2').value).toBe('x');
  });

  it('Env：服务端忽略 env（真实 Controller 现状）→ 明示未生效，再次打开仍是旧值', async () => {
    const server = createServer();
    server.ignoreEnv = true;
    await render(server);
    await openDrawer(server);

    await openConfig('Env', 'Env 配置 - manager-a');
    await type(field('变量值 1'), '2');
    await click('保存');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        { method: 'PUT', path: MANAGER_A, body: { env: { A: '2' } } },
      ]),
    );
    await vi.waitFor(() =>
      expect(
        drawer().querySelector('[role="status"]')?.textContent?.trim(),
      ).toBe('Env 未生效：Controller 的 Manager 更新接口尚无 env 字段'),
    );
    expect(summary('Env')).toBe('1 项');

    await openConfig('Env', 'Env 配置 - manager-a');
    expect(field('变量值 1').value).toBe('1');
  });

  it('MCP：PUT 整表替换，摘要和再次打开的弹窗都是新值', async () => {
    const server = createServer();
    await render(server);
    await openDrawer(server);
    expect(summary('MCP Servers')).toBe('ctx7');

    await openConfig('MCP Servers', 'MCP Servers 配置 - manager-a');
    await click('添加');
    await type(field('MCP name 2'), 'docs');
    await type(field('MCP url 2'), 'http://docs-mcp');
    await click('保存');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'PUT',
          path: MANAGER_A,
          body: {
            mcpServers: [
              { name: 'ctx7', url: 'http://mcp', transport: 'http' },
              { name: 'docs', url: 'http://docs-mcp' },
            ],
          },
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(rereadAfterLastWrite(server)).toEqual({
        detail: true,
        list: true,
      });
      expect(hasTitle('MCP Servers 配置 - manager-a')).toBe(false);
      expect(summary('MCP Servers')).toBe('ctx7、docs');
    });

    await openConfig('MCP Servers', 'MCP Servers 配置 - manager-a');
    expect(field('MCP name 2').value).toBe('docs');
    expect(field('MCP url 2').value).toBe('http://docs-mcp');
    expect(field('MCP transport 1').value).toBe('http');
  });

  it('Skills：PUT 整表替换，摘要和再次打开的弹窗都是新值', async () => {
    const server = createServer();
    await render(server);
    await openDrawer(server);
    expect(summary('Skills')).toBe('old-skill');

    await openConfig('Skills', 'Skills 配置 - manager-a');
    expect(findButton('保存（无改动）')).toBeTruthy();
    await type(field('添加技能名'), 'new-skill');
    await click('添加');
    await click('保存');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'PUT',
          path: MANAGER_A,
          body: { skills: ['old-skill', 'new-skill'] },
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(rereadAfterLastWrite(server)).toEqual({
        detail: true,
        list: true,
      });
      expect(hasTitle('Skills 配置 - manager-a')).toBe(false);
      expect(summary('Skills')).toBe('old-skill、new-skill');
    });

    await openConfig('Skills', 'Skills 配置 - manager-a');
    expect(findButton('移除技能 old-skill')).toBeTruthy();
    expect(findButton('移除技能 new-skill')).toBeTruthy();
    expect(findButton('保存（无改动）')).toBeTruthy();
  });

  it('文档：确认后 PUT 只带该文档，摘要和再次打开的弹窗都是新值', async () => {
    const server = createServer();
    await render(server);
    await openDrawer(server);
    expect(summary('SOUL.md')).toBe('8 字符');
    expect(summary('AGENTS.md')).toBe('5 字符');

    await openConfig('SOUL.md', '编辑 SOUL.md');
    expect(field('SOUL.md 内容').value).toBe('old soul');
    await type(field('SOUL.md 内容'), 'a brand new soul');
    await click('保存');
    expect(writes(server)).toEqual([]);
    expect(hasTitle('确认覆盖 SOUL.md？')).toBe(true);
    await click('确认保存');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        { method: 'PUT', path: MANAGER_A, body: { soul: 'a brand new soul' } },
      ]),
    );
    await vi.waitFor(() => {
      expect(rereadAfterLastWrite(server)).toEqual({
        detail: true,
        list: true,
      });
      expect(hasTitle('编辑 SOUL.md')).toBe(false);
      expect(summary('SOUL.md')).toBe('16 字符');
    });
    expect(summary('AGENTS.md')).toBe('5 字符');
    expect(drawer().querySelector('[role="status"]')).toBeNull();

    await openConfig('SOUL.md', '编辑 SOUL.md');
    expect(field('SOUL.md 内容').value).toBe('a brand new soul');
    expect(button('保存').disabled).toBe(true);
    await click('取消');

    await openConfig('AGENTS.md', '编辑 AGENTS.md');
    await type(field('AGENTS.md 内容'), 'new rules');
    await click('保存');
    await click('确认保存');
    await vi.waitFor(() =>
      expect(writes(server).at(-1)).toEqual({
        method: 'PUT',
        path: MANAGER_A,
        body: { agents: 'new rules' },
      }),
    );
    await vi.waitFor(() => expect(summary('AGENTS.md')).toBe('9 字符'));
  });

  it('Manager 配置：PUT 整对象替换，回读后输入框是新值、保存按钮回到禁用', async () => {
    const server = createServer();
    await render(server);
    await openDrawer(server);
    const heartbeat = () => must<HTMLInputElement>('#manager-config-heartbeat');
    expect(heartbeat().value).toBe('15m');
    expect(button('保存配置').disabled).toBe(true);

    await type(heartbeat(), '30m');
    await type(must<HTMLInputElement>('#manager-config-channel'), 'ops-room');
    expect(button('保存配置').disabled).toBe(false);
    await click('保存配置');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'PUT',
          path: MANAGER_A,
          body: {
            config: {
              heartbeatInterval: '30m',
              workerIdleTimeout: '',
              notifyChannel: 'ops-room',
            },
          },
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(rereadAfterLastWrite(server)).toEqual({
        detail: true,
        list: true,
      });
      expect(button('保存配置').disabled).toBe(true);
    });
    expect(heartbeat().value).toBe('30m');
    expect(must<HTMLInputElement>('#manager-config-channel').value).toBe(
      'ops-room',
    );
    expect(drawer().querySelector('[role="status"]')).toBeNull();
  });

  it('休眠 / 重启：PUT state 后回读，按钮变「唤醒」；重启确认后 POST restart', async () => {
    const server = createServer();
    await render(server);
    await openDrawer(server);
    expect(statusRow('State')).toBe('Running');

    await click('休眠');
    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        { method: 'PUT', path: MANAGER_A, body: { state: 'Sleeping' } },
      ]),
    );
    await vi.waitFor(() => {
      expect(findButton('唤醒')).toBeTruthy();
      expect(statusRow('State')).toBe('Sleeping');
    });

    await click('重启');
    expect(hasTitle('重启 Manager manager-a？')).toBe(true);
    expect(writes(server)).toHaveLength(1);
    userClick(
      must<HTMLButtonElement>('[role="alertdialog"] button:last-of-type'),
    );
    await vi.waitFor(() =>
      expect(writes(server).at(-1)).toEqual({
        method: 'POST',
        path: `${MANAGER_A}/restart`,
        body: undefined,
      }),
    );
    await vi.waitFor(() =>
      expect(rereadAfterLastWrite(server)).toEqual({
        detail: true,
        list: true,
      }),
    );
  });

  it('升级到 QwenPaw：确认后 PUT runtime，列表重新读取，升级入口消失', async () => {
    const server = createServer([seedManager({ runtime: 'copaw' })]);
    await render(server);

    await click('升级 manager-a 到 QwenPaw');
    expect(hasTitle('升级到 QwenPaw')).toBe(true);
    expect(writes(server)).toEqual([]);
    await click('确认升级');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        { method: 'PUT', path: MANAGER_A, body: { runtime: 'qwenpaw' } },
      ]),
    );
    await vi.waitFor(() => {
      expect(findButton('升级 manager-a 到 QwenPaw')).toBeUndefined();
      expect(hasTitle('升级到 QwenPaw')).toBe(false);
    });
    expect(listCard('manager-a')?.textContent).toContain('QwenPaw');
  });

  it('删除：确认后 DELETE 发出，列表重新读取，卡片消失回到空态', async () => {
    const server = createServer();
    await render(server);

    await click('删除 manager-a');
    expect(hasTitle('确认删除')).toBe(true);
    expect(must('[role="alertdialog"]').textContent).toContain(
      '确定要删除Manager "manager-a"',
    );
    expect(writes(server)).toEqual([]);
    await click('删除');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        { method: 'DELETE', path: MANAGER_A, body: undefined },
      ]),
    );
    await vi.waitFor(() => {
      expect(listCard('manager-a')).toBeNull();
      expect(hasText('暂无 Manager')).toBe(true);
    });
    expect(hasTitle('确认删除')).toBe(false);
  });

  it('删除：取消不发请求', async () => {
    const server = createServer();
    await render(server);

    await click('删除 manager-a');
    await click('取消');

    expect(hasTitle('确认删除')).toBe(false);
    expect(writes(server)).toEqual([]);
    expect(listCard('manager-a')).not.toBeNull();
  });
});

describe('ManagersSection 只读 / 低等级账号门控', { timeout: 20_000 }, () => {
  it.each([
    [2, 'operator'],
    [1, 'viewer'],
  ])(
    '会话级别 %i（%s）：不请求 Manager 列表（useManagers 不启用），页面是空态',
    async (userLevel) => {
      const server = createServer();
      await render(server, userLevel);

      expect(server.calls.some((call) => call.path === MANAGERS)).toBe(false);
      expect(listCard('manager-a')).toBeNull();
      expect(hasText('暂无 Manager')).toBe(true);
      expect(must('h1').textContent?.trim()).toBe('Managers');
      expect(button('导出 JSON').disabled).toBe(true);
      // 原版没有按级别隐藏创建入口，保持不改。
      expect(findButton('创建第一个 Manager')).toBeTruthy();
      expect(writes(server)).toEqual([]);
    },
  );

  it.each([
    [2, 'operator'],
    [1, 'viewer'],
  ])(
    '抽屉 userLevel %i（%s）：只读提示，无休眠 / 重启 / 日志 / 保存配置，六张配置卡禁用且点了不开弹窗，配置输入禁用',
    async (userLevel) => {
      const server = createServer();
      const { onEdit } = await renderDrawer(server, userLevel);

      expect(drawer().textContent).toContain(
        '只读：编辑 Manager 配置需要 L1 管理员权限（Controller 管理员 token）。',
      );
      expect(drawer().textContent).toContain('当前会话仅可查看状态与摘要。');
      for (const name of ['休眠', '唤醒', '重启', '刷新日志', '保存配置']) {
        expect(findButton(name)).toBeUndefined();
      }
      expect(
        drawer().querySelector('section[aria-label="容器日志"]'),
      ).toBeNull();

      // 摘要仍可见。
      expect(summary('模型配置')).toBe('team-chat · apig-team');
      expect(summary('SOUL.md')).toBe('8 字符');
      expect(summary('Skills')).toBe('old-skill');
      expect(summary('MCP Servers')).toBe('ctx7');
      expect(summary('Env')).toBe('1 项');

      for (const title of [
        '模型配置',
        'SOUL.md',
        'AGENTS.md',
        'Skills',
        'MCP Servers',
        'Env',
      ]) {
        expect(button(title).disabled).toBe(true);
        button(title).click();
      }
      await settle();
      for (const title of [
        '编辑模型 - manager-a',
        '编辑 SOUL.md',
        '编辑 AGENTS.md',
        'Skills 配置 - manager-a',
        'MCP Servers 配置 - manager-a',
        'Env 配置 - manager-a',
      ]) {
        expect(hasTitle(title)).toBe(false);
      }

      for (const id of [
        'manager-config-heartbeat',
        'manager-config-idle',
        'manager-config-channel',
      ]) {
        expect(must<HTMLInputElement>(`#${id}`).disabled).toBe(true);
      }

      // 原版的「编辑」「私聊」入口不看级别（传了 onEdit / 有 MXID 就显示），保持不改。
      expect(findButton('私聊')).toBeTruthy();
      await click('编辑');
      expect(onEdit).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'manager-a' }),
      );
      expect(writes(server)).toEqual([]);
      expect(server.calls.some((call) => call.path.endsWith('/logs'))).toBe(
        false,
      );
    },
  );

  it('抽屉 userLevel 3：无只读提示，写入口齐全', async () => {
    const server = createServer();
    await renderDrawer(server, 3);

    expect(drawer().textContent).not.toContain('只读：');
    for (const name of ['休眠', '重启', '刷新日志', '保存配置']) {
      expect(findButton(name)).toBeTruthy();
    }
    for (const title of [
      '模型配置',
      'SOUL.md',
      'AGENTS.md',
      'Skills',
      'MCP Servers',
      'Env',
    ]) {
      expect(button(title).disabled).toBe(false);
    }
    expect(must<HTMLInputElement>('#manager-config-heartbeat').disabled).toBe(
      false,
    );
  });
});
