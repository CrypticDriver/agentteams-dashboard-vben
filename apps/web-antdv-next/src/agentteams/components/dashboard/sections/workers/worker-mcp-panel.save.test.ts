import type { WorkerResponse } from '@/lib/agentteams-api';

import { ref } from 'vue';

import {
  cleanup,
  mountHost,
  must,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { agentteamsApi } from '@/lib/agentteams-api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerMcpPanel from './worker-mcp-panel.vue';

// 转写新增（原版没有）：保存后实际生效。真实 api 层 + 只替换 fetch 的有状态
// 假服务端；宿主按详情面板的做法在 changed 后重读 Worker 详情并回灌 props。

vi.mock('@/hooks/use-agentteams-mcps', async () => {
  const { ref: vueRef } = await import('vue');
  return {
    useMcpServers: () => ({
      data: vueRef([
        {
          name: 'github',
          url: 'https://gateway/mcp-servers/github/mcp',
          transport: 'streaminghttp',
        },
      ]),
    }),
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

interface McpEntry {
  name: string;
  transport: string;
  url: string;
}

interface Call {
  body?: string;
  headers?: HeadersInit;
  method: string;
  url: string;
}

const WORKER_URL = '/api/agentteams/workers/worker-a/';
const MCP_URL = '/api/agentteams/workers/worker-a/mcp/';

function createServer(putReply?: () => Response) {
  const calls: Call[] = [];
  const state = {
    mcpServers: [
      { name: 'ctx7', url: 'http://declared.example/mcp', transport: 'http' },
    ] as McpEntry[],
  };
  const worker = () => ({
    name: 'worker-a',
    state: 'Running',
    runtime: 'qwenpaw',
    mcpServers: state.mcpServers.map((entry) => ({ ...entry })),
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, method, body, headers: init?.headers });
      if (url === MCP_URL) return Response.json([]);
      if (url === WORKER_URL && method === 'PUT') {
        const custom = putReply?.();
        if (custom) return custom;
        const patch = JSON.parse(body ?? '{}') as { mcpServers?: McpEntry[] };
        if (patch.mcpServers) state.mcpServers = patch.mcpServers;
        return Response.json(worker());
      }
      if (url === WORKER_URL) return Response.json(worker());
      return Response.json({ error: 'not found' }, { status: 404 });
    }),
  );
  return { calls, state, worker };
}

function renderPanel(initial: unknown, canEdit = true) {
  const changed = vi.fn();
  mountHost({
    components: { WorkerMcpPanel },
    setup: () => {
      const worker = ref(initial as WorkerResponse);
      async function onChanged() {
        changed();
        worker.value = await agentteamsApi.getWorker('worker-a');
      }
      return { canEdit, onChanged, worker };
    },
    template: `<WorkerMcpPanel :worker="worker" worker-name="worker-a" :can-edit="canEdit" @changed="onChanged" />`,
  });
  return changed;
}

class ResizeObserverStub {
  disconnect() {}
  observe() {}
  unobserve() {}
}

beforeEach(() => {
  Object.defineProperty(globalThis, 'ResizeObserver', {
    value: ResizeObserverStub,
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WorkerMcpPanel：保存后实际生效（HTTP 层）', () => {
  it('PUT /workers/{name} 只带 mcpServers → changed → 重读详情与自注册 → 列表出现新行', async () => {
    const server = createServer();
    const changed = renderPanel(server.worker());

    await findByText('ctx7');
    expect(allByText('github')).toHaveLength(0);
    await vi.waitFor(() =>
      expect(server.calls.map((call) => `${call.method} ${call.url}`)).toEqual([
        `GET ${MCP_URL}`,
      ]),
    );

    userClick(await findButton('编辑分配'));
    userClick(await findButton(/1 个 MCP 服务器已选择/));
    userClick(await findButton(/github/));
    userClick(await findButton('确定 (2 个)'));
    userClick(await findButton('保存'));

    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    const put = server.calls.find((call) => call.method === 'PUT');
    expect(put?.url).toBe(WORKER_URL);
    expect(put?.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(put?.body ?? '{}')).toEqual({
      mcpServers: [
        { name: 'ctx7', url: 'http://declared.example/mcp', transport: 'http' },
        {
          name: 'github',
          url: 'https://gateway/mcp-servers/github/mcp',
          transport: 'http',
        },
      ],
    });
    expect(server.state.mcpServers).toHaveLength(2);

    // 重读后的 UI：弹窗关闭，合并视图多出 github 一行（声明徽章 ×2）
    const row = await findByText('github');
    expect(row.isConnected).toBe(true);
    expect(
      getByText('https://gateway/mcp-servers/github/mcp').isConnected,
    ).toBe(true);
    expect(allByText('声明')).toHaveLength(2);
    expect(allByText('MCP 分配 — worker-a')).toHaveLength(0);
    await vi.waitFor(() =>
      expect(server.calls.map((call) => `${call.method} ${call.url}`)).toEqual([
        `GET ${MCP_URL}`,
        `PUT ${WORKER_URL}`,
        `GET ${WORKER_URL}`,
        `GET ${MCP_URL}`,
      ]),
    );

    // 再次打开编辑：草稿 = 新的 declared
    userClick(getButton('编辑分配'));
    const trigger = await findButton(/2 个 MCP 服务器已选择/);
    expect(trigger.isConnected).toBe(true);
  });

  it('移除一项后保存 → PUT mcpServers 为空数组 → 重读后进入空态', async () => {
    const server = createServer();
    const changed = renderPanel(server.worker());

    await findByText('ctx7');
    userClick(await findButton('编辑分配'));
    await findByText('MCP 分配 — worker-a');
    userClick(must('[role="dialog"] button.ml-1.rounded-full'));
    await findButton('选择 MCP 服务器...');
    userClick(getButton('保存'));

    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    const put = server.calls.find((call) => call.method === 'PUT');
    expect(put?.body).toBe('{"mcpServers":[]}');
    const empty = await findByText('无 MCP server');
    expect(empty.isConnected).toBe(true);
    expect(allByText('ctx7')).toHaveLength(0);
  });

  it('PUT 403 → 弹窗保留并显示后端原文，不触发 changed、不重读，列表不变', async () => {
    const server = createServer(() =>
      Response.json(
        { message: 'forbidden: 需要团队管理员才能修改 mcpServers' },
        { status: 403 },
      ),
    );
    const changed = renderPanel(server.worker());

    await findByText('ctx7');
    await vi.waitFor(() => expect(server.calls).toHaveLength(1));
    userClick(await findButton('编辑分配'));
    userClick(await findButton('保存'));

    const message = await findByText(
      /forbidden: 需要团队管理员才能修改 mcpServers/,
    );
    expect(message.isConnected).toBe(true);
    expect(getByText('MCP 分配 — worker-a').isConnected).toBe(true);
    expect(changed).not.toHaveBeenCalled();
    expect(getButton('保存').disabled).toBe(false);
    expect(server.calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `GET ${MCP_URL}`,
      `PUT ${WORKER_URL}`,
    ]);
    expect(server.state.mcpServers).toHaveLength(1);
  });

  it('PUT 网络错误 → 弹窗保留并显示错误，可再次保存成功', async () => {
    let fail = true;
    const server = createServer(() => {
      if (!fail) return undefined as unknown as Response;
      fail = false;
      throw new TypeError('Failed to fetch');
    });
    const changed = renderPanel(server.worker());

    await findByText('ctx7');
    userClick(await findButton('编辑分配'));
    userClick(await findButton('保存'));
    await vi.waitFor(() =>
      expect(queryAll('[role="dialog"] span.break-words')).toHaveLength(1),
    );
    expect(changed).not.toHaveBeenCalled();

    userClick(getButton('保存'));
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(allByText('MCP 分配 — worker-a')).toHaveLength(0),
    );
  });

  it('canEdit=false：没有任何写入口，整个生命周期只有 GET', async () => {
    const server = createServer();
    renderPanel(server.worker(), false);

    await findByText('ctx7');
    await vi.waitFor(() => expect(server.calls).toHaveLength(1));
    await vi.waitFor(() => expect(getButton('刷新').disabled).toBe(false));
    expect(allButtons('编辑分配')).toHaveLength(0);
    userClick(getButton('刷新'));
    await vi.waitFor(() => expect(server.calls).toHaveLength(2));
    expect(server.calls.every((call) => call.method === 'GET')).toBe(true);
  });
});
