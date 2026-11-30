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
import { toast } from '@/core/toast';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkersSection from './workers-section.vue';

// 转写新增的两组用例（原版没有）：
// 1. 保存后实际生效：真实 hooks + 一个有状态的假服务端（只替换 fetch），断言
//    写请求发出 → 重新读取 → 列表显示新值、再次打开弹窗也是新值。
// 2. 只读 / 低等级账号门控：列表页自身不按等级禁用任何入口（同原版），
//    假服务端按 Controller 的等级矩阵回 403，断言「点得动、被拒、页面不变」。
// 模型候选目录（use-model-selection）与保存链路无关，用假 hook 给固定候选。
// 详情面板不在本批范围，换成只暴露入参的替身。

vi.mock('@/hooks/use-model-selection', async () => {
  const { ref } = await import('vue');
  const bound = (alias: string, providerName: string) => ({
    alias,
    kind: 'configured',
    binding: {
      requestModelAlias: alias,
      routeName: `route-${alias}`,
      providerName,
      targetModel: `target-${alias}`,
      available: true,
    },
  });
  return {
    useModelSelection: () => ({
      options: ref([
        bound('team-chat', 'provider-a'),
        bound('alias-b', 'provider-b'),
      ]),
      providers: ref([]),
      aiRoutes: ref([]),
      isLoading: ref(false),
      sessionIssue: ref(null),
    }),
  };
});

vi.mock('./workers/worker-detail-panel.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
      inheritAttrs: false,
      props: {
        userLevel: { type: Number, required: true },
        worker: { type: Object, required: true },
      },
      setup(props) {
        return () =>
          h(
            'output',
            { 'data-testid': 'panel' },
            `${(props.worker as { name: string }).name}:L${props.userLevel}`,
          );
      },
    }),
  };
});

type Json = Record<string, unknown>;

interface FakeServer {
  calls: Array<{ body?: unknown; method: string; path: string }>;
  /** DELETE 已受理、Controller 还没清完的 Worker（仍在列表里）。 */
  deleting: Set<string>;
  /** DELETE 直接失败时的回包。 */
  deleteFailure: null | { body: Json; status: number };
  /** 为 true 时 DELETE 只受理、不立刻移除（等 settleDeletes）。 */
  holdDeletes: boolean;
  /** 会话等级：1 只读；2 另可唤醒 / 休眠 / 就绪 / 重启；3 全部。 */
  level: number;
  workers: Json[];
}

