import {
  cleanup,
  mountBody,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerApprovalControl from './worker-approval-control.vue';

// 工具执行安全卡片四档（插件同款 ToolExecutionLevelCard 样式）行为测试：
// 四卡渲染 / 404 整节隐藏 / L2 403 琥珀提示 / 选卡→应用→成功更新 / 写 403 报错。

function mockFetchJson(
  responses: Array<{
    body: unknown;
    match?: (_url: string, _method: string) => boolean;
    status: number;
  }>,
) {
  const calls: Array<{ method: string; url: string }> = [];
  let i = 0;
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ url, method });
    while (i < responses.length) {
      const r = responses[i];
      i += 1;
      if (!r) continue;
      const matcher = r.match ?? (() => true);
      if (matcher(url, method)) {
        return Response.json(r.body, { status: r.status });
      }
    }
    throw new Error(`未预期的 fetch：${method} ${url}`);
  });
  return { fn, calls };
}

/** 叶子文本节点精确匹配（等价 getByText 字符串）或正则匹配。 */
function findText(matcher: RegExp | string): HTMLElement | undefined {
  return queryAll('*').find((item) => {
    const own = [...item.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .trim();
    if (!own) return false;
    return typeof matcher === 'string' ? own === matcher : matcher.test(own);
  });
}

async function waitText(matcher: RegExp | string): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const found = findText(matcher);
    if (!found) throw new Error(`找不到文本：${matcher}`);
    return found;
  });
}

async function waitButton(pattern: RegExp): Promise<HTMLButtonElement> {
  return vi.waitFor(() => {
    const found = queryAll<HTMLButtonElement>('button').find((item) =>
      pattern.test(item.textContent?.replaceAll(/\s+/g, ' ').trim() ?? ''),
    );
    if (!found) throw new Error(`找不到按钮：${pattern}`);
    return found;
  });
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WorkerApprovalControl（工具执行安全）', () => {
  it('渲染插件同款四档卡片（严格/智能/自动/关闭）+ 当前模式', async () => {
    const { fn } = mockFetchJson([
      { status: 200, body: { approval_level: 'AUTO', source: 'controller' } },
    ]);
    vi.stubGlobal('fetch', fn);
    const wrapper = mountBody(WorkerApprovalControl, { workerName: 'w1' });
    expect(await waitText('工具执行安全')).toBeTruthy();
    expect(await waitText('严格模式')).toBeTruthy();
    expect(findText('智能模式')).toBeTruthy();
    expect(findText('自动模式')).toBeTruthy();
    expect(findText('关闭模式')).toBeTruthy();
    expect(findText(/当前模式: 自动（AUTO）/)).toBeTruthy();
    expect(
      wrapper.element.querySelectorAll('svg').length,
    ).toBeGreaterThanOrEqual(5); // 4 卡 + 标题图标
  });

  it('404 → 整节隐藏（Worker 不存在/两平面均不可用）', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchJson([{ status: 404, body: { error: 'no such worker' } }]).fn,
    );
    const wrapper = mountBody(WorkerApprovalControl, { workerName: 'ghost' });
    await vi.waitFor(() =>
      expect(wrapper.element.nodeType).toBe(Node.COMMENT_NODE),
    );
    expect(document.body.textContent?.trim()).toBe('');
  });

  it('403 → L2 琥珀提示（不报错、不隐藏）', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchJson([
        { status: 403, body: { error: 'l2', l2_hint: 'L2 账号无权限读取' } },
      ]).fn,
    );
    mountBody(WorkerApprovalControl, { workerName: 'w2' });
    expect(await waitText(/L2 账号无权限读取/)).toBeTruthy();
    expect(findText('严格模式')).toBeUndefined(); // 读不到 → 不渲染卡片
  });

  it('选卡→出现应用按钮→PUT 成功→当前模式更新', async () => {
    const { fn, calls } = mockFetchJson([
      { status: 200, body: { approval_level: 'AUTO', source: 'controller' } },
      {
        status: 200,
        body: {
          ok: true,
          level: 'STRICT',
          verified: 'STRICT',
          source: 'controller',
        },
      },
    ]);
    vi.stubGlobal('fetch', fn);
    mountBody(WorkerApprovalControl, { workerName: 'w3' });
    userClick(await waitText('严格模式'));
    const applyBtn = await waitButton(/应用: 严格模式/);
    userClick(applyBtn);
    await vi.waitFor(() =>
      expect(findText(/当前模式: 严格（STRICT）/)).toBeTruthy(),
    );
    expect(
      calls.some(
        (c) => c.method === 'PUT' && c.url.includes('/workers/w3/approval'),
      ),
    ).toBe(true);
  });

  it('写 403（L2 设 OFF / team leader）→ 错误文案', async () => {
    const { fn } = mockFetchJson([
      { status: 200, body: { approval_level: 'AUTO', source: 'controller' } },
      {
        status: 403,
        body: { error: '无权限设置该级别（L2 不能设 OFF；team leader 只读）' },
      },
    ]);
    vi.stubGlobal('fetch', fn);
    mountBody(WorkerApprovalControl, { workerName: 'w4' });
    userClick(await waitText('关闭模式'));
    userClick(await waitButton(/应用: 关闭模式/));
    expect(await waitText(/无权限设置该级别/)).toBeTruthy();
  });
});
