import {
  cleanup,
  mountBody,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerRestartEffectivePanel from './worker-restart-effective-panel.vue';

// 原版的 sonner toast 在没有 <Toaster /> 时不进 DOM；这里的 toast 会把文案渲染
// 进 body，和面板内的同文案撞车，所以换成记录调用的替身（顺带断言 toast）。
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('@/core/toast', () => ({ toast: toastMock }));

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

const originalFetch = globalThis.fetch;

interface Reply {
  body: unknown;
  status?: number;
}
let getReplies: Reply[] = [];
let postReplies: Reply[] = [];
let getCalls: string[] = [];
let postCalls: string[] = [];
let inits: Array<RequestInit | undefined> = [];

function reply({ body, status = 200 }: Reply): Response {
  return Response.json(body, { status });
}

function stubFetch() {
  getCalls = [];
  postCalls = [];
  inits = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      inits.push(init);
      if (method === 'POST') {
        postCalls.push(url);
        const next = postReplies.shift() ?? {
          body: { name: 'w1', phase: 'Running' },
        };
        return reply(next);
      }
      getCalls.push(url);
      // Keep the last reply for any follow-up read (refresh / post-restart).
      const next = getReplies.length > 1 ? getReplies.shift() : getReplies[0];
      return reply(next as Reply);
    }),
  );
}

const PENDING = {
  runtime: 'openclaw',
  rev: 'rev-1',
  values: {},
  applied: 'pending',
  pendingRestart: ['gateway.port', 'channels.telegram.enabled'],
};

const APPLIED = {
  runtime: 'openclaw',
  rev: 'rev-2',
  values: {},
  applied: 'applied',
  pendingRestart: [],
};

function renderPanel(workerName = 'w1') {
  return mountBody(WorkerRestartEffectivePanel, { workerName });
}

beforeEach(() => {
  toastMock.error.mockReset();
  toastMock.success.mockReset();
  postReplies = [];
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  globalThis.fetch = originalFetch;
});

describe('WorkerRestartEffectivePanel', () => {
  it('shows the restart button (44px) when a saved write is pending', async () => {
    getReplies = [{ body: PENDING }];
    stubFetch();
    renderPanel();

    const pending = await findByText('已保存，待重启生效');
    expect(pending.isConnected).toBe(true);
    expect(getByText('gateway.port').isConnected).toBe(true);
    expect(getByText('channels.telegram.enabled').isConnected).toBe(true);
    expect(getCalls[0]).toContain('/api/agentteams/members/w1/config');

    const button = getButton('重启生效');
    expect(button.classList.contains('h-11')).toBe(true);
  });

  it('does not offer a restart when the config is already applied', async () => {
    getReplies = [{ body: APPLIED }];
    stubFetch();
    renderPanel();

    const applied = await findByText('运行时配置已生效，无需重启。');
    expect(applied.isConnected).toBe(true);
    expect(allButtons('重启生效')).toHaveLength(0);
  });

  it('restarts through the controller proxy and refreshes the verdict', async () => {
    getReplies = [{ body: PENDING }, { body: APPLIED }];
    postReplies = [{ body: { name: 'w1', phase: 'Running' } }];
    stubFetch();
    renderPanel();

    userClick(await findButton('重启生效'));

    await vi.waitFor(() =>
      expect(postCalls).toContain(
        '/api/agentteams/workers/w1/runtime-config/restart/',
      ),
    );
    const done = await findByText(/重启完成（phase=Running）/);
    expect(done.isConnected).toBe(true);
    await vi.waitFor(() => expect(getCalls.length).toBeGreaterThanOrEqual(2));
    expect(allButtons('重启生效')).toHaveLength(0);
  });

  it('reports a 409 restart as a concurrent-update conflict', async () => {
    getReplies = [{ body: PENDING }];
    postReplies = [{ body: { message: 'conflict' }, status: 409 }];
    stubFetch();
    renderPanel();

    userClick(await findButton('重启生效'));
    const conflict = await findByText(/正在被其他操作更新/);
    expect(conflict.isConnected).toBe(true);
  });

  it('reports a 404 restart as a missing worker', async () => {
    getReplies = [{ body: PENDING }];
    postReplies = [{ body: { message: 'worker not found' }, status: 404 }];
    stubFetch();
    renderPanel();

    userClick(await findButton('重启生效'));
    const missing = await findByText(/不存在或已被删除/);
    expect(missing.isConnected).toBe(true);
  });

  it('degrades a 404 config read to the upgrade placeholder', async () => {
    getReplies = [{ body: { message: 'not found' }, status: 404 }];
    stubFetch();
    renderPanel();

    const placeholder = await findByText(/Controller 升级后自动生效/);
    expect(placeholder.isConnected).toBe(true);
  });

  it('degrades 409 / 503 to neutral runtime and mode placeholders', async () => {
    getReplies = [{ body: { error: 'runtime_unknown' }, status: 409 }];
    stubFetch();
    const first = renderPanel();
    const runtime = await findByText(/暂不支持配置生效检测/);
    expect(runtime.isConnected).toBe(true);
    first.unmount();

    getReplies = [{ body: { error: 'embedded only' }, status: 503 }];
    stubFetch();
    renderPanel();
    const mode = await findByText(/需嵌入式模式/);
    expect(mode.isConnected).toBe(true);
  });
});