function createServer(level = 3): FakeServer {
  return {
    calls: [],
    deleting: new Set(),
    deleteFailure: null,
    holdDeletes: false,
    level,
    workers: [
      {
        name: 'worker-a',
        phase: 'Running',
        state: 'Running',
        runtime: 'qwenpaw',
        model: 'team-chat',
        modelProvider: 'provider-a',
        image: 'img:1',
        containerManaged: true,
        containerState: 'running',
        matrixUserID: '@worker-a:test',
        roomID: '!a:test',
        message: '',
        team: 'team-alpha',
        role: 'worker',
        agents: 'agent-x',
        skills: [],
        mcpServers: [],
        envEditable: true,
        env: { KEEP: '1' },
      },
      {
        name: 'worker-b',
        phase: 'Sleeping',
        state: 'Sleeping',
        runtime: 'openclaw',
        model: '',
        image: '',
        containerManaged: true,
        containerState: 'exited',
        matrixUserID: '@worker-b:test',
        roomID: '!b:test',
        message: '',
        team: '',
        role: '',
        agents: '',
        skills: [],
        mcpServers: [],
        envEditable: true,
        env: {},
      },
      {
        name: 'worker-c',
        phase: 'Running',
        state: 'Running',
        runtime: 'copaw',
        model: '',
        image: '',
        containerManaged: true,
        containerState: 'running',
        matrixUserID: '@worker-c:test',
        roomID: '!c:test',
        message: '',
        team: '',
        role: '',
        agents: '',
        skills: [],
        mcpServers: [],
        envEditable: true,
        env: {},
      },
    ],
  };
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

const forbidden = () => json({ error: 'forbidden' }, 403);

/** 非 3 级读 Worker：env 被去掉、envEditable=false（同 Controller）。 */
function project(server: FakeServer, worker: Json): Json {
  if (server.level >= 3) return worker;
  const { env: _env, ...rest } = worker;
  return { ...rest, envEditable: false };
}

function handle(
  server: FakeServer,
  method: string,
  path: string,
  body: Json | undefined,
): Response {
  if (path === '/api/auth/session') {
    return json({ authenticated: true, level: server.level });
  }
  if (path === '/api/agentteams/agentspecs/nacos/list') {
    return json({ items: [] });
  }
  if (path === '/api/agentteams/workers') {
    if (method === 'GET') {
      return json(server.workers.map((worker) => project(server, worker)));
    }
    if (server.level < 3) return forbidden();
    const created = {
      phase: 'Pending',
      state: 'Pending',
      containerManaged: true,
      containerState: '',
      matrixUserID: `@${String(body?.name)}:test`,
      roomID: `!${String(body?.name)}:test`,
      message: '',
      team: '',
      role: '',
      image: '',
      model: '',
      envEditable: true,
      ...body,
    };
    server.workers.push(created);
    return json(created);
  }
  const action = path.match(
    /^\/api\/agentteams\/workers\/([^/]+)\/(wake|sleep|ensure-ready|restart|skills)$/,
  );
  if (action) {
    const name = decodeURIComponent(action[1] ?? '');
    const worker = server.workers.find((item) => item.name === name);
    if (!worker) return json({ error: 'not found' }, 404);
    if (action[2] === 'skills') return json({ skills: worker.skills ?? [] });
    if (server.level < 2) return forbidden();
    if (action[2] === 'restart') return json({ success: true, note: '' });
    const phase = action[2] === 'sleep' ? 'Sleeping' : 'Running';
    worker.phase = phase;
    worker.state = phase;
    return json({ name, phase });
  }
  const workerName = path.match(/^\/api\/agentteams\/workers\/([^/]+)$/)?.[1];
  if (workerName) {
    const name = decodeURIComponent(workerName);
    const index = server.workers.findIndex((item) => item.name === name);
    const current = server.workers[index];
    if (!current) return json({ error: 'not found' }, 404);
    if (method === 'GET') return json(project(server, current));
    if (server.level < 3) return forbidden();
    if (method === 'DELETE') {
      if (server.deleteFailure) {
        return json(server.deleteFailure.body, server.deleteFailure.status);
      }
      if (server.holdDeletes) server.deleting.add(name);
      else server.workers.splice(index, 1);
      return json({ ok: true });
    }
    // PUT = merge-patch：出现的字段整体替换，没出现的保持不变。
    server.workers[index] = { ...current, ...body };
    return json(server.workers[index]);
  }
  return json({ error: `unexpected ${method} ${path}` }, 404);
}

/** Controller 清完删除中的 Worker。 */
function settleDeletes(server: FakeServer) {
  server.workers = server.workers.filter(
    (worker) => !server.deleting.has(String(worker.name)),
  );
  server.deleting.clear();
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

async function render(server: FakeServer, view: 'card' | 'table' = 'table') {
  localStorage.setItem('agentteams:workers-view-mode', view);
  useAgentTeamsStore.setState({ userLevel: server.level, isConnected: true });
  stubFetch(server);
  await mountWithQuery(WorkersSection);
  await vi.waitFor(() =>
    expect(must('h1').textContent?.trim()).toBe(
      `Agent · ${server.workers.length}`,
    ),
  );
}

function writes(server: FakeServer) {
  return server.calls.filter((call) => call.method !== 'GET');
}

function stored(server: FakeServer, name: string): Json {
  const found = server.workers.find((item) => item.name === name);
  if (!found) throw new Error(`假服务端里没有 ${name}`);
  return found;
}

/** 按可访问名找按钮：有 aria-label 用 aria-label，否则用文字。 */
function findButton(
  name: string,
  root: ParentNode = document,
): HTMLButtonElement | undefined {
  return [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (el) => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name,
  );
}

function button(name: string, root: ParentNode = document): HTMLButtonElement {
  const found = findButton(name, root);
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

async function click(name: string, root: ParentNode = document) {
  userClick(button(name, root));
  await settle();
}

/** 标题为 title 的弹窗（Dialog / AlertDialog）。 */
function findDialog(title: string): HTMLElement | undefined {
  return queryAll('[role="dialog"], [role="alertdialog"]').find((el) =>
    [...el.querySelectorAll('h2')].some(
      (heading) => heading.textContent?.trim() === title,
    ),
  );
}

function dialog(title: string): HTMLElement {
  const found = findDialog(title);
  if (!found) throw new Error(`找不到弹窗：${title}`);
  return found;
}

function field<T extends HTMLElement = HTMLInputElement>(
  root: ParentNode,
  selector: string,
): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`找不到元素：${selector}`);
  return found;
}

function row(name: string): HTMLTableRowElement | undefined {
  return queryAll<HTMLTableRowElement>('tr').find((item) =>
    Boolean(item.querySelector(`button[aria-label="查看 ${name} 详情"]`)),
  );
}

function mustRow(name: string): HTMLTableRowElement {
  const found = row(name);
  if (!found) throw new Error(`表格里没有 ${name}`);
  return found;
}

function menuItems(): HTMLElement[] {
  return queryAll('[role="menuitem"]');
}

async function openMenu(trigger: string) {
  await click(trigger);
}

async function menu(trigger: string, label: string) {
  await openMenu(trigger);
  const item = menuItems().find((el) => el.textContent?.trim() === label);
  if (!item) throw new Error(`找不到菜单项：${label}`);
  userClick(item);
  await settle();
}

async function choose(trigger: HTMLElement, value: string) {
  userClick(trigger);
  await settle();
  userClick(must(`[role="option"][data-value="${value}"]`));
  await settle();
}

async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  typeInto(el, value);
  await settle(0);
}

