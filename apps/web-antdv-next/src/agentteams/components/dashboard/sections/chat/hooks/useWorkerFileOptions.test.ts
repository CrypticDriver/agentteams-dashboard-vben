import { cleanup, renderComposable } from '@/hooks/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { useWorkerFileOptions } from './useWorkerFileOptions';

afterEach(cleanup);

describe('useWorkerFileOptions', () => {
  const emptyRuntimeMap = {};

  it('falls back to a plain option for the room default (manager rooms, #87)', () => {
    const { result } = renderComposable(() =>
      useWorkerFileOptions({
        team: undefined,
        roomMembers: [],
        runtimeMap: emptyRuntimeMap,
        defaultWorkerName: 'm1',
      }),
    );
    expect(result.workerOptions.value).toEqual([
      { userId: 'worker:m1', workerName: 'm1', label: 'm1 · 工作空间' },
    ]);
    expect(result.effectiveSelectedWorker.value).toBe('m1');
    expect(result.selectedIsTeamShared.value).toBe(false);
  });

  it('stays empty for rooms with no members and no default', () => {
    const { result } = renderComposable(() =>
      useWorkerFileOptions({
        team: undefined,
        roomMembers: [],
        runtimeMap: emptyRuntimeMap,
      }),
    );
    expect(result.workerOptions.value).toEqual([]);
    expect(result.effectiveSelectedWorker.value).toBeNull();
  });

  it('prefers runtimeMap-resolved members over the default fallback', () => {
    const { result } = renderComposable(() =>
      useWorkerFileOptions({
        team: undefined,
        roomMembers: [{ userId: '@w1:matrix', displayName: 'w1' } as never],
        runtimeMap: {
          '@w1:matrix': { workerName: 'w1', runtime: 'openclaw' },
        } as never,
        defaultWorkerName: 'm1',
      }),
    );
    expect(result.workerOptions.value).toEqual([
      { userId: '@w1:matrix', workerName: 'w1', label: 'w1 · OpenClaw' },
    ]);
    expect(result.effectiveSelectedWorker.value).toBe('m1');
  });
});
