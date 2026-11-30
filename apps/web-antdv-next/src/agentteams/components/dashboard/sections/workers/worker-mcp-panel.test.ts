import type { WorkerResponse } from '@/lib/agentteams-api';
import type { WorkerMcpResult } from '@/lib/worker-mcp';

import {
  cleanup,
  mountHost,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { ApiError } from '@/lib/api-error';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerMcpPanel from './worker-mcp-panel.vue';

const mocks = vi.hoisted(() => ({
  fetchWorkerMcp: vi.fn(),
  updateWorker: vi.fn(),
}));

vi.mock('@/lib/agentteams-api', () => ({
  fetchWorkerMcp: (...args: unknown[]) => mocks.fetchWorkerMcp(...args),
  agentteamsApi: {
    updateWorker: (...args: unknown[]) => mocks.updateWorker(...args),
  },
}));

// 登记目录（McpSelector 的候选来源）：transport 原样流式名，selector 投影成 http。
vi.mock('@/hooks/use-agentteams-mcps', async () => {
  const { ref } = await import('vue');
  return {
    useMcpServers: () => ({
      data: ref([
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

function makeWorker(mcpServers: McpEntry[] = []): WorkerResponse {
  return {
    name: 'worker-a',
    state: 'Running',
    runtime: 'qwenpaw',
    mcpServers,
  } as unknown as WorkerResponse;
}

function renderPanel(
  mcpServers: McpEntry[] = [],
  options: { canEdit?: boolean; onChanged?: () => void } = {},
) {
  return mountHost({
    components: { WorkerMcpPanel },
    setup: () => ({
      canEdit: options.canEdit ?? false,
      onChanged: options.onChanged ?? (() => {}),
      worker: makeWorker(mcpServers),
    }),
    template: `<WorkerMcpPanel :worker="worker" worker-name="worker-a" worker-team="team-alpha" :can-edit="canEdit" @changed="onChanged" />`,
  });
}

// 浮层定位在 jsdom 里需要 ResizeObserver（同 model-selector 测试）。
class ResizeObserverStub {
  disconnect() {}
  observe() {}
  unobserve() {}
}

beforeEach(() => {
  mocks.fetchWorkerMcp.mockReset();
  mocks.updateWorker.mockReset();
  Object.defineProperty(globalThis, 'ResizeObserver', {
    value: ResizeObserverStub,
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
});

const CTX7 = [
  { name: 'ctx7', url: 'http://declared.example/mcp', transport: 'http' },
];

describe('WorkerMcpPanel', () => {
  it('merges declared and self-registered rows by name, with self-registered winning conflicts', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: true,
      items: [
        { name: 'ctx7', url: 'https://self.example/sse', transport: 'sse' },
        {
          name: 'teamharness',
          url: 'http://teamharness.example/mcp',
          transport: 'http',
        },
      ],
    } satisfies WorkerMcpResult);

    renderPanel([
      { name: 'ctx7', url: 'http://declared.example/mcp', transport: 'http' },
      {
        name: 'declared-only',
        url: 'http://declared-only.example/mcp',
        transport: 'http',
      },
    ]);

    const selfRow = await findByText('https://self.example/sse');
    expect(selfRow.isConnected).toBe(true);
    // 同 name 只一行：声明侧的旧 endpoint 不再出现（自注册优先）。
    expect(allByText('http://declared.example/mcp')).toHaveLength(0);
    expect(getByText('http://declared-only.example/mcp').isConnected).toBe(
      true,
    );
    expect(allByText('声明')).toHaveLength(2);
    expect(allByText('注册')).toHaveLength(2);
    expect(getByText('teamharness').isConnected).toBe(true);
  });

  it('shows env/header key names only, with values masked', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: true,
      items: [
        {
          name: 'teamharness',
          transport: 'stdio',
          command: '~/bin/mcp-server',
          args: ['--flag'],
          envKeys: ['AGENTTEAMS_WORKER_MATRIX_TOKEN'],
          headerKeys: ['Authorization'],
        },
      ],
    } satisfies WorkerMcpResult);

    renderPanel();

    const env = await findByText(/env: AGENTTEAMS_WORKER_MATRIX_TOKEN=\*\*\*/);
    expect(env.isConnected).toBe(true);
    expect(getByText(/headers: Authorization=\*\*\*/).isConnected).toBe(true);
    expect(getByText('~/bin/mcp-server --flag').isConnected).toBe(true);
    expect(document.body.textContent).not.toContain('secret');
  });

  it('degrades to one info line on 404 while still showing declared servers', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: false,
      reason: 'controller_too_old',
      items: [],
    } satisfies WorkerMcpResult);

    renderPanel(CTX7);

    const info = await findByText(/需升级 controller/);
    expect(info.isConnected).toBe(true);
    expect(getByText('ctx7').isConnected).toBe(true);
    expect(getByText('http://declared.example/mcp').isConnected).toBe(true);
    expect(allByText('无 MCP server')).toHaveLength(0);
  });

  it('degrades to one info line on 403 without hiding declared servers', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: false,
      reason: 'forbidden',
      items: [],
    } satisfies WorkerMcpResult);

    renderPanel(CTX7);

    const info = await findByText(/无权限读取 worker 自注册 MCP/);
    expect(info.isConnected).toBe(true);
    expect(getByText('ctx7').isConnected).toBe(true);
  });

  it('shows the empty state only when both paths are genuinely empty', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: true,
      items: [],
    } satisfies WorkerMcpResult);

    renderPanel();

    const empty = await findByText('无 MCP server');
    expect(empty.isConnected).toBe(true);
  });

  it('keeps declared servers visible when the self-registered read fails', async () => {
    mocks.fetchWorkerMcp.mockRejectedValue(new Error('boom'));

    renderPanel([
      {
        name: 'declared-only',
        url: 'http://declared-only.example/mcp',
        transport: 'http',
      },
    ]);

    const warning = await findByText(/读取 worker 自注册 MCP 失败/);
    expect(warning.isConnected).toBe(true);
    expect(getByText('declared-only').isConnected).toBe(true);
    expect(allByText('无 MCP server')).toHaveLength(0);
  });

  it('labels declared rows editable and self-registered-only rows read-only', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: true,
      items: [
        {
          name: 'mm-bridge',
          url: 'http://self.example/mcp',
          transport: 'http',
        },
      ],
    } satisfies WorkerMcpResult);

    renderPanel(CTX7, { canEdit: true });

    const readonly = await findByText('运行时注册，只读');
    expect(readonly.isConnected).toBe(true);
    expect(getByText('可在上方编辑').isConnected).toBe(true);
    // 编辑入口只有 declared 区顶部那一个，自注册行没有单独入口。
    expect(allButtons('编辑分配')).toHaveLength(1);
  });

  it('hides the edit entry without update permission', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: true,
      items: [],
    } satisfies WorkerMcpResult);

    renderPanel([], { canEdit: false });

    const empty = await findByText('无 MCP server');
    expect(empty.isConnected).toBe(true);
    expect(allButtons('编辑分配')).toHaveLength(0);
  });

  it('opens the edit dialog with the declared allocation preloaded', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: true,
      items: [],
    } satisfies WorkerMcpResult);

    renderPanel(CTX7, { canEdit: true });

    userClick(await findButton('编辑分配'));

    const title = await findByText('MCP 分配 — worker-a');
    expect(title.isConnected).toBe(true);
    // McpSelector 的 value 初值 = declared（选择器触发按钮上显示已选数量）。
    expect(getButton(/1 个 MCP 服务器已选择/).isConnected).toBe(true);
    expect(getByText(/所属团队：team-alpha/).isConnected).toBe(true);
  });

  it('saves only mcpServers and refreshes both views on success', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: true,
      items: [],
    } satisfies WorkerMcpResult);
    mocks.updateWorker.mockResolvedValue({ name: 'worker-a' });
    const onChanged = vi.fn();

    renderPanel(CTX7, { canEdit: true, onChanged });

    userClick(await findButton('编辑分配'));
    userClick(await findButton(/1 个 MCP 服务器已选择/));
    userClick(await findButton(/github/));
    userClick(await findButton('确定 (2 个)'));
    userClick(await findButton('保存'));

    await vi.waitFor(() =>
      expect(mocks.updateWorker).toHaveBeenCalledWith('worker-a', {
        mcpServers: [
          {
            name: 'ctx7',
            url: 'http://declared.example/mcp',
            transport: 'http',
          },
          {
            name: 'github',
            url: 'https://gateway/mcp-servers/github/mcp',
            transport: 'http',
          },
        ],
      }),
    );
    // 只提交 mcpServers：整表单字段一个都不带（exact match 已断言）。
    expect(
      Object.keys(
        mocks.updateWorker.mock.calls[0]?.[1] as Record<string, unknown>,
      ),
    ).toEqual(['mcpServers']);
    await vi.waitFor(() =>
      expect(allByText('MCP 分配 — worker-a')).toHaveLength(0),
    );
    expect(onChanged).toHaveBeenCalledTimes(1);
    // 合并视图刷新：初次挂载 1 次 + 保存成功后 1 次。
    await vi.waitFor(() =>
      expect(mocks.fetchWorkerMcp).toHaveBeenCalledTimes(2),
    );
  });

  it('keeps the dialog open and shows the backend message when save fails', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: true,
      items: [],
    } satisfies WorkerMcpResult);
    mocks.updateWorker.mockRejectedValue(
      new ApiError(
        'forbidden: 需要团队管理员才能修改 mcpServers',
        403,
        'PUT /workers/worker-a',
      ),
    );
    const onChanged = vi.fn();

    renderPanel(CTX7, { canEdit: true, onChanged });

    userClick(await findButton('编辑分配'));
    userClick(await findButton('保存'));

    const message = await findByText(
      /forbidden: 需要团队管理员才能修改 mcpServers/,
    );
    expect(message.isConnected).toBe(true);
    expect(getByText('MCP 分配 — worker-a').isConnected).toBe(true);
    expect(onChanged).not.toHaveBeenCalled();
    expect(mocks.fetchWorkerMcp).toHaveBeenCalledTimes(1);
  });

  it('does not write anything when the dialog is cancelled', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: true,
      items: [],
    } satisfies WorkerMcpResult);

    renderPanel(CTX7, { canEdit: true });

    userClick(await findButton('编辑分配'));
    userClick(await findButton('取消'));

    await vi.waitFor(() =>
      expect(allByText('MCP 分配 — worker-a')).toHaveLength(0),
    );
    expect(mocks.updateWorker).not.toHaveBeenCalled();
  });
});