/** Provider / Model 候选：focus 输入框后在候选项上 mouseDown。 */
async function pick(input: HTMLElement, name: string) {
  input.dispatchEvent(new FocusEvent('focus'));
  await settle(0);
  const option = [
    ...(input.parentElement?.querySelectorAll('[role="option"]') ?? []),
  ].find((item) => item.textContent?.trim() === name);
  if (!option) throw new Error(`找不到候选：${name}`);
  option.dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
  );
  await settle(0);
}

async function openEdit(name: string): Promise<HTMLElement> {
  await menu(`${name} 更多操作`, '编辑');
  await vi.waitFor(() =>
    expect(findDialog(`编辑 Worker - ${name}`)).toBeTruthy(),
  );
  await settle();
  return dialog(`编辑 Worker - ${name}`);
}

const IMAGE = 'input[placeholder="容器镜像地址（可选）"]';
const AGENTS = 'input[placeholder="agent1, agent2"]';
const PROVIDER = 'input[aria-label="Provider"]';
const MODEL = 'input[aria-label="请求模型别名"]';

function toastTexts(kind: 'error' | 'info' | 'success' | 'warning'): string[] {
  return vi.mocked(toast[kind]).mock.calls.map((call) => String(call[0]));
}

beforeEach(() => {
  localStorage.clear();
  for (const kind of ['success', 'error', 'info', 'warning'] as const) {
    vi.spyOn(toast, kind).mockImplementation(() => 0);
  }
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('WorkersSection 保存后实际生效', { timeout: 20_000 }, () => {
  it('创建：POST 带表单值，列表重新读取出现新行，表单复位', async () => {
    const server = createServer();
    await render(server);
    expect(row('worker-new')).toBeUndefined();

    await click('创建 Agent');
    const form = dialog('创建 Worker');
    await type(field(form, 'input[placeholder="worker-name"]'), 'worker-new');
    await choose(
      field(form, 'button[role="combobox"][data-slot="select-trigger"]'),
      'qwenpaw',
    );
    await pick(field(form, PROVIDER), 'provider-a');
    await pick(field(form, MODEL), 'team-chat');
    await type(field(form, IMAGE), 'img:new');
    await click('创建', form);

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'POST',
          path: '/api/agentteams/workers',
          body: {
            name: 'worker-new',
            runtime: 'qwenpaw',
            model: 'team-chat',
            modelProvider: 'provider-a',
            image: 'img:new',
          },
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(findDialog('创建 Worker')).toBeUndefined();
      expect(row('worker-new')).toBeTruthy();
    });
    expect(must('h1').textContent?.trim()).toBe('Agent · 4');
    expect(mustRow('worker-new').textContent).toContain('QwenPaw');
    expect(toastTexts('success')).toContain('Worker "worker-new" 创建成功');

    await click('创建 Agent');
    const reopened = dialog('创建 Worker');
    expect(field(reopened, 'input[placeholder="worker-name"]').value).toBe('');
    expect(field(reopened, IMAGE).value).toBe('');
    expect(field(reopened, MODEL).value).toBe('');
    expect(
      field<HTMLElement>(
        reopened,
        '[data-slot="select-value"]',
      ).textContent?.trim(),
    ).toBe('OpenClaw');
  });

  it('创建失败（名称冲突 409）：弹窗保持打开、输入保留，列表不变', async () => {
    const server = createServer();
    await render(server);
    const original = handle;
    // 只让这一条 POST 失败
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), 'http://localhost');
        const method = (init?.method ?? 'GET').toUpperCase();
        const path = url.pathname.replace(/\/+$/, '');
        const body =
          typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
        server.calls.push({ body, method, path });
        if (method === 'POST' && path === '/api/agentteams/workers') {
          return json({ error: 'worker already exists' }, 409);
        }
        return original(server, method, path, body);
      }),
    );

    await click('创建 Agent');
    const form = dialog('创建 Worker');
    await type(field(form, 'input[placeholder="worker-name"]'), 'worker-a');
    await click('创建', form);

    await vi.waitFor(() =>
      expect(
        toastTexts('error').some((text) =>
          text.startsWith('Worker "worker-a" 创建失败: '),
        ),
      ).toBe(true),
    );
    expect(findDialog('创建 Worker')).toBeTruthy();
    expect(field(form, 'input[placeholder="worker-name"]').value).toBe(
      'worker-a',
    );
    expect(must('h1').textContent?.trim()).toBe('Agent · 3');
  });

  it('编辑镜像与关联 Agents：先读详情再 PUT，未改的 env 不带；详情与再次打开的弹窗都是新值', async () => {
    const server = createServer();
    await render(server);
    const form = await openEdit('worker-a');
    expect(
      server.calls.filter(
        (call) =>
          call.method === 'GET' &&
          call.path === '/api/agentteams/workers/worker-a',
      ),
    ).toHaveLength(1);
    expect(field(form, IMAGE).value).toBe('img:1');
    expect(field(form, AGENTS).value).toBe('agent-x');

    await type(field(form, IMAGE), 'img:2');
    await type(field(form, AGENTS), 'agent-x, agent-y');
    await click('保存', form);

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'PUT',
          path: '/api/agentteams/workers/worker-a',
          body: {
            model: 'team-chat',
            runtime: 'qwenpaw',
            image: 'img:2',
            skills: [],
            agents: 'agent-x, agent-y',
            mcpServers: [],
          },
        },
      ]),
    );
    await vi.waitFor(() =>
      expect(findDialog('编辑 Worker - worker-a')).toBeUndefined(),
    );
    expect(toastTexts('success')).toContain('Worker "worker-a" 更新成功');
    // 没改的字段原样保留
    expect(stored(server, 'worker-a').env).toEqual({ KEEP: '1' });
    expect(stored(server, 'worker-a').modelProvider).toBe('provider-a');

    await click('查看 worker-a 详情');
    await vi.waitFor(() =>
      expect(findDialog('Worker 详情 - worker-a')).toBeTruthy(),
    );
    const detail = dialog('Worker 详情 - worker-a');
    expect(detail.textContent).toContain('img:2');
    expect(detail.textContent).toContain('agent-x, agent-y');
    await click('Close', detail);

    const reopened = await openEdit('worker-a');
    expect(field(reopened, IMAGE).value).toBe('img:2');
    expect(field(reopened, AGENTS).value).toBe('agent-x, agent-y');
  });

  it('什么都没改点保存：不发请求，弹窗关闭', async () => {
    const server = createServer();
    await render(server);
    const form = await openEdit('worker-a');
    await click('保存', form);

    await vi.waitFor(() =>
      expect(findDialog('编辑 Worker - worker-a')).toBeUndefined(),
    );
    expect(writes(server)).toEqual([]);
  });

  it('改模型：PUT 带 model 与 modelProvider，提示运行时何时加载；再次打开是新值', async () => {
    const server = createServer();
    await render(server);
    const form = await openEdit('worker-a');
    expect(field(form, PROVIDER).value).toBe('provider-a');
    expect(field(form, MODEL).value).toBe('team-chat');

    await pick(field(form, PROVIDER), 'provider-b');
    await pick(field(form, MODEL), 'alias-b');
    await click('保存', form);

    await vi.waitFor(() => expect(writes(server)).toHaveLength(1));
    const [write] = writes(server);
    expect(write?.method).toBe('PUT');
    expect(write?.path).toBe('/api/agentteams/workers/worker-a');
    expect(write?.body).toMatchObject({
      model: 'alias-b',
      modelProvider: 'provider-b',
    });
    expect(write?.body).not.toHaveProperty('env');
    await vi.waitFor(() =>
      expect(findDialog('编辑 Worker - worker-a')).toBeUndefined(),
    );
    expect(toastTexts('info')).toContain(
      '模型配置已保存。QwenPaw 会在约 5 秒的轮询周期内加载新模型。',
    );
    expect(stored(server, 'worker-a')).toMatchObject({
      model: 'alias-b',
      modelProvider: 'provider-b',
    });

    const reopened = await openEdit('worker-a');
    expect(field(reopened, PROVIDER).value).toBe('provider-b');
    expect(field(reopened, MODEL).value).toBe('alias-b');
  });

  it('改环境变量：PUT 带整份 env，提示容器重建；再次打开是新值', async () => {
    const server = createServer();
    await render(server);
    const form = await openEdit('worker-a');
    expect(field(form, 'input[aria-label="变量名 1"]').value).toBe('KEEP');
    expect(
      field<HTMLTextAreaElement>(form, 'textarea[aria-label="变量值 1"]').value,
    ).toBe('1');

    await type(
      field<HTMLTextAreaElement>(form, 'textarea[aria-label="变量值 1"]'),
      'v2',
    );
    await click('添加环境变量', form);
    await type(field(form, 'input[aria-label="变量名 2"]'), 'NEW_KEY');
    await type(
      field<HTMLTextAreaElement>(form, 'textarea[aria-label="变量值 2"]'),
      'x',
    );
    await click('保存', form);

    await vi.waitFor(() => expect(writes(server)).toHaveLength(1));
    const [write] = writes(server);
    expect(write?.method).toBe('PUT');
    expect(write?.path).toBe('/api/agentteams/workers/worker-a');
    expect(write?.body).toHaveProperty('env', { KEEP: 'v2', NEW_KEY: 'x' });
    // 其余字段按详情回读原样带回
    expect(write?.body).toMatchObject({
      model: 'team-chat',
      image: 'img:1',
      agents: 'agent-x',
    });
    await vi.waitFor(() =>
      expect(findDialog('编辑 Worker - worker-a')).toBeUndefined(),
    );
    expect(toastTexts('info')).toContain(
      '环境变量已保存；托管容器将重建，非托管 Worker 需手动更新进程环境。',
    );
    expect(stored(server, 'worker-a').env).toEqual({
      KEEP: 'v2',
      NEW_KEY: 'x',
    });

    const reopened = await openEdit('worker-a');
    expect(
      field<HTMLTextAreaElement>(reopened, 'textarea[aria-label="变量值 1"]')
        .value,
    ).toBe('v2');
    expect(field(reopened, 'input[aria-label="变量名 2"]').value).toBe(
      'NEW_KEY',
    );
    expect(
      field<HTMLTextAreaElement>(reopened, 'textarea[aria-label="变量值 2"]')
        .value,
    ).toBe('x');
  });

  it('删除环境变量：PUT 的 env 里不再有该键', async () => {
    const server = createServer();
    await render(server);
    const form = await openEdit('worker-a');
    await click('删除', form);
    await click('保存', form);

    await vi.waitFor(() => expect(writes(server)).toHaveLength(1));
    expect(writes(server)[0]?.body).toHaveProperty('env', {});
    await vi.waitFor(() => expect(stored(server, 'worker-a').env).toEqual({}));
  });

  it('升级到 QwenPaw：PUT 只带 runtime，行内运行时变成 QwenPaw', async () => {
    const server = createServer();
    await render(server);
    expect(mustRow('worker-c').textContent).toContain('CoPaw');

    await menu('worker-c 更多操作', '升级到 QwenPaw');
    const confirm = dialog('升级到 QwenPaw');
    expect(confirm.textContent).toContain(
      '将 Worker "worker-c" 的运行时从 CoPaw 改为',
    );
    expect(writes(server)).toEqual([]);
    await click('确认升级', confirm);

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'PUT',
          path: '/api/agentteams/workers/worker-c',
          body: { runtime: 'qwenpaw' },
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(mustRow('worker-c').textContent).toContain('QwenPaw');
      expect(findDialog('升级到 QwenPaw')).toBeUndefined();
    });
    expect(toastTexts('success')).toContain(
      '已将 Worker "worker-c" 的运行时改为 QwenPaw，Controller 将协调升级。',
    );
    // 升级后菜单里不再有升级入口
    await openMenu('worker-c 更多操作');
    expect(menuItems().map((el) => el.textContent?.trim())).not.toContain(
      '升级到 QwenPaw',
    );
  });

  it('行内休眠 / 唤醒：POST 发出，列表重新读取后阶段是新值', async () => {
    const server = createServer();
    await render(server);
    expect(mustRow('worker-a').textContent).toContain('运行中');
    expect(mustRow('worker-b').textContent).toContain('休眠中');

    await menu('worker-a 更多操作', '休眠');
    await vi.waitFor(() =>
      expect(mustRow('worker-a').textContent).toContain('休眠中'),
    );
    await menu('worker-b 更多操作', '唤醒');
    await vi.waitFor(() =>
      expect(mustRow('worker-b').textContent).toContain('运行中'),
    );

    expect(writes(server)).toEqual([
      {
        method: 'POST',
        path: '/api/agentteams/workers/worker-a/sleep',
        body: undefined,
      },
      {
        method: 'POST',
        path: '/api/agentteams/workers/worker-b/wake',
        body: undefined,
      },
    ]);
    expect(toastTexts('success')).toEqual(
      expect.arrayContaining([
        'Worker "worker-a" 已休眠',
        'Worker "worker-b" 已唤醒',
      ]),
    );
  });

  it('列表删除：确认后 DELETE 发出，等待期间行标「删除中」并锁定，Controller 清完后行消失', async () => {
    const server = createServer();
    server.holdDeletes = true;
    await render(server);

    await menu('worker-a 更多操作', '删除');
    const confirm = dialog('确认删除');
    expect(confirm.textContent).toContain('确定要删除Worker "worker-a"');
    expect(writes(server)).toEqual([]);
    await click('删除', confirm);

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'DELETE',
          path: '/api/agentteams/workers/worker-a',
          body: undefined,
        },
      ]),
    );
    // 已受理、仍在列表里：行锁定
    const pending = mustRow('worker-a');
    expect(pending.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      '删除中',
    );
    expect(button('选择', pending).disabled).toBe(true);
    expect(button('worker-a 更多操作', pending).disabled).toBe(true);
    expect(button('查看 worker-a 详情', pending).disabled).toBe(false);
    expect(toastTexts('success')).not.toContain('Worker "worker-a" 已删除');

    settleDeletes(server);
    await vi.waitFor(() => expect(row('worker-a')).toBeUndefined(), {
      timeout: 6000,
    });
    await vi.waitFor(() =>
      expect(toastTexts('success')).toContain('Worker "worker-a" 已删除'),
    );
    expect(must('h1').textContent?.trim()).toBe('Agent · 2');
    expect(query('[role="alert"]')).toBeNull();
  });

  it('删除失败（仍属于团队 409）：行解锁，错误条给出原因，可手动关闭', async () => {
    const server = createServer();
    server.deleteFailure = {
      status: 409,
      body: { error: 'worker worker-a is a member of team team-alpha' },
    };
    await render(server);

    await menu('worker-a 更多操作', '删除');
    await click('删除', dialog('确认删除'));

    await vi.waitFor(() => expect(query('[role="alert"]')).not.toBeNull());
    // 标题与原因紧挨着，中间没有空白
    expect(must('[role="alert"]').textContent).toContain(
      'Worker "worker-a" 删除失败：Worker "worker-a" 属于团队 "team-alpha"，请先在团队详情中将其移出后再删除',
    );
    expect(must('[role="alert"] span').textContent).toBe(
      'Worker "worker-a" 删除失败：',
    );
    const current = mustRow('worker-a');
    expect(current.querySelector('[role="status"]')).toBeNull();
    expect(button('worker-a 更多操作', current).disabled).toBe(false);
    expect(must('h1').textContent?.trim()).toBe('Agent · 3');

    await click('关闭错误提示');
    expect(query('[role="alert"]')).toBeNull();
  });

  it('批量休眠 / 唤醒：每个选中的 Worker 各发一条，选择清空，阶段是新值', async () => {
    const server = createServer();
    await render(server);
    await click('选择', mustRow('worker-a'));
    await click('选择', mustRow('worker-c'));
    expect(
      queryAll('span').some(
        (el) => el.textContent?.trim() === '已选择 2 个 Worker',
      ),
    ).toBe(true);

    await click('批量休眠');
    const confirm = dialog('确认批量操作');
    expect(confirm.textContent?.replaceAll(/\s+/g, ' ')).toContain(
      '确定要休眠 2 个 Worker 吗？',
    );
    expect(writes(server)).toEqual([]);
    await click('确认', confirm);

    await vi.waitFor(() =>
      expect(
        writes(server).map((call) => `${call.method} ${call.path}`),
      ).toEqual([
        'POST /api/agentteams/workers/worker-a/sleep',
        'POST /api/agentteams/workers/worker-c/sleep',
      ]),
    );
    expect(toastTexts('success')).toContain('已发送 2 个休眠指令');
    await vi.waitFor(() => {
      expect(mustRow('worker-a').textContent).toContain('休眠中');
      expect(mustRow('worker-c').textContent).toContain('休眠中');
    });
    // 选择已清空，底部批量条消失
    expect(findButton('取消选择', mustRow('worker-a'))).toBeUndefined();
    await vi.waitFor(() => expect(findButton('批量休眠')).toBeUndefined());

    await click('全选');
    await click('批量唤醒');
    await click('确认', dialog('确认批量操作'));
    await vi.waitFor(() =>
      expect(
        writes(server)
          .slice(2)
          .map((call) => `${call.method} ${call.path}`)
          .toSorted(),
      ).toEqual([
        'POST /api/agentteams/workers/worker-a/wake',
        'POST /api/agentteams/workers/worker-b/wake',
        'POST /api/agentteams/workers/worker-c/wake',
      ]),
    );
    expect(toastTexts('success')).toContain('已发送 3 个唤醒指令');
    await vi.waitFor(() => {
      for (const name of ['worker-a', 'worker-b', 'worker-c']) {
        expect(mustRow(name).textContent).toContain('运行中');
      }
    });
  });

  it('批量删除 1 个：DELETE 发出，行消失，汇总提示「已删除 1 个 Worker」', async () => {
    const server = createServer();
    await render(server);
    await click('选择', mustRow('worker-b'));
    await click('批量删除');
    const confirm = dialog('确认批量操作');
    expect(confirm.textContent).toContain('此操作不可撤销。');
    await click('确认', confirm);

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'DELETE',
          path: '/api/agentteams/workers/worker-b',
          body: undefined,
        },
      ]),
    );
    await vi.waitFor(() => expect(row('worker-b')).toBeUndefined());
    await vi.waitFor(() =>
      expect(toastTexts('success')).toContain('已删除 1 个 Worker'),
    );
    expect(must('h1').textContent?.trim()).toBe('Agent · 2');
  });

  it('批量删除多个：每个各发一条 DELETE，行都消失', async () => {
    const server = createServer();
    await render(server);
    await click('选择', mustRow('worker-a'));
    await click('选择', mustRow('worker-b'));
    await click('批量删除');
    await click('确认', dialog('确认批量操作'));

    await vi.waitFor(() =>
      expect(
        writes(server).map((call) => `${call.method} ${call.path}`),
      ).toEqual([
        'DELETE /api/agentteams/workers/worker-a',
        'DELETE /api/agentteams/workers/worker-b',
      ]),
    );
    await vi.waitFor(() => {
      expect(row('worker-a')).toBeUndefined();
      expect(row('worker-b')).toBeUndefined();
    });
    expect(must('h1').textContent?.trim()).toBe('Agent · 1');
    await settle(200);
    // 同原版：同一个 mutation 连续 mutate 时，逐次回调只有最后一次会触发，
    // settled 计数到不了选中数，所以没有「已删除 N 个 Worker」汇总提示。
    expect(
      toastTexts('success').filter((text) =>
        /^已删除 \d+ 个 Worker$/.test(text),
      ),
    ).toEqual([]);
  });

  it('JSON 应用：POST 只带白名单字段，列表出现新行；非法 JSON 与 CoPaw 只给行内提示', async () => {
    const server = createServer();
    await render(server);
    await menu('列表更多操作', 'JSON 应用');
    const form = dialog('JSON 应用');
    const textarea = field<HTMLTextAreaElement>(form, 'textarea');
    expect(button('应用', form).disabled).toBe(true);

    await type(textarea, '{not json');
    await click('应用', form);
    expect(form.textContent).toContain('JSON 格式无效，请检查输入');

    await type(textarea, '{"name":"worker-old","runtime":"copaw"}');
    await click('应用', form);
    expect(form.textContent).toMatch(/CoPaw/);
    expect(form.textContent).not.toContain('JSON 格式无效，请检查输入');
    expect(writes(server)).toEqual([]);

    await type(
      textarea,
      '{"name":"worker-json","model":"team-chat","team":"ignored","env":{"A":"1"}}',
    );
    await click('应用', form);

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'POST',
          path: '/api/agentteams/workers',
          body: {
            name: 'worker-json',
            runtime: 'openclaw',
            model: 'team-chat',
          },
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(findDialog('JSON 应用')).toBeUndefined();
      expect(row('worker-json')).toBeTruthy();
    });

    await menu('列表更多操作', 'JSON 应用');
    expect(
      field<HTMLTextAreaElement>(dialog('JSON 应用'), 'textarea').value,
    ).toBe('');
  });

  it('卡片视图重启：POST restart 发出并重新读取列表', async () => {
    const server = createServer();
    await render(server, 'card');
    const before = server.calls.filter(
      (call) =>
        call.method === 'GET' && call.path === '/api/agentteams/workers',
    ).length;

    await menu('worker-a 更多操作', '重启');
    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'POST',
          path: '/api/agentteams/workers/worker-a/restart',
          body: undefined,
        },
      ]),
    );
    await vi.waitFor(() =>
      expect(toastTexts('success')).toContain('Worker "worker-a" 重启中'),
    );
    await vi.waitFor(() =>
      expect(
        server.calls.filter(
          (call) =>
            call.method === 'GET' && call.path === '/api/agentteams/workers',
        ).length,
      ).toBeGreaterThan(before),
    );
  });
});