describe('WorkerRestartEffectivePanel：重启后实际生效与失败回落', () => {
  it('POST runtime-config/restart（无 body）→ 重读 members/{name}/config → 显示已生效；toast 成功', async () => {
    getReplies = [{ body: PENDING }, { body: APPLIED }];
    postReplies = [{ body: { name: 'w 1/x', phase: 'Running' } }];
    stubFetch();
    renderPanel('w 1/x');

    userClick(await findButton('重启生效'));
    const done = await findByText(
      '重启完成（phase=Running），运行时配置已生效',
    );
    expect(done.className).toBe(
      'text-xs text-emerald-600 dark:text-emerald-400',
    );
    expect(getCalls).toEqual([
      '/api/agentteams/members/w%201%2Fx/config/',
      '/api/agentteams/members/w%201%2Fx/config/',
    ]);
    expect(postCalls).toEqual([
      '/api/agentteams/workers/w%201%2Fx/runtime-config/restart/',
    ]);
    expect(inits).toEqual([
      { cache: 'no-store' },
      { method: 'POST' },
      { cache: 'no-store' },
    ]);
    expect(getByText('已生效').isConnected).toBe(true);
    expect(getByText('运行时配置已生效，无需重启。').isConnected).toBe(true);
    expect(allByText('已保存，待重启生效')).toHaveLength(0);
    expect(toastMock.success).toHaveBeenCalledExactlyOnceWith(
      '已触发重启，运行时配置将重新加载',
    );
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it('phase 缺失 → phase=unknown', async () => {
    getReplies = [{ body: PENDING }, { body: APPLIED }];
    postReplies = [{ body: { name: 'w1' } }];
    stubFetch();
    renderPanel();

    userClick(await findButton('重启生效'));
    const done = await findByText(
      '重启完成（phase=unknown），运行时配置已生效',
    );
    expect(done.isConnected).toBe(true);
  });

  it('重启后仍 pending → 琥珀提示，重启按钮保留', async () => {
    getReplies = [{ body: PENDING }];
    stubFetch();
    renderPanel();

    userClick(await findButton('重启生效'));
    const warn = await findByText(
      '重启已触发，但仍有未生效配置——请检查 Worker 日志或稍后刷新',
    );
    expect(warn.className).toBe('text-xs text-amber-600 dark:text-amber-400');
    expect(getButton('重启生效').disabled).toBe(false);
    expect(toastMock.success).toHaveBeenCalledTimes(1);
  });

  it('重启后状态重读失败 → 回到错误横幅（同原版：提示语随横幅分支不显示）', async () => {
    getReplies = [
      { body: PENDING },
      { body: { message: 'boom' }, status: 500 },
    ];
    stubFetch();
    renderPanel();

    userClick(await findButton('重启生效'));
    const banner = await findByText('配置生效状态加载失败：boom');
    expect(banner.isConnected).toBe(true);
    expect(allByText(/重启已触发/)).toHaveLength(0);
    expect(toastMock.success).toHaveBeenCalledTimes(1);
  });

  it.each([
    [409, 'Worker 正在被其他操作更新，请稍后重试'],
    [404, 'Worker 不存在或已被删除，请刷新列表后重试'],
    [503, '当前部署模式不支持重启 Worker（需嵌入式模式）'],
    [500, 'upstream exploded'],
  ])(
    '重启 %i → 红色提示 + toast.error 同文案；不重读、状态不变、可再点',
    async (status, text) => {
      getReplies = [{ body: PENDING }];
      postReplies = [{ body: { message: 'upstream exploded' }, status }];
      stubFetch();
      renderPanel();

      userClick(await findButton('重启生效'));
      const error = await findByText(text);
      expect(error.className).toBe('text-xs text-red-600 dark:text-red-400');
      expect(toastMock.error).toHaveBeenCalledExactlyOnceWith(text);
      expect(toastMock.success).not.toHaveBeenCalled();
      expect(getCalls).toHaveLength(1);
      expect(getByText('已保存，待重启生效').isConnected).toBe(true);
      expect(getButton('重启生效').disabled).toBe(false);
    },
  );

  it('重启进行中：按钮禁用 + 文案「重启中…」+ 刷新禁用；重复点击只发一次', async () => {
    getReplies = [{ body: PENDING }, { body: APPLIED }];
    let release: (value: Response) => void = () => {};
    const posts: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        if ((init?.method ?? 'GET').toUpperCase() === 'POST') {
          posts.push(String(input));
          return new Promise<Response>((resolve) => {
            release = resolve;
          });
        }
        const next = getReplies.length > 1 ? getReplies.shift() : getReplies[0];
        return Promise.resolve(reply(next as Reply));
      }),
    );
    renderPanel();

    userClick(await findButton('重启生效'));
    const busy = await findButton('重启中…');
    expect(busy.disabled).toBe(true);
    expect(getButton('刷新配置生效状态').disabled).toBe(true);
    userClick(busy);
    release(reply({ body: { name: 'w1', phase: 'Running' } }));
    await findByText(/重启完成/);
    expect(posts).toHaveLength(1);
  });
});

