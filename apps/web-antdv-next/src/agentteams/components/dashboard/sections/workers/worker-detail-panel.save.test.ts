import type { WorkerResponse } from '@/lib/agentteams-api';

import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { __resetWorkerDetailCacheForTests } from '@/lib/worker-detail';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerDetailPanel from './worker-detail-panel.vue';

// 转写新增（原版没有）：生命周期动作在 HTTP 层的方法 / 路径 / 请求体，以及
// 「动作后实际生效」（重读详情 → 界面显示新值）。真实 api 层、真实 mutation
// hook、真实 worker-detail 缓存，只替换 fetch（有状态假服务端）与 toast。

const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('@/core/toast', () => ({ toast: toastMock }));
vi.mock('@/hooks/use-now-tick', async () => {
  const { ref } = await import('vue');
  return { useNowTick: () => ref(0) };
});
vi.mock('@/hooks/use-agentteams-worker-skills', async () => {
  const { ref } = await import('vue');
  return {
    useWorkerSkills: () => ({ data: ref([]) }),
    useUploadWorkerSkill: () => ({ mutateAsync: vi.fn(), isPending: false }),
  };
});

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

function matches(matcher: Matcher, text: string): boolean {
  return typeof matcher === 'string' ? text === matcher : matcher.test(text);
}

function allByText(matcher: Matcher): HTMLElement[] {
  return queryAll('body *').filter((el) => matches(matcher, ownText(el)));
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

/** `screen.getAllByRole('button', { name })`：aria-label 优先，否则取文本。 */
function allButtons(name: Matcher): HTMLButtonElement[] {
  return queryAll<HTMLButtonElement>('button').filter((el) =>
    matches(name, norm(el.getAttribute('aria-label') ?? el.textContent)),
  );
}

/** `screen.getByRole('button', { name })`。 */
function getButton(name: Matcher): HTMLButtonElement {
  const found = allButtons(name);
  if (found.length !== 1) {
    throw new Error(`按钮 ${String(name)} 期望命中 1 个，实际 ${found.length}`);
  }
  return found[0] as HTMLButtonElement;
}

/** `screen.findByRole('button', { name })`。 */
function findButton(name: Matcher): Promise<HTMLButtonElement> {
  return vi.waitFor(() => getButton(name));
}

const BASE = '/api/agentteams/workers/worker-a';
const WORKER_URL = `${BASE}/`;

const INITIAL = {
  name: 'worker-a',
  phase: 'Running',
  state: 'Running',
  containerManaged: true,
  model: 'gpt-5',
  runtime: 'copaw',
  image: 'img:latest',
  containerState: 'running',
  matrixUserID: '@worker-a:server',
  roomID: '',
  message: '',
  team: '',
  role: 'worker',
  agentStatus: 'idle',
  runningTaskCount: 0,
  env: { A: '1' },
  skills: [],
  mcpServers: [],
};

interface Call {
  body?: string;
  headers?: HeadersInit;
  method: string;
  url: string;
}

type Reply = () => Promise<Response> | Response | undefined;

interface ServerOptions {
  delete?: Reply;
  ensureReady?: Reply;
  put?: Reply;
  restart?: Reply;
  sleep?: Reply;
  wake?: Reply;
}

function createServer(
  options: ServerOptions = {},
  patch: Record<string, unknown> = {},
) {
  const calls: Call[] = [];
  const state = { deleted: false, worker: { ...INITIAL, ...patch } };
  const phaseReply = (phase: string) => {
    state.worker = { ...state.worker, phase };
    return Response.json({ name: 'worker-a', phase });
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/observability') || url.includes('/loops/')) {
        return new Response('{}', { status: 404 });
      }
      const body = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, method, body, headers: init?.headers });
      if (method === 'POST' && url === `${BASE}/wake/`) {
        return (await options.wake?.()) ?? phaseReply('Pending');
      }
      if (method === 'POST' && url === `${BASE}/sleep/`) {
        return (await options.sleep?.()) ?? phaseReply('Sleeping');
      }
      if (method === 'POST' && url === `${BASE}/ensure-ready/`) {
        return (await options.ensureReady?.()) ?? phaseReply('Running');
      }
      if (method === 'POST' && url === `${BASE}/restart/`) {
        const custom = await options.restart?.();
        if (custom) return custom;
        state.worker = { ...state.worker, phase: 'Pending' };
        return Response.json({ success: true, note: '' });
      }
      if (method === 'DELETE' && url === WORKER_URL) {
        const custom = await options.delete?.();
        if (custom) return custom;
        state.deleted = true;
        return new Response(null, { status: 204 });
      }
      if (method === 'PUT' && url === WORKER_URL) {
        const custom = await options.put?.();
        if (custom) return custom;
        state.worker = {
          ...state.worker,
          ...(JSON.parse(body ?? '{}') as Record<string, unknown>),
        };
        return Response.json(state.worker);
      }
      if (method === 'GET' && url === WORKER_URL) {
        return Response.json(state.worker);
      }
      return Response.json({ error: 'not found' }, { status: 404 });
    }),
  );
  return { calls, state };
}

