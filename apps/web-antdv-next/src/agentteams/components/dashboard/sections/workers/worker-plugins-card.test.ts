import {
  cleanup,
  mountBody,
  queryAll,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import WorkerPluginsCard from './worker-plugins-card.vue';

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

interface Call {
  method: string;
  url: string;
}

function stubFetch(reply: () => Promise<Response> | Response): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: (init?.method ?? 'GET').toUpperCase(),
      });
      return reply();
    }),
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// 原版没有对应的测试文件；以下用例按原版实现逐分支补齐。
describe('WorkerPluginsCard（只读表）', () => {
  it('挂载只发一条 GET /workers/{name}/plugins/（apiUrl 补尾斜杠，同原版）；列表显示名称 / 版本 / 启用状态', async () => {
    const calls = stubFetch(() =>
      Response.json([
        {
          id: 'p1',
          name: 'Alpha',
          version: '1.2.3',
          enabled: true,
          description: 'alpha plugin',
        },
        { id: 'p2', enabled: false },
        {},
      ]),
    );
    mountBody(WorkerPluginsCard, { workerName: 'w 1/x' });
    expect(getByText('插件信息加载中…').isConnected).toBe(true);
    const alpha = await findByText('Alpha');
    expect(alpha.getAttribute('title')).toBe('alpha plugin');
    expect(getByText('1.2.3').isConnected).toBe(true);
    expect(getByText('已启用').isConnected).toBe(true);
    expect(allByText('未启用')).toHaveLength(2);
    expect(getByText('p2').isConnected).toBe(true);
    // 名称与 id 都缺 → '-'；版本缺 → '-'
    expect(allByText('-')).toHaveLength(3);
    expect(calls).toEqual([
      { url: '/api/agentteams/workers/w%201%2Fx/plugins/', method: 'GET' },
    ]);
  });

  it('响应为 { plugins: [...] } 形态同样可读', async () => {
    stubFetch(() =>
      Response.json({ plugins: [{ id: 'p1', name: 'Alpha', enabled: true }] }),
    );
    mountBody(WorkerPluginsCard, { workerName: 'w1' });
    const alpha = await findByText('Alpha');
    expect(alpha.isConnected).toBe(true);
  });

  it('空列表 → 「未安装 Worker 插件。」', async () => {
    stubFetch(() => Response.json([]));
    mountBody(WorkerPluginsCard, { workerName: 'w1' });
    const el = await findByText('未安装 Worker 插件。');
    expect(el.isConnected).toBe(true);
  });

  it.each([404, 403])('%i → 「该 Worker 未提供插件信息。」', async (status) => {
    stubFetch(() => Response.json({ error: 'nope' }, { status }));
    mountBody(WorkerPluginsCard, { workerName: 'w1' });
    const el = await findByText('该 Worker 未提供插件信息。');
    expect(el.isConnected).toBe(true);
  });

  it('其他错误（500 / 网络）→ 「插件信息读取失败，稍后重试。」', async () => {
    stubFetch(() => Response.json({ error: 'boom' }, { status: 500 }));
    mountBody(WorkerPluginsCard, { workerName: 'w1' });
    const el = await findByText('插件信息读取失败，稍后重试。');
    expect(el.isConnected).toBe(true);
    cleanup();

    stubFetch(() => {
      throw new Error('fetch failed');
    });
    mountBody(WorkerPluginsCard, { workerName: 'w1' });
    const again = await findByText('插件信息读取失败，稍后重试。');
    expect(again.isConnected).toBe(true);
  });

  it('只读：任何状态下都没有按钮、输入框、开关，且只有 GET', async () => {
    const calls = stubFetch(() =>
      Response.json([{ id: 'p1', name: 'Alpha', enabled: true }]),
    );
    mountBody(WorkerPluginsCard, { workerName: 'w1' });
    await findByText('Alpha');
    expect(
      queryAll('button, input, textarea, select, a, [role="switch"]'),
    ).toHaveLength(0);
    expect(calls.every((call) => call.method === 'GET')).toBe(true);
    expect(calls).toHaveLength(1);
  });
});
