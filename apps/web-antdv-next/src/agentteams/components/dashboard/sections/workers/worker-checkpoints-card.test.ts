import {
  cleanup,
  mountBody,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import WorkerCheckpointsCard from './worker-checkpoints-card.vue';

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

/** `screen.getByRole('button', { name })`：aria-label 优先，否则取文本。 */
function getButton(name: RegExp): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').filter((el) =>
    name.test(norm(el.getAttribute('aria-label') ?? el.textContent)),
  );
  if (found.length !== 1) {
    throw new Error(`按钮 ${String(name)} 期望命中 1 个，实际 ${found.length}`);
  }
  return found[0] as HTMLButtonElement;
}

function json(status: number, body: unknown): Response {
  return Response.json(body, { status });
}

interface Call {
  init: RequestInit | undefined;
  url: string;
}

const BASE = '/api/agentteams/workers/w1/checkpoints';
const STATUS = {
  auto_enabled: true,
  has_checkpoints: true,
  workspace_dir: '/w',
};
const SUMMARY = { total: 0, auto: 0, snapshots: 0, safety: 0, heads: 0 };

function node(index: number, extra: Record<string, unknown> = {}) {
  return {
    ref: `r${index}`,
    kind: 'auto',
    name: `n${index}`,
    subject: `subject-${index}`,
    timestamp_ms: 1_700_000_000_000 + index,
    is_head: false,
    ...extra,
  };
}

function stubRoutes(
  routes: { graph: () => Response; status: () => Response },
  calls: Call[] = [],
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      return url.endsWith('/status') ? routes.status() : routes.graph();
    }),
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WorkerCheckpointsCard', () => {
  it('degrades to 不支持 on 404', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(404, {})),
    );
    mountBody(WorkerCheckpointsCard, { workerName: 'w1' });
    const el = await findByText(/不支持检查点读取/);
    expect(el.isConnected).toBe(true);
  });

  it('degrades to 不可用 on 502', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(502, { error: 'requires QwenPaw 2.1' })),
    );
    mountBody(WorkerCheckpointsCard, { workerName: 'w1' });
    const el = await findByText(/检查点暂不可用/);
    expect(el.isConnected).toBe(true);
  });

  it('shows the empty state', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/status'))
          return json(200, {
            auto_enabled: true,
            has_checkpoints: false,
            workspace_dir: '/w',
          });
        return json(200, {
          nodes: [],
          summary: { total: 0, auto: 0, snapshots: 0, safety: 0, heads: 0 },
        });
      }),
    );
    mountBody(WorkerCheckpointsCard, { workerName: 'w1' });
    const el = await findByText(/暂无检查点/);
    expect(el.isConnected).toBe(true);
  });

  it('lists checkpoint nodes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/status'))
          return json(200, {
            auto_enabled: true,
            has_checkpoints: true,
            workspace_dir: '/w',
          });
        return json(200, {
          nodes: [
            {
              ref: 'r1',
              kind: 'auto',
              name: 'a',
              subject: '处理工单',
              timestamp_ms: 1_700_000_000_000,
              is_head: true,
            },
          ],
          summary: { total: 1, auto: 1, snapshots: 0, safety: 0, heads: 1 },
        });
      }),
    );
    mountBody(WorkerCheckpointsCard, { workerName: 'w1' });
    const el = await findByText('处理工单');
    expect(el.isConnected).toBe(true);
    expect(getByText('HEAD').isConnected).toBe(true);
  });
});