describe('WorkerMcpPanel：canEdit 门控与降级文案', () => {
  it('canEdit=false：没有编辑入口、没有弹窗、行内说明仍在；刷新只重拉自注册一路', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: true,
      items: [],
    } satisfies WorkerMcpResult);

    renderPanel(CTX7, { canEdit: false });

    await findByText('ctx7');
    expect(allButtons('编辑分配')).toHaveLength(0);
    expect(queryAll('[role="dialog"]')).toHaveLength(0);
    expect(getByText('可在上方编辑').isConnected).toBe(true);
    expect(queryAll('button').map((el) => norm(el.textContent))).toEqual([
      '刷新',
    ]);

    userClick(getButton('刷新'));
    await vi.waitFor(() =>
      expect(mocks.fetchWorkerMcp).toHaveBeenCalledTimes(2),
    );
    expect(mocks.fetchWorkerMcp).toHaveBeenLastCalledWith('worker-a');
    expect(mocks.updateWorker).not.toHaveBeenCalled();
  });

  it('canEdit=true：编辑入口为 h-11 触控高度，位于刷新之前', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: true,
      items: [],
    } satisfies WorkerMcpResult);

    renderPanel(CTX7, { canEdit: true });

    const edit = await findButton('编辑分配');
    expect(edit.className).toContain('h-11');
    expect(queryAll('button').map((el) => norm(el.textContent))).toEqual([
      '编辑分配',
      '刷新',
    ]);
  });

  it.each([
    ['no_token', '未配置 controller 凭据，暂不能读取 worker 自注册 MCP'],
    [
      'unsupported',
      '当前部署或运行时不支持读取 worker 自注册 MCP，仅显示 CRD 声明',
    ],
    ['weird', '读取 worker 自注册 MCP 失败（weird），仅显示 CRD 声明'],
    [undefined, '读取 worker 自注册 MCP 失败（unknown），仅显示 CRD 声明'],
  ])('降级原因 %s → 对应 info 文案，不显示空态', async (reason, text) => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: false,
      reason,
      items: [],
    } as WorkerMcpResult);

    renderPanel();

    const info = await findByText(text);
    expect(info.isConnected).toBe(true);
    expect(allByText('无 MCP server')).toHaveLength(0);
  });

  it('加载中文案与刷新禁用；停用徽章、transport 徽章、无端点占位', async () => {
    let release: (value: WorkerMcpResult) => void = () => {};
    mocks.fetchWorkerMcp.mockReturnValue(
      new Promise<WorkerMcpResult>((resolve) => {
        release = resolve;
      }),
    );

    renderPanel();

    const loading = await findByText('自注册 MCP 加载中…');
    expect(loading.isConnected).toBe(true);
    expect(getButton('刷新').disabled).toBe(true);
    release({
      available: true,
      items: [{ name: 'off', enabled: false, transport: 'sse' }],
    } as WorkerMcpResult);
    const stopped = await findByText('停用');
    expect(stopped.isConnected).toBe(true);
    expect(getByText('sse').isConnected).toBe(true);
    expect(getByText('（无端点）').isConnected).toBe(true);
    expect(getButton('刷新').disabled).toBe(false);
  });

  it('保存进行中：保存 / 取消禁用，按钮文案「保存中…」，重复点击只发一次', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: true,
      items: [],
    } satisfies WorkerMcpResult);
    let release: (value: unknown) => void = () => {};
    mocks.updateWorker.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );

    renderPanel(CTX7, { canEdit: true });

    userClick(await findButton('编辑分配'));
    userClick(await findButton('保存'));
    const busy = await findButton('保存中…');
    expect(busy.disabled).toBe(true);
    expect(getButton('取消').disabled).toBe(true);
    userClick(busy);
    release({ name: 'worker-a' });
    await vi.waitFor(() =>
      expect(allByText('MCP 分配 — worker-a')).toHaveLength(0),
    );
    expect(mocks.updateWorker).toHaveBeenCalledTimes(1);
  });

  it('失败后重开弹窗：错误清空，草稿回到 declared', async () => {
    mocks.fetchWorkerMcp.mockResolvedValue({
      available: true,
      items: [],
    } satisfies WorkerMcpResult);
    mocks.updateWorker.mockRejectedValue(new ApiError('nope', 400, 'PUT'));

    renderPanel(CTX7, { canEdit: true });

    userClick(await findButton('编辑分配'));
    userClick(await findButton('保存'));
    await findByText(/nope/);
    userClick(getButton('取消'));
    await vi.waitFor(() =>
      expect(allByText('MCP 分配 — worker-a')).toHaveLength(0),
    );
    userClick(getButton('编辑分配'));
    await findByText('MCP 分配 — worker-a');
    expect(allByText(/nope/)).toHaveLength(0);
    expect(getButton(/1 个 MCP 服务器已选择/).isConnected).toBe(true);
  });
});