const summary = (calls: Call[]) =>
  calls.map((call) => `${call.method} ${call.url}`);

const wrappers: VueWrapper[] = [];

async function renderPanel(
  server: ReturnType<typeof createServer>,
  options: { onClose?: () => void; userLevel?: number } = {},
) {
  const onChanged = vi.fn();
  const onDeleted = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const { userLevel = 3, ...rest } = options;
  const wrapper = mount(WorkerDetailPanel, {
    attachTo: document.body,
    props: {
      worker: { ...server.state.worker } as unknown as WorkerResponse,
      modelOptions: [],
      userLevel,
      onChanged,
      onDeleted,
      ...rest,
    },
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  await settle();
  // 挂载时的写前读
  expect(summary(server.calls)).toEqual([`GET ${WORKER_URL}`]);
  server.calls.length = 0;
  return { invalidate, onChanged, onDeleted, wrapper };
}

const invalidatedKeys = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map(
    (call) => (call[0] as undefined | { queryKey?: unknown })?.queryKey,
  );

const cardDesc = (title: string) =>
  norm(getButton(title).querySelector('.truncate')?.textContent);

function deferred() {
  let release: (value: Response) => void = () => {};
  const promise = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { promise, release: (value: Response) => release(value) };
}

beforeEach(() => {
  __resetWorkerDetailCacheForTests();
  toastMock.error.mockReset();
  toastMock.success.mockReset();
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
});

describe('WorkerDetailPanel：休眠 / 唤醒', () => {
  it('Running → 「休眠」发 POST /workers/{name}/sleep；进行中禁用并提示；成功 toast + 失效列表', async () => {
    const gate = deferred();
    const server = createServer({ sleep: () => gate.promise });
    const { invalidate, onChanged } = await renderPanel(server);

    userClick(getButton('休眠'));
    await vi.waitFor(() => expect(getButton('休眠').disabled).toBe(true));
    expect(getByText('正在下发操作…').isConnected).toBe(true);
    expect(summary(server.calls)).toEqual([`POST ${BASE}/sleep/`]);
    expect(server.calls[0]?.body).toBeUndefined();
    expect(server.calls[0]?.headers).toEqual({
      'Content-Type': 'application/json',
    });

    gate.release(Response.json({ name: 'worker-a', phase: 'Sleeping' }));
    await vi.waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledExactlyOnceWith(
        'Worker "worker-a" 已休眠',
      ),
    );
    await vi.waitFor(() => expect(getButton('休眠').disabled).toBe(false));
    expect(allByText('正在下发操作…')).toHaveLength(0);
    expect(invalidatedKeys(invalidate)).toEqual([
      ['agentteams-cluster-status'],
      ['agentteams-workers'],
    ]);
    // 同原版：休眠/唤醒后面板自己不重读详情，也不向上发 changed
    expect(summary(server.calls)).toEqual([`POST ${BASE}/sleep/`]);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it.each(['Sleeping', 'Stopped'])(
    '%s → 「唤醒」发 POST /workers/{name}/wake；成功 toast',
    async (phase) => {
      const server = createServer({}, { phase });
      await renderPanel(server);
      userClick(getButton('唤醒'));
      await vi.waitFor(() =>
        expect(toastMock.success).toHaveBeenCalledExactlyOnceWith(
          'Worker "worker-a" 已唤醒',
        ),
      );
      expect(summary(server.calls)).toEqual([`POST ${BASE}/wake/`]);
      expect(server.state.worker.phase).toBe('Pending');
    },
  );

  it('休眠 403 → toast.error 带后端原文；按钮恢复可点', async () => {
    const server = createServer({
      sleep: () => Response.json({ message: 'forbidden' }, { status: 403 }),
    });
    await renderPanel(server);
    userClick(getButton('休眠'));
    await vi.waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1));
    expect(String(toastMock.error.mock.calls[0]?.[0])).toMatch(
      /^Worker "worker-a" 休眠失败: .*forbidden/,
    );
    await vi.waitFor(() => expect(getButton('休眠').disabled).toBe(false));
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(server.state.worker.phase).toBe('Running');
  });

  it('唤醒 500 → toast.error「唤醒失败: 服务器错误 (500)…」', async () => {
    const server = createServer(
      { wake: () => new Response('boom', { status: 500 }) },
      { phase: 'Sleeping' },
    );
    await renderPanel(server);
    userClick(getButton('唤醒'));
    await vi.waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1));
    expect(String(toastMock.error.mock.calls[0]?.[0])).toMatch(
      /^Worker "worker-a" 唤醒失败: 服务器错误 \(500\)/,
    );
  });
});

