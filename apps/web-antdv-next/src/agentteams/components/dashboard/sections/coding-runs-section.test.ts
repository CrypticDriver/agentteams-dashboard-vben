import { mount } from '@vue/test-utils';
import { ref } from 'vue';

import { cleanup, settle } from '@/components/ui/_shared/test-helpers';
import { ApiError } from '@/lib/api-error';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CodingRunsSection from './coding-runs-section.vue';

const mocks = vi.hoisted(() => ({
  useCodingRuns: vi.fn(),
  getCodingRunView: vi.fn(),
}));

vi.mock('@/hooks/use-coding-runs', () => ({
  useCodingRuns: (...a: unknown[]) => mocks.useCodingRuns(...a),
}));

vi.mock('@/lib/agentteams-api', () => {
  return {
    agentteamsApi: {
      getCodingRunView: (...a: unknown[]) => mocks.getCodingRunView(...a),
    },
  };
});

/** vue-query 的返回值各字段是 ref；与原版测试的普通对象一一对应。 */
function queryResult(overrides: Record<string, unknown> = {}) {
  const base: Record<string, unknown> = {
    data: [],
    isLoading: false,
    isFetching: false,
    error: null,
    ...overrides,
  };
  return {
    data: ref(base.data),
    isLoading: ref(base.isLoading),
    isFetching: ref(base.isFetching),
    error: ref(base.error),
    refetch: vi.fn(),
  };
}

const wrappers: Array<{ unmount: () => void }> = [];

function renderSection() {
  const wrapper = mount(CodingRunsSection, { attachTo: document.body });
  wrappers.push(wrapper);
  return wrapper;
}

// —— testing-library 等价查询 ——

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function queryByText(text: RegExp | string): HTMLElement | null {
  const all = [...document.body.querySelectorAll<HTMLElement>('*')];
  return (
    all.find((el) => {
      const own = ownText(el);
      if (own === '') return false;
      return typeof text === 'string' ? own === text : text.test(own);
    }) ?? null
  );
}

function getByText(text: RegExp | string): HTMLElement {
  const el = queryByText(text);
  if (!el) throw new Error(`找不到文本：${String(text)}`);
  return el;
}

async function waitFor<T>(fn: () => T, timeout = 2000): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      return fn();
    } catch (error) {
      if (Date.now() - start > timeout) throw error;
    }
    await settle(10);
  }
}

function findByText(text: RegExp | string): Promise<HTMLElement> {
  return waitFor(() => getByText(text));
}

function getButton(name: RegExp): HTMLElement {
  const el = [...document.querySelectorAll<HTMLElement>('button')].find((b) =>
    name.test(
      (b.getAttribute('aria-label') ?? b.textContent ?? '')
        .replaceAll(/\s+/g, ' ')
        .trim(),
    ),
  );
  if (!el) throw new Error(`找不到按钮：${String(name)}`);
  return el;
}

describe('CodingRunsSection（#146 缺口 2）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCodingRunView.mockResolvedValue({
      detail: null,
      text: 'log line 1\nlog line 2\n',
    });
  });

  afterEach(() => {
    while (wrappers.length > 0) wrappers.pop()?.unmount();
    cleanup();
  });

  it('渲染 v1 列表项（无 v2 元数据）并把 run 文件名解析成时间', () => {
    mocks.useCodingRuns.mockReturnValue(
      queryResult({
        data: [
          { task_id: 't1', run: 'run-20261015-131415.log', team: 'alpha' },
        ],
      }),
    );
    renderSection();
    expect(getByText('2026-10-15 13:14:15')).toBeTruthy();
    expect(getByText('t1')).toBeTruthy();
    expect(getByText('alpha')).toBeTruthy();
    expect(getByText('run-20261015-131415.log')).toBeTruthy();
  });

  it('渲染 v2 列表项（cli/worker/status/exit_code/size/started_at）', () => {
    mocks.useCodingRuns.mockReturnValue(
      queryResult({
        data: [
          {
            task_id: 't1',
            run: 'run-20261015-131415.log',
            team: 'alpha',
            cli: 'qwen',
            worker: 'sysdev-coder',
            status: 'ok',
            exit_code: 0,
            started_at: '2026-10-15T05:14:15Z',
            log_bytes: 2048,
          },
        ],
      }),
    );
    renderSection();
    expect(getByText('qwen')).toBeTruthy();
    expect(getByText('sysdev-coder')).toBeTruthy();
    expect(getByText('成功')).toBeTruthy();
    expect(getByText('0')).toBeTruthy();
    expect(getByText('2.0 KB')).toBeTruthy();
  });

  it('点查看日志拉取详情并展示结构化 meta 与原始日志', async () => {
    mocks.useCodingRuns.mockReturnValue(
      queryResult({
        data: [
          { task_id: 't1', run: 'run-20261015-131415.log', team: 'alpha' },
        ],
      }),
    );
    mocks.getCodingRunView.mockResolvedValue({
      detail: {
        task_id: 't1',
        run: 'run-20261015-131415.log',
        team: 'alpha',
        meta: {
          cli: 'qwen',
          worker: 'sysdev-coder',
          status: 'ok',
          exit_code: 0,
        },
        input: { prompt: 'do the thing', prompt_available: true },
        output: { transcript: 'log line 1\nlog line 2\n' },
      },
      text: 'log line 1\nlog line 2\n',
    });
    renderSection();
    getButton(/查看日志/).click();
    await waitFor(() =>
      expect(mocks.getCodingRunView).toHaveBeenCalledWith(
        't1',
        'run-20261015-131415.log',
        'alpha',
      ),
    );
    expect(await findByText('输入（Prompt）')).toBeTruthy();
    expect(getByText('do the thing')).toBeTruthy();
    expect(getByText('输出（原始日志）')).toBeTruthy();
    expect(getByText(/log line 1/)).toBeTruthy();
  });

  it('详情降级：旧 Controller 返回 text/plain 时只展示原始日志', async () => {
    mocks.useCodingRuns.mockReturnValue(
      queryResult({
        data: [
          { task_id: 't1', run: 'run-20261015-131415.log', team: 'alpha' },
        ],
      }),
    );
    renderSection();
    getButton(/查看日志/).click();
    await waitFor(() => expect(mocks.getCodingRunView).toHaveBeenCalled());
    expect(await findByText('原始日志')).toBeTruthy();
    expect(queryByText('输入（Prompt）')).toBeNull();
    expect(await findByText(/log line 1/)).toBeTruthy();
  });

  it('空列表展示空态', () => {
    mocks.useCodingRuns.mockReturnValue(queryResult({ data: [] }));
    renderSection();
    expect(getByText('暂无编码执行记录。')).toBeTruthy();
  });

  it('404 展示未部署占位', () => {
    mocks.useCodingRuns.mockReturnValue(
      queryResult({ error: new ApiError('not found', 404, '/coding-runs') }),
    );
    renderSection();
    expect(getByText(/未提供编码执行记录/)).toBeTruthy();
  });

  it('其它错误展示错误信息', () => {
    mocks.useCodingRuns.mockReturnValue(
      queryResult({ error: new ApiError('boom', 500, '/coding-runs') }),
    );
    renderSection();
    expect(getByText('boom')).toBeTruthy();
  });
});
