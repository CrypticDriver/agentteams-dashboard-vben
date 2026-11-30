import { agentteamsApi } from '@/lib/agentteams-api';
import { QueryClient } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, renderComposable } from './test-utils';
import { useUploadWorkerSkill } from './use-agentteams-worker-skills';

vi.mock('@/lib/agentteams-api', () => ({
  agentteamsApi: {
    uploadWorkerSkill: vi.fn(),
    getWorker: vi.fn(),
    updateWorker: vi.fn(),
    restartWorker: vi.fn(),
  },
}));

const mockedApi = agentteamsApi as unknown as {
  getWorker: ReturnType<typeof vi.fn>;
  restartWorker: ReturnType<typeof vi.fn>;
  updateWorker: ReturnType<typeof vi.fn>;
  uploadWorkerSkill: ReturnType<typeof vi.fn>;
};

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function render() {
  return renderComposable(() => useUploadWorkerSkill(), makeQueryClient());
}

const fakeFile = new File([new Uint8Array([1, 2, 3])], 'pkg.zip', {
  type: 'application/zip',
});

const uploadResponse = {
  success: true,
  skillName: 'my-skill',
  description: 'desc',
  filesCount: 2,
  prefix: 'agents/worker-1/skills/my-skill/',
  note: '已写入',
};

describe('useUploadWorkerSkill', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('uploads the file with restart=false before reconciling spec.skills', async () => {
    mockedApi.uploadWorkerSkill.mockResolvedValueOnce(uploadResponse);
    mockedApi.getWorker.mockResolvedValueOnce({ name: 'worker-1', skills: [] });
    mockedApi.updateWorker.mockResolvedValueOnce({
      name: 'worker-1',
      skills: ['my-skill'],
    });
    mockedApi.restartWorker.mockResolvedValueOnce({
      success: true,
      note: 'reloaded',
    });

    const { result } = render();

    await result.mutateAsync({ workerName: 'worker-1', file: fakeFile });

    expect(mockedApi.uploadWorkerSkill).toHaveBeenCalledWith(
      'worker-1',
      fakeFile,
      null,
      expect.objectContaining({ restart: false }),
    );

    await vi.waitFor(() => {
      expect(mockedApi.getWorker).toHaveBeenCalledWith('worker-1');
      expect(mockedApi.updateWorker).toHaveBeenCalledWith('worker-1', {
        skills: ['my-skill'],
      });
      // spec.skills is updated BEFORE restart.
      const uploadCallOrder =
        mockedApi.uploadWorkerSkill.mock.invocationCallOrder[0]!;
      const updateCallOrder =
        mockedApi.updateWorker.mock.invocationCallOrder[0]!;
      const restartCallOrder =
        mockedApi.restartWorker.mock.invocationCallOrder[0]!;
      expect(uploadCallOrder).toBeLessThan(updateCallOrder);
      expect(updateCallOrder).toBeLessThan(restartCallOrder);
    });
  });

  it('skips updateWorker when spec.skills already contains the skill', async () => {
    mockedApi.uploadWorkerSkill.mockResolvedValueOnce(uploadResponse);
    mockedApi.getWorker.mockResolvedValueOnce({
      name: 'worker-1',
      skills: ['my-skill'],
    });
    mockedApi.restartWorker.mockResolvedValueOnce({
      success: true,
      note: 'reloaded',
    });

    const { result } = render();

    const res = await result.mutateAsync({
      workerName: 'worker-1',
      file: fakeFile,
    });

    expect(mockedApi.updateWorker).not.toHaveBeenCalled();
    expect(res.specUpdated).toBe(true);
    expect(res.specError).toBeUndefined();
  });

  it('reports specUpdated=false and surfaces specError when updateWorker fails', async () => {
    mockedApi.uploadWorkerSkill.mockResolvedValueOnce(uploadResponse);
    mockedApi.getWorker.mockResolvedValueOnce({ name: 'worker-1', skills: [] });
    mockedApi.updateWorker.mockRejectedValueOnce(new Error('controller 502'));

    const { result } = render();

    const res = await result.mutateAsync({
      workerName: 'worker-1',
      file: fakeFile,
    });

    expect(res.specUpdated).toBe(false);
    expect(res.specError).toBe('controller 502');
    // We must not reload the worker when spec.skills could not be updated.
    expect(mockedApi.restartWorker).not.toHaveBeenCalled();
  });

  it('reports reloadError when the worker reload itself fails', async () => {
    mockedApi.uploadWorkerSkill.mockResolvedValueOnce(uploadResponse);
    mockedApi.getWorker.mockResolvedValueOnce({ name: 'worker-1', skills: [] });
    mockedApi.updateWorker.mockResolvedValueOnce({
      name: 'worker-1',
      skills: ['my-skill'],
    });
    mockedApi.restartWorker.mockRejectedValueOnce(
      new Error('controller unreachable'),
    );

    const { result } = render();

    const res = await result.mutateAsync({
      workerName: 'worker-1',
      file: fakeFile,
    });

    expect(res.specUpdated).toBe(true);
    expect(res.reloadError).toBe('controller unreachable');
  });

  it('skips the reload when reloadAfterSpec=false', async () => {
    mockedApi.uploadWorkerSkill.mockResolvedValueOnce(uploadResponse);
    mockedApi.getWorker.mockResolvedValueOnce({ name: 'worker-1', skills: [] });
    mockedApi.updateWorker.mockResolvedValueOnce({
      name: 'worker-1',
      skills: ['my-skill'],
    });

    const { result } = render();

    await result.mutateAsync({
      workerName: 'worker-1',
      file: fakeFile,
      options: { reloadAfterSpec: false },
    });

    expect(mockedApi.restartWorker).not.toHaveBeenCalled();
  });

  it('lets the file upload failure bubble up without touching spec.skills', async () => {
    mockedApi.uploadWorkerSkill.mockRejectedValueOnce(new Error('upload boom'));

    const { result } = render();

    await expect(
      result.mutateAsync({ workerName: 'worker-1', file: fakeFile }),
    ).rejects.toThrow('upload boom');

    expect(mockedApi.getWorker).not.toHaveBeenCalled();
    expect(mockedApi.updateWorker).not.toHaveBeenCalled();
    expect(mockedApi.restartWorker).not.toHaveBeenCalled();
  });
});
