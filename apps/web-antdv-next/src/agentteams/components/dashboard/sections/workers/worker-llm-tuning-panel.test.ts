import {
  cleanup,
  mountBody,
  queryAll,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerLlmTuningPanel from './worker-llm-tuning-panel.vue';

const mocks = vi.hoisted(() => ({
  getWorker: vi.fn(),
  updateWorker: vi.fn(),
}));

vi.mock('@/lib/agentteams-api', () => ({
  agentteamsApi: {
    getWorker: (...a: unknown[]) => mocks.getWorker(...a),
    updateWorker: (...a: unknown[]) => mocks.updateWorker(...a),
  },
}));

const { getWorker, updateWorker } = mocks;

const input = (key: string) =>
  document.querySelector(`#llm-w1-${key}`) as HTMLInputElement;

function buttonLike(pattern: RegExp): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find((item) =>
    pattern.test(item.textContent ?? ''),
  );
  if (!found) throw new Error(`找不到按钮：${pattern}`);
  return found;
}

function hasText(pattern: RegExp): boolean {
  return queryAll('p, span, div').some(
    (item) => item.children.length <= 1 && pattern.test(item.textContent ?? ''),
  );
}

describe('WorkerLlmTuningPanel（#146 缺口 3）', () => {
  beforeEach(() => {
    getWorker.mockReset();
    updateWorker.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('① 载入并回显当前值', async () => {
    getWorker.mockResolvedValue({
      name: 'w1',
      llmMaxRetries: '5',
      llmMaxConcurrent: '20',
    });
    mountBody(WorkerLlmTuningPanel, { workerName: 'w1' });
    await vi.waitFor(() => expect(input('llmMaxRetries').value).toBe('5'));
    expect(input('llmMaxConcurrent').value).toBe('20');
    expect(input('llmStreamIdleTimeout').value).toBe('');
  });

  it('② 保存仅发字段级 diff', async () => {
    getWorker.mockResolvedValue({ name: 'w1', llmMaxRetries: '5' });
    updateWorker.mockResolvedValue({ name: 'w1', llmMaxRetries: '7' });
    mountBody(WorkerLlmTuningPanel, { workerName: 'w1' });
    await vi.waitFor(() => expect(input('llmMaxRetries').value).toBe('5'));
    typeInto(input('llmMaxRetries'), '7');
    await vi.waitFor(() => expect(buttonLike(/保存改动/).disabled).toBe(false));
    userClick(buttonLike(/保存改动/));
    await vi.waitFor(() =>
      expect(updateWorker).toHaveBeenCalledWith('w1', { llmMaxRetries: '7' }),
    );
  });

  it('③ 非法输入 → 拦截保存并提示', async () => {
    getWorker.mockResolvedValue({ name: 'w1' });
    mountBody(WorkerLlmTuningPanel, { workerName: 'w1' });
    await vi.waitFor(() => expect(input('llmMaxRetries').value).toBe(''));
    typeInto(input('llmMaxConcurrent'), '-1');
    await vi.waitFor(() => expect(hasText(/须为非负数字/)).toBe(true));
    expect(buttonLike(/保存改动/).disabled).toBe(true);
    userClick(buttonLike(/保存改动/));
    expect(updateWorker).not.toHaveBeenCalled();
  });

  it('④ 清空字段 → diff 发送空串（清除回默认）', async () => {
    getWorker.mockResolvedValue({ name: 'w1', llmMaxRetries: '5' });
    updateWorker.mockResolvedValue({ name: 'w1' });
    mountBody(WorkerLlmTuningPanel, { workerName: 'w1' });
    await vi.waitFor(() => expect(input('llmMaxRetries').value).toBe('5'));
    typeInto(input('llmMaxRetries'), '');
    await vi.waitFor(() => expect(buttonLike(/保存改动/).disabled).toBe(false));
    userClick(buttonLike(/保存改动/));
    await vi.waitFor(() =>
      expect(updateWorker).toHaveBeenCalledWith('w1', { llmMaxRetries: '' }),
    );
  });

  it('⑤ 载入失败 → 重试横幅', async () => {
    getWorker.mockRejectedValue(new Error('boom'));
    mountBody(WorkerLlmTuningPanel, { workerName: 'w1' });
    await vi.waitFor(() => expect(hasText(/boom/)).toBe(true));
    expect(buttonLike(/重试/)).toBeTruthy();
  });
});