describe('WorkerRestartEffectivePanel：只读展示与加载边界', () => {
  it('已生效：只有刷新一个按钮；刷新只发 GET 并清掉旧提示', async () => {
    getReplies = [{ body: APPLIED }];
    stubFetch();
    renderPanel();

    await findByText('运行时配置已生效，无需重启。');
    expect(getByText('openclaw').isConnected).toBe(true);
    expect(
      queryAll<HTMLButtonElement>('button').map((el) =>
        el.getAttribute('aria-label'),
      ),
    ).toEqual(['刷新配置生效状态']);
    userClick(getButton('刷新配置生效状态'));
    await vi.waitFor(() => expect(getCalls).toHaveLength(2));
    expect(postCalls).toHaveLength(0);
  });

  it.each([
    ['unapplied', '未生效', true],
    ['applied-but-inactive', '已写入但未激活', false],
    ['mystery', 'mystery', false],
  ])('applied=%s → 标签「%s」，需要重启=%s', async (applied, label, needs) => {
    getReplies = [{ body: { ...APPLIED, applied } }];
    stubFetch();
    renderPanel();

    const badge = await findByText(label);
    expect(badge.isConnected).toBe(true);
    expect(allButtons('重启生效')).toHaveLength(needs ? 1 : 0);
  });

  it('pendingRestart 去重；applied=applied 但有待重启键 → 仍需重启', async () => {
    getReplies = [
      { body: { ...APPLIED, pendingRestart: ['a.b', 'a.b', 'c'] } },
    ];
    stubFetch();
    renderPanel();

    await findByText('已保存，待重启生效');
    expect(allByText('a.b')).toHaveLength(1);
    expect(getByText('c').isConnected).toBe(true);
    expect(getByText('重启是显式操作，不会自动执行。').isConnected).toBe(true);
    expect(getButton('重启生效').isConnected).toBe(true);
  });

  it('inactive 通道 → 未激活提示，不给重启', async () => {
    getReplies = [
      {
        body: {
          ...APPLIED,
          applied: 'applied-but-inactive',
          inactive: ['telegram', 'slack'],
        },
      },
    ];
    stubFetch();
    renderPanel();

    const names = await findByText('telegram, slack');
    expect(names.isConnected).toBe(true);
    expect(getByText('配置已写入，但以下通道未激活：').isConnected).toBe(true);
    expect(allButtons('重启生效')).toHaveLength(0);
  });

  it('加载中文案；读取 500 → 错误横幅 + 重试成功后进入就绪', async () => {
    getReplies = [
      { body: { message: 'boom' }, status: 500 },
      { body: APPLIED },
    ];
    stubFetch();
    renderPanel();

    expect(getByText('运行时配置生效状态加载中…').isConnected).toBe(true);
    await findByText('配置生效状态加载失败：boom');
    userClick(getButton('重试'));
    const applied = await findByText('运行时配置已生效，无需重启。');
    expect(applied.isConnected).toBe(true);
    expect(getCalls).toHaveLength(2);
  });

  it('卸载先于首个定时器触发 → 不发请求', async () => {
    getReplies = [{ body: APPLIED }];
    stubFetch();
    const wrapper = renderPanel();
    wrapper.unmount();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(getCalls).toHaveLength(0);
  });
});