describe('WorkerDetailPanel：重启', () => {
  it('POST /workers/{name}/restart → toast「重启中」→ 强制重读详情 → 界面显示新状态；向上发 changed', async () => {
    const gate = deferred();
    const server = createServer({ restart: () => gate.promise });
    const { onChanged } = await renderPanel(server);
    expect(getByText('运行中，暂无任务摘要').isConnected).toBe(true);

    userClick(getButton('重启'));
    await vi.waitFor(() => expect(getButton('重启').disabled).toBe(true));
    expect(getButton('重启').querySelectorAll('.animate-spin')).toHaveLength(1);
    // 原生 click()：禁用按钮不派发点击（合成 dispatchEvent 会绕过 disabled）
    getButton('重启').click();

    server.state.worker = { ...server.state.worker, phase: 'Pending' };
    gate.release(Response.json({ success: true, note: '' }));
    await vi.waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledExactlyOnceWith(
        'Worker "worker-a" 重启中',
      ),
    );
    await findByText('等待 Controller 派发镜像，预计 < 2 分钟');
    expect(summary(server.calls)).toEqual([
      `POST ${BASE}/restart/`,
      `GET ${WORKER_URL}`,
    ]);
    expect(server.calls[0]?.body).toBeUndefined();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(getButton('重启').disabled).toBe(false);
    expect(getButton('重启').querySelectorAll('.animate-spin')).toHaveLength(0);
    expect(getButton('Ensure Ready').isConnected).toBe(true);
  });

  it('重启 500 → toast.error 带状态码与原文；不重读、不发 changed；按钮恢复', async () => {
    const server = createServer({
      restart: () => new Response('container gone', { status: 500 }),
    });
    const { onChanged } = await renderPanel(server);
    userClick(getButton('重启'));
    await vi.waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1));
    expect(String(toastMock.error.mock.calls[0]?.[0])).toContain(
      'Worker 重启失败: 500 container gone',
    );
    await vi.waitFor(() => expect(getButton('重启').disabled).toBe(false));
    expect(summary(server.calls)).toEqual([`POST ${BASE}/restart/`]);
    expect(onChanged).not.toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it('重启成功但重读失败 → 保留当前展示，changed 仍发出', async () => {
    const server = createServer();
    const { onChanged } = await renderPanel(server);
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === WORKER_URL && !init?.method) {
          return new Response('boom', { status: 500 });
        }
        return realFetch(input, init);
      }),
    );
    userClick(getButton('重启'));
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    await settle();
    expect(getByText('运行中，暂无任务摘要').isConnected).toBe(true);
    expect(toastMock.error).not.toHaveBeenCalled();
  });
});

