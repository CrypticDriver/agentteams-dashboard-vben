import type { ManagerResponse } from '@/lib/agentteams-api';

import {
  cleanup,
  mountHost,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { ApiError } from '@/lib/api-error';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ManagerDrawer from './manager-drawer.vue';

// 移植自原版 manager-drawer.test.tsx（20 条用例一一对应）。
// 查询辅助按 testing-library 的语义写：getBy* 必须恰好命中一个，
// 按钮的可访问名 = aria-label，否则取文字。

const mocks = vi.hoisted(() => ({
  updateManagerAsync: vi.fn(),
  restartManager: vi.fn(),
  updateManagerModel: vi.fn(),
  getManagerLogs: vi.fn(),
  fetchManagerFull: vi.fn(),
  invalidateManagerDetail: vi.fn(),
}));

vi.mock('@/hooks/use-agentteams-mutations', async () => {
  const { ref } = await import('vue');
  return {
    useUpdateManager: () => ({
      mutate: vi.fn(),
      mutateAsync: mocks.updateManagerAsync,
      isPending: ref(false),
    }),
  };
});

vi.mock('@/lib/agentteams-api', () => ({
  agentteamsApi: {
    restartManager: mocks.restartManager,
    updateManagerModel: mocks.updateManagerModel,
    getManagerLogs: mocks.getManagerLogs,
  },
}));

vi.mock('@/lib/manager-detail', () => ({
  fetchManagerFull: mocks.fetchManagerFull,
  invalidateManagerDetail: mocks.invalidateManagerDetail,
}));

vi.mock('@/hooks/use-skill-center', async () => {
  const { ref } = await import('vue');
  return {
    useSkills: () => ({
      data: ref({
        skills: [
          {
            name: 'sk-catalog',
            description: '目录技能',
            source: 'custom',
            version: '1',
            fileCount: 1,
            createdAt: '',
          },
        ],
        total: 1,
      }),
    }),
  };
});

vi.mock('@/core/toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

const baseManager = {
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
} as unknown as ManagerResponse;

function managerWith(
  overrides: Partial<ManagerResponse> = {},
): ManagerResponse {
  return { ...baseManager, ...overrides };
}

function fullManager(): ManagerResponse {
  return managerWith({
    soul: 'old soul',
    agents: 'rules',
    skills: ['old-skill'],
    mcpServers: [{ name: 'ctx7', url: 'http://mcp', transport: 'http' }],
    env: { A: '1' },
    config: { heartbeatInterval: '15m' },
  });
}

// 与原版 render() 一样同步返回：挂载后不等待，「读回全量详情」之前的断言
// （休眠 / 唤醒、私聊入口）看到的是传入的 manager。
function renderDrawer(
  manager: ManagerResponse = fullManager(),
  options: {
    onDm?: (_mxid: string, _roomId?: string) => void;
    onEdit?: (_m: ManagerResponse) => void;
    userLevel?: number;
  } = {},
) {
  mountHost({
    components: { ManagerDrawer },
    setup: () => ({
      manager,
      noop: vi.fn(),
      onDm: options.onDm,
      onEdit: options.onEdit,
      userLevel: options.userLevel ?? 3,
    }),
    template: `
      <ManagerDrawer
        :manager="manager"
        :model-options="[]"
        :user-level="userLevel"
        :on-edit="onEdit"
        :on-dm="onDm"
        @update:open="noop"
        @changed="noop"
      />`,
  });
  return { unmount: cleanup };
}

type Matcher = RegExp | string;

function matches(matcher: Matcher, text: string): boolean {
  return typeof matcher === 'string' ? text === matcher : matcher.test(text);
}

function normalize(text: null | string | undefined): string {
  return (text ?? '').replaceAll(/\s+/g, ' ').trim();
}

/** 元素自身文本节点拼起来的文字（不含子元素），同 testing-library 的 byText。 */
function ownText(el: Element): string {
  return normalize(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(''),
  );
}

function queryAllByText(
  matcher: Matcher,
  root: ParentNode = document,
): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('*')].filter((el) => {
    const text = ownText(el);
    return text !== '' && matches(matcher, text);
  });
}

function getByText(matcher: Matcher, root: ParentNode = document): HTMLElement {
  const found = queryAllByText(matcher, root);
  if (found.length !== 1) {
    throw new Error(`文字 ${String(matcher)} 命中 ${found.length} 个元素`);
  }
  return found[0] as HTMLElement;
}