describe('WorkersSection 只读 / 低等级账号门控', { timeout: 20_000 }, () => {
  it('1 级（只读）：列表页的写入口都不按等级禁用（同原版）', async () => {
    const server = createServer(1);
    await render(server);

    expect(button('创建 Agent').disabled).toBe(false);
    expect(button('全选').disabled).toBe(false);
    expect(button('选择', mustRow('worker-a')).disabled).toBe(false);

    await openMenu('列表更多操作');
    expect(
      menuItems().map((el) => [
        el.textContent?.trim(),
        Object.hasOwn(el.dataset, 'disabled'),
      ]),
    ).toEqual([
      ['导出 JSON', false],
      ['上传包', false],
      ['JSON 应用', false],
    ]);
    userClick(document.body);
    await settle();

    await openMenu('worker-a 更多操作');
    expect(
      menuItems().map((el) => [
        el.textContent?.trim(),
        Object.hasOwn(el.dataset, 'disabled'),
      ]),
    ).toEqual([
      ['编辑', false],
      ['休眠', false],
      ['删除', false],
    ]);

    await click('选择', mustRow('worker-a'));
    for (const name of ['批量唤醒', '批量休眠', '批量删除']) {
      expect(button(name).disabled).toBe(false);
    }
    expect(writes(server)).toEqual([]);
  });

  it('1 级创建：POST 被 403 拒绝，弹窗保持打开、输入保留，列表不变', async () => {
    const server = createServer(1);
    await render(server);
    await click('创建 Agent');
    const form = dialog('创建 Worker');
    await type(field(form, 'input[placeholder="worker-name"]'), 'worker-new');
    await click('创建', form);

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'POST',
          path: '/api/agentteams/workers',
          body: { name: 'worker-new', runtime: 'openclaw' },
        },
      ]),
    );
    await vi.waitFor(() =>
      expect(
        toastTexts('error').some((text) =>
          text.startsWith('Worker "worker-new" 创建失败: '),
        ),
      ).toBe(true),
    );
    expect(findDialog('创建 Worker')).toBeTruthy();
    expect(field(form, 'input[placeholder="worker-name"]').value).toBe(
      'worker-new',
    );
    expect(row('worker-new')).toBeUndefined();
    expect(server.workers).toHaveLength(3);
  });

  it('1 级编辑：环境变量区只给权限说明（服务端 envEditable=false），保存被 403 拒绝、弹窗不关、值不变', async () => {
    const server = createServer(1);
    await render(server);
    const form = await openEdit('worker-a');

    expect(form.querySelector('input[aria-label="变量名 1"]')).toBeNull();
    expect(findButton('添加环境变量', form)).toBeUndefined();
    expect(form.textContent).toContain(
      '需要管理员权限及支持环境变量编辑的 Controller。',
    );
    expect(button('保存', form).disabled).toBe(false);

    await type(field(form, IMAGE), 'img:hacked');
    await click('保存', form);

    await vi.waitFor(() => expect(writes(server)).toHaveLength(1));
    const [write] = writes(server);
    expect(write?.method).toBe('PUT');
    expect(write?.path).toBe('/api/agentteams/workers/worker-a');
    expect(write?.body).toMatchObject({ image: 'img:hacked' });
    expect(write?.body).not.toHaveProperty('env');
    await vi.waitFor(() =>
      expect(
        toastTexts('error').some((text) =>
          text.startsWith('Worker "worker-a" 更新失败: '),
        ),
      ).toBe(true),
    );
    expect(findDialog('编辑 Worker - worker-a')).toBeTruthy();
    expect(stored(server, 'worker-a').image).toBe('img:1');
    expect(stored(server, 'worker-a').env).toEqual({ KEEP: '1' });
  });

  it('1 级删除：DELETE 被 403 拒绝，行解锁并给出错误条，行仍在', async () => {
    const server = createServer(1);
    await render(server);
    await menu('worker-a 更多操作', '删除');
    await click('删除', dialog('确认删除'));

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'DELETE',
          path: '/api/agentteams/workers/worker-a',
          body: undefined,
        },
      ]),
    );
    await vi.waitFor(() => expect(query('[role="alert"]')).not.toBeNull());
    expect(must('[role="alert"]').textContent).toContain(
      'Worker "worker-a" 删除失败：',
    );
    const current = mustRow('worker-a');
    expect(current.querySelector('[role="status"]')).toBeNull();
    expect(button('worker-a 更多操作', current).disabled).toBe(false);
    expect(server.workers).toHaveLength(3);
  });

  it('1 级休眠 / 批量唤醒：请求被 403 拒绝，乐观更新回滚，阶段不变', async () => {
    const server = createServer(1);
    await render(server);
    await menu('worker-a 更多操作', '休眠');

    await vi.waitFor(() =>
      expect(
        toastTexts('error').some((text) =>
          text.startsWith('Worker "worker-a" 休眠失败: '),
        ),
      ).toBe(true),
    );
    await vi.waitFor(() =>
      expect(mustRow('worker-a').textContent).toContain('运行中'),
    );
    expect(stored(server, 'worker-a').phase).toBe('Running');

    await click('选择', mustRow('worker-b'));
    await click('批量唤醒');
    await click('确认', dialog('确认批量操作'));
    await vi.waitFor(() =>
      expect(
        toastTexts('error').some((text) =>
          text.startsWith('Worker "worker-b" 唤醒失败: '),
        ),
      ).toBe(true),
    );
    // 同原版：批量指令发出即提示「已发送」，不等结果
    expect(toastTexts('success')).toContain('已发送 1 个唤醒指令');
    await vi.waitFor(() =>
      expect(mustRow('worker-b').textContent).toContain('休眠中'),
    );
    expect(writes(server).map((call) => `${call.method} ${call.path}`)).toEqual(
      [
        'POST /api/agentteams/workers/worker-a/sleep',
        'POST /api/agentteams/workers/worker-b/wake',
      ],
    );
  });

  it('2 级：休眠被接受并生效，删除与编辑仍被 403 拒绝', async () => {
    const server = createServer(2);
    await render(server);

    await menu('worker-a 更多操作', '休眠');
    await vi.waitFor(() =>
      expect(mustRow('worker-a').textContent).toContain('休眠中'),
    );
    expect(stored(server, 'worker-a').phase).toBe('Sleeping');
    expect(toastTexts('success')).toContain('Worker "worker-a" 已休眠');

    await menu('worker-b 更多操作', '删除');
    await click('删除', dialog('确认删除'));
    await vi.waitFor(() => expect(query('[role="alert"]')).not.toBeNull());
    expect(must('[role="alert"]').textContent).toContain(
      'Worker "worker-b" 删除失败：',
    );
    expect(row('worker-b')).toBeTruthy();

    const form = await openEdit('worker-b');
    expect(form.textContent).toContain(
      '需要管理员权限及支持环境变量编辑的 Controller。',
    );
    await type(field(form, IMAGE), 'img:x');
    await click('保存', form);
    await vi.waitFor(() =>
      expect(
        toastTexts('error').some((text) =>
          text.startsWith('Worker "worker-b" 更新失败: '),
        ),
      ).toBe(true),
    );
    expect(findDialog('编辑 Worker - worker-b')).toBeTruthy();
    expect(stored(server, 'worker-b').image).toBe('');
  });

  it.each([1, 2, 3])(
    '详情抽屉：账号等级 %i 原样交给面板（面板内的门控由面板负责）',
    async (level) => {
      const server = createServer(level);
      await render(server, 'card');
      userClick(must('[aria-label="打开 worker-a 详情面板"]'));
      await vi.waitFor(() =>
        expect(query('[data-testid="panel"]')?.textContent).toBe(
          `worker-a:L${level}`,
        ),
      );
      expect(writes(server)).toEqual([]);
    },
  );
});