describe('WorkerDetailPanel：Ensure Ready', () => {
  it('Pending → POST /workers/{name}/ensure-ready；成功 toast + 失效列表与集群状态', async () => {
    const server = createServer({}, { phase: 'Pending' });
    const { invalidate } = await renderPanel(server);
    userClick(getButton('Ensure Ready'));
    await vi.waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledExactlyOnceWith(
        'Worker "worker-a" 已请求就绪',
      ),
    );
    expect(summary(server.calls)).toEqual([`POST ${BASE}/ensure-ready/`]);
    expect(server.calls[0]?.body).toBeUndefined();
    expect(invalidatedKeys(invalidate)).toEqual([
      ['agentteams-workers'],
      ['agentteams-cluster-status'],
    ]);
    expect(getButton('Ensure Ready').isConnected).toBe(true);
  });

  it('404（旧 Controller 无此端点）→ toast.error 且按钮从此隐藏', async () => {
    const server = createServer(
      {
        ensureReady: () =>
          Response.json({ message: 'not found' }, { status: 404 }),
      },
      { phase: 'Stopped' },
    );
    await renderPanel(server);
    userClick(getButton('Ensure Ready'));
    await vi.waitFor(() => expect(allButtons('Ensure Ready')).toHaveLength(0));
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(String(toastMock.error.mock.calls[0]?.[0])).toMatch(
      /^Worker "worker-a" 就绪请求失败: /,
    );
    // 其余动作不受影响
    expect(getButton('唤醒').disabled).toBe(false);
  });

  it('500 → toast.error，按钮保留可重试', async () => {
    const server = createServer(
      { ensureReady: () => new Response('boom', { status: 500 }) },
      { phase: 'Pending' },
    );
    await renderPanel(server);
    userClick(getButton('Ensure Ready'));
    await vi.waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(getButton('Ensure Ready').disabled).toBe(false),
    );
  });

  it('进行中：休眠/唤醒与 Ensure Ready 一起禁用（共用 actionPending），重启不受影响', async () => {
    const gate = deferred();
    const server = createServer(
      { ensureReady: () => gate.promise },
      { phase: 'Pending' },
    );
    await renderPanel(server);
    userClick(getButton('Ensure Ready'));
    await vi.waitFor(() =>
      expect(getButton('Ensure Ready').disabled).toBe(true),
    );
    expect(getButton('休眠').disabled).toBe(true);
    expect(getButton('重启').disabled).toBe(false);
    expect(getByText('正在下发操作…').isConnected).toBe(true);
    gate.release(Response.json({ name: 'worker-a', phase: 'Running' }));
    await vi.waitFor(() => expect(getButton('休眠').disabled).toBe(false));
  });
});