function queryAllButtons(
  name: Matcher,
  root: ParentNode = document,
): HTMLButtonElement[] {
  return [...root.querySelectorAll<HTMLButtonElement>('button')].filter((el) =>
    matches(name, el.getAttribute('aria-label') ?? normalize(el.textContent)),
  );
}

function queryButton(name: Matcher): HTMLButtonElement | null {
  return queryAllButtons(name)[0] ?? null;
}

function getButton(name: Matcher, root: ParentNode = document) {
  const found = queryAllButtons(name, root);
  if (found.length !== 1) {
    throw new Error(`按钮 ${String(name)} 命中 ${found.length} 个元素`);
  }
  return found[0] as HTMLButtonElement;
}

function queryAllByRole(role: string): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(`[role="${role}"]`)];
}

function getByRole(role: string): HTMLElement {
  const found = queryAllByRole(role);
  if (found.length !== 1) {
    throw new Error(`role=${role} 命中 ${found.length} 个元素`);
  }
  return found[0] as HTMLElement;
}

function getByLabelText(text: string): HTMLInputElement | HTMLTextAreaElement {
  const found = new Set<Element>(
    document.querySelectorAll(`[aria-label="${text}"]`),
  );
  for (const label of document.querySelectorAll('label')) {
    if (normalize(label.textContent) !== text) continue;
    const target = document.querySelector(
      `[id="${label.getAttribute('for') ?? ''}"]`,
    );
    if (target) found.add(target);
  }
  if (found.size !== 1) {
    throw new Error(`标签 ${text} 命中 ${found.size} 个元素`);
  }
  return [...found][0] as HTMLInputElement | HTMLTextAreaElement;
}

async function find<T>(get: () => T): Promise<T> {
  return vi.waitFor(get);
}

async function click(el: Element) {
  userClick(el);
  await settle();
}

async function change(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string,
) {
  typeInto(el, value);
  await settle(0);
}

