import type { WorkerResponse } from '@/lib/agentteams-api';

import { toast } from '@/core/toast';
import { agentteamsApi } from '@/lib/agentteams-api';
import { resourceHash } from '@/lib/nav-hash';
import { useNotificationStore } from '@/lib/notification-store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, renderComposable } from './test-utils';
import { useSleepWorker, useWakeWorker } from './use-agentteams-mutations';

vi.mock('@/core/toast', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock('@/lib/agentteams-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/agentteams-api')>(
    '@/lib/agentteams-api',
  );
  return {
    ...actual,
    agentteamsApi: {
      ...actual.agentteamsApi,
      sleepWorker: vi.fn(),
      wakeWorker: vi.fn(),
    },
  };
});

const wakeWorker = vi.mocked(agentteamsApi.wakeWorker);
const sleepWorker = vi.mocked(agentteamsApi.sleepWorker);

const workers = [
  { name: 'w1', phase: 'Sleeping' },
  { name: 'w2', phase: 'Running' },
] as WorkerResponse[];

const phases = (data: undefined | WorkerResponse[]) =>
  data?.map((w) => [w.name, w.phase]);

beforeEach(() => {
  vi.clearAllMocks();
  useNotificationStore.setState({ notifications: [] });
});

afterEach(cleanup);

describe('useWakeWorker / useSleepWorker optimistic phase', () => {
  it('marks the worker Pending while waking, then rolls back and reports on failure', async () => {
    let rejectWake!: (_reason: Error) => void;
    wakeWorker.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectWake = reject;
      }),
    );
    const { queryClient, result } = renderComposable(() => useWakeWorker());
    queryClient.setQueryData(['agentteams-workers'], workers);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    const pending = result.mutateAsync('w1');
    await vi.waitFor(() => expect(wakeWorker).toHaveBeenCalledWith('w1'));
    expect(phases(queryClient.getQueryData(['agentteams-workers']))).toEqual([
      ['w1', 'Pending'],
      ['w2', 'Running'],
    ]);

    rejectWake(new Error('boom'));
    await expect(pending).rejects.toThrow('boom');
    expect(phases(queryClient.getQueryData(['agentteams-workers']))).toEqual([
      ['w1', 'Sleeping'],
      ['w2', 'Running'],
    ]);
    expect(toast.error).toHaveBeenCalledWith('Worker "w1" 唤醒失败: boom');
    expect(useNotificationStore.getState().notifications[0]).toMatchObject({
      type: 'error',
      title: 'Worker 唤醒失败',
      message: 'boom',
      actionUrl: resourceHash('workers'),
    });
    expect(invalidate.mock.calls.map(([filters]) => filters)).toEqual([
      { queryKey: ['agentteams-workers'] },
    ]);
  });

  it('keeps the optimistic phase and refreshes workers + cluster status on success', async () => {
    sleepWorker.mockResolvedValue(undefined as never);
    const { queryClient, result } = renderComposable(() => useSleepWorker());
    queryClient.setQueryData(['agentteams-workers'], workers);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    await result.mutateAsync('w2');
    expect(invalidate.mock.calls.map(([filters]) => filters)).toEqual([
      { queryKey: ['agentteams-cluster-status'] },
      { queryKey: ['agentteams-workers'] },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Worker "w2" 已休眠');
    expect(toast.error).not.toHaveBeenCalled();
  });
});