describe('WorkerDetailPanel：删除（仅 userLevel 3）', () => {
  it('确认删除 → DELETE /workers/{name} → 关弹窗 + onClose + deleted；失效列表与集群状态', async () => {
    const server = createServer();
    const onClose = vi.fn();
    const { invalidate, onChanged, onDeleted } = await renderPanel(server, {
      onClose,
    });
    userClick(getButton('删除'));
    await findByText('删除 Worker worker-a');
    userClick(getButton('确认删除'));

    await vi.waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(summary(server.calls)).toEqual([`DELETE ${WORKER_URL}`]);
    expect(server.calls[0]?.body).toBeUndefined();
    expect(server.state.deleted).toBe(true);
    await vi.waitFor(() =>
      expect(allByText('删除 Worker worker-a')).toHaveLength(0),
    );
    expect(invalidatedKeys(invalidate)).toEqual([
      ['agentteams-cluster-status'],
      ['agentteams-workers'],
    ]);
    expect(onChanged).not.toHaveBeenCalled();
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it('没传 onClose（内联页面）→ 仍发 deleted', async () => {
    const server = createServer();
    const { onDeleted } = await renderPanel(server);
    userClick(getButton('删除'));
    await findByText('删除 Worker worker-a');
    userClick(getButton('确认删除'));
    await vi.waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(server.state.deleted).toBe(true);
  });

  it('409 团队占用 → toast.error 友好文案；不关面板、不发 deleted', async () => {
    const server = createServer({
      delete: () =>
        Response.json(
          { message: 'worker is a member of team team-alpha; remove first' },
          { status: 409 },
        ),
    });
    const onClose = vi.fn();
    const { onDeleted } = await renderPanel(server, { onClose });
    userClick(getButton('删除'));
    await findByText('删除 Worker worker-a');
    userClick(getButton('确认删除'));

    await vi.waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledExactlyOnceWith(
        'Worker "worker-a" 删除失败: Worker "worker-a" 属于团队 "team-alpha"，请先在团队详情中将其移出后再删除',
      ),
    );
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(server.state.deleted).toBe(false);
    expect(getByText('worker-a').isConnected).toBe(true);
  });

  it('500 → toast.error 带后端原文；不发 deleted', async () => {
    const server = createServer({
      delete: () => new Response('boom', { status: 500 }),
    });
    const { onDeleted } = await renderPanel(server);
    userClick(getButton('删除'));
    await findByText('删除 Worker worker-a');
    userClick(getButton('确认删除'));
    await vi.waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1));
    expect(String(toastMock.error.mock.calls[0]?.[0])).toMatch(
      /^Worker "worker-a" 删除失败: 服务器错误 \(500\)/,
    );
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it.each([1, 2])(
    'userLevel=%i：没有删除入口，挂载后只有读请求',
    async (userLevel) => {
      const server = createServer();
      await renderPanel(server, { userLevel });
      expect(allButtons('删除')).toHaveLength(0);
      expect(allButtons('确认删除')).toHaveLength(0);
      expect(server.calls).toHaveLength(0);
      expect(queryAll('[role="alertdialog"], [role="dialog"]')).toHaveLength(0);
    },
  );
});

describe('WorkerDetailPanel：CoPaw → QwenPaw 升级', () => {
  async function openUpgradeConfirm() {
    userClick(getButton('运行时升级'));
    const entry = await findButton('升级到 QwenPaw');
    userClick(entry);
    return findButton('确认升级');
  }

  it('确认升级 → PUT /workers/{name} 仅 {runtime:"qwenpaw"} → 重读 → 卡片切到 QwenPaw、升级卡消失；发 changed', async () => {
    const server = createServer();
    const { invalidate, onChanged } = await renderPanel(server);
    expect(cardDesc('运行配置')).toBe('CoPaw · 分组 / 搜索 / 已改计数 / 回滚');
    expect(cardDesc('工具')).toBe('CoPaw 配置面（surface 驱动）');

    const confirm = await openUpgradeConfirm();
    userClick(confirm);

    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(summary(server.calls)).toEqual([
      `PUT ${WORKER_URL}`,
      `GET ${WORKER_URL}`,
    ]);
    expect(server.calls[0]?.body).toBe('{"runtime":"qwenpaw"}');
    expect(server.calls[0]?.headers).toEqual({
      'Content-Type': 'application/json',
    });
    expect(toastMock.success).toHaveBeenCalledExactlyOnceWith(
      'Worker "worker-a" 更新成功',
    );
    await vi.waitFor(() =>
      expect(cardDesc('运行配置')).toBe(
        'QwenPaw · 全部配置分区 / 循环 / 重启生效',
      ),
    );
    expect(cardDesc('工具')).toBe('内置工具启用列表');
    expect(allButtons('运行时升级')).toHaveLength(0);
    await vi.waitFor(() => expect(allButtons('确认升级')).toHaveLength(0));
    expect(invalidatedKeys(invalidate)).toEqual([
      ['agentteams-workers'],
      ['agentteams-worker-detail', 'worker-a'],
      ['agentteams-cluster-status'],
    ]);
  });

  it('升级 400 → toast.error 带后端原文；不重读、不发 changed；仍是 CoPaw', async () => {
    const server = createServer({
      put: () => Response.json({ message: 'runtime locked' }, { status: 400 }),
    });
    const { onChanged } = await renderPanel(server);
    const confirm = await openUpgradeConfirm();
    userClick(confirm);

    await vi.waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1));
    expect(String(toastMock.error.mock.calls[0]?.[0])).toMatch(
      /^Worker "worker-a" 更新失败: .*runtime locked/,
    );
    expect(summary(server.calls)).toEqual([`PUT ${WORKER_URL}`]);
    expect(onChanged).not.toHaveBeenCalled();
    expect(server.state.worker.runtime).toBe('copaw');
    expect(cardDesc('运行配置')).toBe('CoPaw · 分组 / 搜索 / 已改计数 / 回滚');
    expect(getButton('运行时升级').isConnected).toBe(true);
  });

  it('QwenPaw Worker 没有升级入口', async () => {
    const server = createServer({}, { runtime: 'qwenpaw' });
    await renderPanel(server);
    expect(allButtons('运行时升级')).toHaveLength(0);
  });
});