beforeEach(() => {
  mocks.updateManagerAsync.mockResolvedValue({});
  mocks.restartManager.mockResolvedValue({ success: true });
  mocks.updateManagerModel.mockResolvedValue({});
  mocks.getManagerLogs.mockResolvedValue([]);
  mocks.fetchManagerFull.mockResolvedValue(fullManager());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('ManagerDrawer', () => {
  it('renders the sheet header, status card and config summaries', async () => {
    renderDrawer();

    expect(
      document.querySelector('[data-testid="manager-drawer"]'),
    ).not.toBeNull();
    expect(getByText('manager-a')).toBeTruthy();
    expect(getByText('Manager')).toBeTruthy();
    expect(getByText('State')).toBeTruthy();
    expect(getByText('个人房间')).toBeTruthy();

    // full spec read back after mount → summaries stop saying「加载中…」
    expect(await find(() => getByText('8 字符'))).toBeTruthy();
    expect(getByText('5 字符')).toBeTruthy();
    expect(getByText('old-skill')).toBeTruthy();
    expect(getByText('ctx7')).toBeTruthy();
    expect(getByText('1 项')).toBeTruthy();
  });

  it('shows 休眠 for a running Manager and 唤醒 for a sleeping one', async () => {
    const { unmount } = renderDrawer(managerWith({ state: 'Running' }));
    expect(getButton('休眠')).toBeTruthy();
    unmount();

    renderDrawer(managerWith({ state: 'Sleeping' }));
    expect(getButton('唤醒')).toBeTruthy();
  });

  it('sends the desired state on 休眠 / 唤醒', async () => {
    const { unmount } = renderDrawer(managerWith({ state: 'Running' }));
    await click(getButton('休眠'));
    await vi.waitFor(() =>
      expect(mocks.updateManagerAsync).toHaveBeenCalledWith({
        name: 'manager-a',
        data: { state: 'Sleeping' },
      }),
    );
    unmount();

    mocks.updateManagerAsync.mockClear();
    renderDrawer(managerWith({ state: 'Sleeping' }));
    await click(getButton('唤醒'));
    await vi.waitFor(() =>
      expect(mocks.updateManagerAsync).toHaveBeenCalledWith({
        name: 'manager-a',
        data: { state: 'Running' },
      }),
    );
  });

  it('restarts only after the confirmation dialog', async () => {
    renderDrawer();
    expect(mocks.restartManager).not.toHaveBeenCalled();

    await click(getButton('重启'));
    const dialog = await find(() => getByRole('alertdialog'));
    expect(getByText('重启 Manager manager-a？', dialog)).toBeTruthy();

    await click(getButton('重启', dialog));
    await vi.waitFor(() =>
      expect(mocks.restartManager).toHaveBeenCalledWith('manager-a'),
    );
  });

  it('saves the model through updateManagerModel', async () => {
    renderDrawer();
    await click(getButton('模型配置'));

    const input = await find(() => getByLabelText('请求模型别名'));
    await change(input, 'team-chat-v2');
    await click(getButton('保存'));

    await vi.waitFor(() =>
      expect(mocks.updateManagerModel).toHaveBeenCalledWith(
        'manager-a',
        'team-chat-v2',
        undefined,
      ),
    );
  });

  it('edits SOUL.md after confirmation', async () => {
    renderDrawer();
    await click(await find(() => getButton('SOUL.md')));

    const textarea = await find(() => getByLabelText('SOUL.md 内容'));
    expect(textarea.value).toBe('old soul');
    await change(textarea, 'new soul');
    await click(getButton('保存'));

    const confirm = await find(() => getByRole('alertdialog'));
    await click(getButton('确认保存', confirm));

    await vi.waitFor(() =>
      expect(mocks.updateManagerAsync).toHaveBeenCalledWith({
        name: 'manager-a',
        data: { soul: 'new soul' },
      }),
    );
  });

  it('refuses to clear an existing document with an empty draft', async () => {
    renderDrawer();
    await click(await find(() => getButton('AGENTS.md')));

    const textarea = await find(() => getByLabelText('AGENTS.md 内容'));
    await change(textarea, '   ');
    await click(getButton('保存'));

    const alert = await find(() => getByRole('alert'));
    expect(alert.textContent).toContain('空内容无法清除既有值');
    expect(mocks.updateManagerAsync).not.toHaveBeenCalled();
    expect(queryAllByRole('alertdialog')).toEqual([]);
  });

  it('saves skills as a full replacement', async () => {
    renderDrawer();
    await click(await find(() => getButton('Skills')));

    const input = await find(() => getByLabelText('添加技能名'));
    await change(input, 'new-skill');
    await click(getButton('添加'));
    await click(getButton('保存'));

    await vi.waitFor(() =>
      expect(mocks.updateManagerAsync).toHaveBeenCalledWith({
        name: 'manager-a',
        data: { skills: ['old-skill', 'new-skill'] },
      }),
    );
  });

  it('validates MCP rows before saving', async () => {
    renderDrawer();
    await click(await find(() => getButton('MCP Servers')));

    await click(getButton('添加'));
    await change(getByLabelText('MCP name 2'), 'only-name');
    await click(getButton('保存'));

    const alert = await find(() => getByRole('alert'));
    expect(alert.textContent).toContain('存在未完成行');
    expect(mocks.updateManagerAsync).not.toHaveBeenCalled();

    await change(getByLabelText('MCP url 2'), 'http://other-mcp');
    await click(getButton('保存'));

    await vi.waitFor(() =>
      expect(mocks.updateManagerAsync).toHaveBeenCalledWith({
        name: 'manager-a',
        data: {
          mcpServers: [
            { name: 'ctx7', url: 'http://mcp', transport: 'http' },
            { name: 'only-name', url: 'http://other-mcp' },
          ],
        },
      }),
    );
  });

  it('saves env and flags it as not applied when the controller does not echo it', async () => {
    renderDrawer();
    await click(await find(() => getButton('Env')));

    await change(getByLabelText('变量值 1'), '2');
    await click(getButton('保存'));

    await vi.waitFor(() =>
      expect(mocks.updateManagerAsync).toHaveBeenCalledWith({
        name: 'manager-a',
        data: { env: { A: '2' } },
      }),
    );
    expect(await find(() => getByText(/Env 未生效/))).toBeTruthy();
  });

  it('saves the Manager-only config as a whole object', async () => {
    renderDrawer();
    const heartbeat = await find(() => getByLabelText('心跳间隔'));
    expect(heartbeat.value).toBe('15m');

    await change(heartbeat, '30m');
    await click(getButton('保存配置'));

    await vi.waitFor(() =>
      expect(mocks.updateManagerAsync).toHaveBeenCalledWith({
        name: 'manager-a',
        data: {
          config: {
            heartbeatInterval: '30m',
            workerIdleTimeout: '',
            notifyChannel: '',
          },
        },
      }),
    );
  });

  it('surfaces a readable hint when the controller rejects the operation (403)', async () => {
    mocks.restartManager.mockRejectedValueOnce(
      new ApiError('denied', 403, '/restart'),
    );
    renderDrawer();

    await click(getButton('重启'));
    const dialog = await find(() => getByRole('alertdialog'));
    await click(getButton('重启', dialog));

    const alert = await find(() => getByRole('alert'));
    expect(alert.textContent).toContain('L1 管理员权限');
  });

  it('is read-only without L1 (dashboard level 3)', async () => {
    renderDrawer(managerWith({ soul: 'x' }), { userLevel: 2 });

    expect(queryButton('休眠')).toBeNull();
    expect(queryButton('重启')).toBeNull();
    expect(getByText(/只读：编辑 Manager 配置需要 L1 管理员权限/)).toBeTruthy();
    expect(getButton('模型配置').disabled).toBe(true);
    expect(queryButton(/容器日志/)).toBeNull();
    expect(getByLabelText('心跳间隔').disabled).toBe(true);
  });

  it('shows the DM entry only with an MXID and forwards the target', async () => {
    const onDm = vi.fn();
    const { unmount } = renderDrawer(
      managerWith({ matrixUserID: '', roomID: '' }),
      { onDm },
    );
    expect(queryButton('私聊')).toBeNull();
    unmount();

    renderDrawer(managerWith(), { onDm });
    await click(getButton('私聊'));
    expect(onDm).toHaveBeenCalledWith('@manager-a:hs', '!dm-manager-a:hs');
  });

  it('exposes the edit entry to the list-page dialog', async () => {
    const onEdit = vi.fn();
    renderDrawer(managerWith(), { onEdit });
    await click(getButton('编辑'));
    expect(onEdit).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'manager-a' }),
    );
  });
});