describe('WorkerCheckpointsCard：只读与降级边界', () => {
  it('只发两条 GET（status + graph?limit=20，no-store），没有任何写请求和写入口', async () => {
    const calls = stubRoutes({
      status: () => json(200, STATUS),
      graph: () =>
        json(200, {
          nodes: [node(1, { is_head: true })],
          summary: { ...SUMMARY, total: 1, auto: 1, heads: 1 },
        }),
    });
    mountBody(WorkerCheckpointsCard, { workerName: 'w 1/x' });
    expect(getByText('检查点加载中…').isConnected).toBe(true);
    await findByText('subject-1');
    expect(calls.map((call) => call.url)).toEqual([
      '/api/agentteams/workers/w%201%2Fx/checkpoints/status',
      '/api/agentteams/workers/w%201%2Fx/checkpoints/graph?limit=20',
    ]);
    for (const call of calls) expect(call.init).toEqual({ cache: 'no-store' });
    expect(queryAll('button, input, textarea, [role="switch"]')).toHaveLength(
      0,
    );
  });

  it.each([403, 405])('graph 一路 %i → 不支持', async (status) => {
    stubRoutes({
      status: () => json(200, STATUS),
      graph: () => json(status, {}),
    });
    mountBody(WorkerCheckpointsCard, { workerName: 'w1' });
    const el = await findByText(
      '该 Controller 不支持检查点读取（需 QwenPaw ≥ 2.1）。',
    );
    expect(el.isConnected).toBe(true);
  });

  it('503 → 不可用全文', async () => {
    stubRoutes({
      status: () => json(503, {}),
      graph: () => json(200, { nodes: [] }),
    });
    mountBody(WorkerCheckpointsCard, { workerName: 'w1' });
    const el = await findByText(
      '检查点暂不可用（Worker 未运行或运行时不支持）。',
    );
    expect(el.isConnected).toBe(true);
  });

  it('其他非 2xx → 错误横幅（body.error 优先，否则 HTTP n）+ 重试重新读取', async () => {
    let failing = true;
    const calls = stubRoutes({
      status: () =>
        failing ? json(500, { error: 'boom' }) : json(200, STATUS),
      graph: () => json(200, { nodes: [node(1)], summary: SUMMARY }),
    });
    mountBody(WorkerCheckpointsCard, { workerName: 'w1' });
    await findByText('检查点读取失败：boom');
    failing = false;
    userClick(getButton(/重试/));
    await findByText('subject-1');
    expect(calls.map((call) => call.url)).toEqual([
      `${BASE}/status`,
      `${BASE}/graph?limit=20`,
      `${BASE}/status`,
      `${BASE}/graph?limit=20`,
    ]);
  });

  it('graph 500 且 status 正常 → 详情回落为 status 的 HTTP 码', async () => {
    stubRoutes({
      status: () => json(200, STATUS),
      graph: () => json(500, { error: 'graph down' }),
    });
    mountBody(WorkerCheckpointsCard, { workerName: 'w1' });
    const el = await findByText('检查点读取失败：HTTP 200');
    expect(el.isConnected).toBe(true);
  });

  it('网络错误 → 错误横幅带 message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('fetch failed');
      }),
    );
    mountBody(WorkerCheckpointsCard, { workerName: 'w1' });
    const el = await findByText('检查点读取失败：fetch failed');
    expect(el.isConnected).toBe(true);
  });

  it('空态：自动快照未开启的文案', async () => {
    stubRoutes({
      status: () => json(200, { ...STATUS, auto_enabled: false }),
      graph: () => json(200, { nodes: [], summary: SUMMARY }),
    });
    mountBody(WorkerCheckpointsCard, { workerName: 'w1' });
    const el = await findByText('暂无检查点（自动快照未开启）。');
    expect(el.isConnected).toBe(true);
  });

  it('列表：汇总徽章、已截断、最多 8 行、标题回落、工作区目录', async () => {
    stubRoutes({
      status: () => json(200, { ...STATUS, workspace_dir: '/data/ws' }),
      graph: () =>
        json(200, {
          nodes: [
            node(1, { subject: '', name: 'only-name' }),
            node(2, { subject: '', name: '', kind: '' }),
            ...Array.from({ length: 8 }, (_, index) => node(index + 3)),
          ],
          summary: { total: 10, auto: 7, snapshots: 3, safety: 0, heads: 1 },
          truncated: true,
        }),
    });
    mountBody(WorkerCheckpointsCard, { workerName: 'w1' });
    await findByText('only-name');
    expect(getByText('共 10').isConnected).toBe(true);
    expect(getByText('自动 7').isConnected).toBe(true);
    expect(getByText('快照 3').isConnected).toBe(true);
    expect(getByText('自动快照已开启 · 已截断').isConnected).toBe(true);
    expect(queryAll('li')).toHaveLength(8);
    expect(getByText('r2').isConnected).toBe(true);
    expect(allByText('subject-10')).toHaveLength(0);
    expect(getByText('/data/ws').getAttribute('title')).toBe('/data/ws');
    expect(allByText('HEAD')).toHaveLength(0);
  });

  it('graph 缺 nodes/summary → 按空处理', async () => {
    stubRoutes({
      status: () => json(200, STATUS),
      graph: () => json(200, {}),
    });
    mountBody(WorkerCheckpointsCard, { workerName: 'w1' });
    const el = await findByText(
      '暂无检查点（自动快照已开启，执行一轮后出现）。',
    );
    expect(el.isConnected).toBe(true);
  });
});