describe('ManagerDrawer container logs', () => {
  it('loads on demand (no polling) and renders lines', async () => {
    mocks.getManagerLogs.mockResolvedValue([
      {
        timestamp: '2026-11-08T10:00:00Z',
        level: 'info',
        component: 'manager-a',
        message: 'boot ok',
      },
    ]);
    renderDrawer();

    expect(mocks.getManagerLogs).not.toHaveBeenCalled();
    await click(getButton(/容器日志/));

    expect(await find(() => getByText(/boot ok/))).toBeTruthy();
    expect(mocks.getManagerLogs).toHaveBeenCalledTimes(1);
  });

  it('renders the empty state', async () => {
    renderDrawer();
    await click(getButton(/容器日志/));
    expect(await find(() => getByText('（无日志行）'))).toBeTruthy();
  });

  it('renders a retryable failure state and retries on demand', async () => {
    mocks.getManagerLogs.mockRejectedValueOnce(
      new ApiError('docker exploded', 502, '/logs'),
    );
    renderDrawer();

    await click(getButton(/容器日志/));
    expect(await find(() => getByText('加载失败 · 重试'))).toBeTruthy();

    mocks.getManagerLogs.mockResolvedValueOnce([
      {
        timestamp: '2026-11-08T10:00:00Z',
        level: 'info',
        component: 'manager-a',
        message: 'recovered',
      },
    ]);
    await click(getButton('加载失败 · 重试'));
    expect(await find(() => getByText(/recovered/))).toBeTruthy();
  });

  it('renders the missing-container state for a 404', async () => {
    mocks.getManagerLogs.mockRejectedValue(
      new ApiError('not found', 404, '/logs'),
    );
    renderDrawer();

    await click(getButton(/容器日志/));
    expect(await find(() => getByText(/该 Manager 暂无容器日志/))).toBeTruthy();
  });

  it('refreshes manually through the refresh button', async () => {
    renderDrawer();
    await click(getButton('刷新日志'));

    expect(await find(() => getByText('（无日志行）'))).toBeTruthy();
    expect(mocks.getManagerLogs).toHaveBeenCalledTimes(1);
  });
});
