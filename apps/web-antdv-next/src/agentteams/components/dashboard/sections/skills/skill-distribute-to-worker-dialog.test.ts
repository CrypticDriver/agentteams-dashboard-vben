import type { Ref } from 'vue';

import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import * as workerHooks from '@/hooks/use-agentteams-workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SkillDistributeToWorkerDialog from './skill-distribute-to-worker-dialog.vue';

// 原版 `skill-distribute-to-worker-dialog.test.tsx` 的 6 个用例（断言意图不变，
// 接口层换成替身）+ 转写时补的用例（选择 / 各步骤的界面状态 / 下载回退 /
// 各种失败的文案与汇总 / 关闭重置）。真实接口层 + 假服务端的整条链路在
// `../resource-center-section.test.ts`。

const mockWorkers = [
  { name: 'worker-a', runtime: 'openclaw', skills: [] },
  { name: 'worker-b', runtime: 'openclaw', skills: [] },
];

vi.mock('@/hooks/use-agentteams-workers', async () => {
  const { ref } = await import('vue');
  const data = ref<unknown>([]);
  return { useWorkers: () => ({ data }), __workers: data };
});

const workers = (workerHooks as unknown as { __workers: Ref<unknown> })
  .__workers;

const mockDownloadSkill = vi.hoisted(() => vi.fn());
const mockDownloadNacosSkill = vi.hoisted(() => vi.fn());
const mockUploadWorkerSkill = vi.hoisted(() => vi.fn());
const mockGetWorker = vi.hoisted(() => vi.fn());
const mockUpdateWorker = vi.hoisted(() => vi.fn());
const mockRestartWorker = vi.hoisted(() => vi.fn());

vi.mock('@/lib/agentteams-api', () => ({
  agentteamsApi: {
    downloadSkill: (...args: unknown[]) => mockDownloadSkill(...args),
    downloadNacosSkill: (...args: unknown[]) => mockDownloadNacosSkill(...args),
    uploadWorkerSkill: (...args: unknown[]) => mockUploadWorkerSkill(...args),
    getWorker: (...args: unknown[]) => mockGetWorker(...args),
    updateWorker: (...args: unknown[]) => mockUpdateWorker(...args),
    restartWorker: (...args: unknown[]) => mockRestartWorker(...args),
  },
}));

function makeFile(): File {
  return new File([new Uint8Array([1, 2, 3])], 'pkg.zip', {
    type: 'application/zip',
  });
}

const uploadOk = {
  success: true,
  skillName: 'my-skill',
  description: 'desc',
  filesCount: 1,
  prefix: '',
  note: 'ok',
};

async function waitFor(check: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await settle(10);
  }
  throw new Error(`等待超时：${label}`);
}

function clean(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

const dialogText = () => clean(must('[role="dialog"]'));

function buttonMatching(name: RegExp): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('[role="dialog"] button').find(
    (el) => name.test(clean(el)),
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

function findButton(name: string): HTMLButtonElement | undefined {
  return queryAll<HTMLButtonElement>('[role="dialog"] button').find(
    (el) => clean(el) === name,
  );
}

async function pick(name: RegExp): Promise<void> {
  userClick(buttonMatching(name));
  await settle(0);
}

async function open(skillName = 'my-skill') {
  const wrapper = mountBody(SkillDistributeToWorkerDialog, {
    open: true,
    skillName,
  });
  await settle();
  return wrapper;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('SkillDistributeToWorkerDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const mock of [
      mockDownloadSkill,
      mockDownloadNacosSkill,
      mockUploadWorkerSkill,
      mockGetWorker,
      mockUpdateWorker,
      mockRestartWorker,
    ]) {
      mock.mockReset();
    }
    workers.value = mockWorkers;
    mockDownloadSkill.mockResolvedValue(makeFile());
  });

  afterEach(() => {
    cleanup();
  });

  it('renders the dialog title and skill name', async () => {
    await open();
    expect(clean(must('[data-slot="dialog-title"]'))).toBe('分发技能到 Worker');
    expect(clean(must('[role="dialog"] p.font-mono.font-medium'))).toBe(
      'my-skill',
    );
  });

  it('reconciles spec.skills for each worker against the controller snapshot', async () => {
    mockUploadWorkerSkill.mockResolvedValue({
      ...uploadOk,
      prefix: 'agents/worker-a/skills/my-skill/',
    });
    // Both workers start with an empty spec.skills.
    mockGetWorker.mockImplementation(async (name: string) => ({
      name,
      skills: [] as string[],
    }));
    mockUpdateWorker.mockImplementation(
      async (name: string, data: { skills: string[] }) => ({
        name,
        skills: data.skills,
      }),
    );
    mockRestartWorker.mockResolvedValue({ success: true, note: 'reloaded' });

    await open();
    await pick(/worker-a/);
    await pick(/worker-b/);
    await pick(/分发到/);

    await waitFor(
      () => mockUpdateWorker.mock.calls.length === 2,
      '两个 Worker 的 spec 都已更新',
    );
    expect(mockUploadWorkerSkill).toHaveBeenCalledTimes(2);
    expect(mockUploadWorkerSkill).toHaveBeenNthCalledWith(
      1,
      'worker-a',
      expect.any(File),
      'openclaw',
      expect.objectContaining({ restart: false }),
    );
    expect(mockUploadWorkerSkill).toHaveBeenNthCalledWith(
      2,
      'worker-b',
      expect.any(File),
      'openclaw',
      expect.objectContaining({ restart: false }),
    );
    expect(mockUpdateWorker).toHaveBeenCalledTimes(2);
    expect(mockUpdateWorker).toHaveBeenCalledWith('worker-a', {
      skills: ['my-skill'],
    });
    expect(mockUpdateWorker).toHaveBeenCalledWith('worker-b', {
      skills: ['my-skill'],
    });
  });

  it('merges against the latest spec.skills and never clobbers concurrent inserts', async () => {
    // Simulate: worker-a already has `other-skill` in spec.skills by the
    // time the dialog fetches it (a concurrent dashboard session inserted
    // it). The dialog must merge, not replace.
    mockUploadWorkerSkill.mockResolvedValue(uploadOk);
    mockGetWorker.mockImplementation(async (name: string) => {
      if (name === 'worker-a') return { name, skills: ['other-skill'] };
      return { name, skills: [] };
    });
    mockUpdateWorker.mockResolvedValue({});
    mockRestartWorker.mockResolvedValue({ success: true, note: 'reloaded' });

    await open();
    await pick(/worker-a/);
    await pick(/分发到/);

    await waitFor(() => mockUpdateWorker.mock.calls.length > 0, 'spec 已更新');
    expect(mockUpdateWorker).toHaveBeenCalledWith('worker-a', {
      skills: ['other-skill', 'my-skill'],
    });
  });

  it('is idempotent: skips updateWorker when spec.skills already contains the skill', async () => {
    mockUploadWorkerSkill.mockResolvedValue(uploadOk);
    mockGetWorker.mockResolvedValue({ name: 'worker-a', skills: ['my-skill'] });
    mockRestartWorker.mockResolvedValue({ success: true, note: 'reloaded' });

    await open();
    await pick(/worker-a/);
    await pick(/分发到/);

    await waitFor(() => findButton('完成') !== undefined, '分发结束');
    expect(mockUploadWorkerSkill).toHaveBeenCalledTimes(1);
    expect(mockUpdateWorker).not.toHaveBeenCalled();
    // 已在 spec 里也算「spec 就绪」，照常重启。
    expect(mockRestartWorker).toHaveBeenCalledWith('worker-a');
  });

  it('marks a worker as partial-failed and skips its reload when spec.skills update fails', async () => {
    mockUploadWorkerSkill.mockResolvedValue(uploadOk);
    // worker-a: spec update succeeds → restart.
    // worker-b: spec update fails → no restart, status = 部分失败.
    mockGetWorker.mockImplementation(async (name: string) => ({
      name,
      skills: [] as string[],
    }));
    mockUpdateWorker.mockImplementation(async (name: string) => {
      if (name === 'worker-b') throw new Error('controller 502');
      return { name, skills: ['my-skill'] };
    });
    mockRestartWorker.mockResolvedValue({ success: true, note: 'reloaded' });

    await open();
    await pick(/worker-a/);
    await pick(/worker-b/);
    await pick(/分发到/);

    await waitFor(() => findButton('完成') !== undefined, '分发结束');
    expect(mockUploadWorkerSkill).toHaveBeenCalledTimes(2);
    expect(mockUpdateWorker).toHaveBeenCalledTimes(2);
    // Only worker-a is reloaded, never worker-b.
    expect(mockRestartWorker).toHaveBeenCalledTimes(1);
    expect(mockRestartWorker).toHaveBeenCalledWith('worker-a');

    expect(dialogText()).toContain(
      '技能 "my-skill" 已分发到 1 个 Worker，1 个部分失败',
    );
    const partial = must('[role="dialog"] .border-amber-200.text-amber-700');
    expect(clean(partial)).toBe(
      'worker-b文件已上传，但 spec.skills 更新失败: controller 502',
    );
  });

  it('marks a worker as failed when the file upload itself fails', async () => {
    mockUploadWorkerSkill.mockImplementation(async (name: string) => {
      if (name === 'worker-b') throw new Error('storage 503');
      return uploadOk;
    });
    mockGetWorker.mockResolvedValue({ name: 'worker-a', skills: [] });
    mockUpdateWorker.mockResolvedValue({});
    mockRestartWorker.mockResolvedValue({ success: true, note: 'reloaded' });

    await open();
    userClick(buttonMatching(/worker-a/));
    userClick(buttonMatching(/worker-b/));
    await settle(0);
    userClick(buttonMatching(/分发到/));

    await waitFor(() => mockRestartWorker.mock.calls.length === 1, '已重启');
    expect(mockUpdateWorker).toHaveBeenCalledTimes(1);
    expect(mockUpdateWorker).toHaveBeenCalledWith('worker-a', {
      skills: ['my-skill'],
    });
    expect(mockRestartWorker).toHaveBeenCalledTimes(1);

    await waitFor(() => /storage 503/.test(dialogText()), '失败原因出现');
    expect(dialogText()).toContain(
      '技能 "my-skill" 已分发到 1 个 Worker，1 个失败',
    );
    expect(clean(must('[role="dialog"] .border-red-200.text-red-600'))).toBe(
      'worker-bstorage 503',
    );
  });

  it('关闭时不渲染；没有 Worker 时显示「暂无可用的 Worker」', async () => {
    workers.value = [];
    const wrapper = mountBody(SkillDistributeToWorkerDialog, {
      open: false,
      skillName: 'my-skill',
    });
    await settle();
    expect(query('[role="dialog"]')).toBeNull();

    await wrapper.setProps({ open: true });
    await settle();
    expect(dialogText()).toContain('暂无可用的 Worker');
    expect(buttonMatching(/分发到/).disabled).toBe(true);
  });

  it('选择 Worker：列出名称与运行时，点选 / 再点取消，计数与按钮文案跟着变', async () => {
    await open();
    expect(dialogText()).toContain('目标 Worker * (0 个已选)');
    expect(clean(buttonMatching(/worker-a/))).toBe('worker-a(openclaw)');
    expect(clean(buttonMatching(/分发到/))).toBe('分发到 个 Worker');
    expect(buttonMatching(/分发到/).disabled).toBe(true);
    expect(findButton('取消')).toBeDefined();

    await pick(/worker-a/);
    expect(dialogText()).toContain('目标 Worker * (1 个已选)');
    expect(buttonMatching(/worker-a/).className).toContain('bg-primary/5');
    expect(buttonMatching(/worker-a/).querySelector('svg')).not.toBeNull();
    expect(buttonMatching(/worker-b/).querySelector('svg')).toBeNull();
    expect(clean(buttonMatching(/分发到/))).toBe('分发到 1 个 Worker');
    expect(buttonMatching(/分发到/).disabled).toBe(false);

    await pick(/worker-b/);
    expect(clean(buttonMatching(/分发到/))).toBe('分发到 2 个 Worker');

    await pick(/worker-a/);
    expect(dialogText()).toContain('目标 Worker * (1 个已选)');
    expect(buttonMatching(/worker-a/).className).not.toContain('bg-primary/5');
    expect(mockDownloadSkill).not.toHaveBeenCalled();
  });

  it('自定义下载失败时回退到 Nacos 下载；两者都失败则显示后者的原因并回到可重试状态', async () => {
    mockDownloadSkill.mockRejectedValue(new Error('下载技能失败: 404 '));
    mockDownloadNacosSkill.mockRejectedValueOnce(
      new Error('下载 Nacos 技能失败: 404 {"error":"技能不存在"}'),
    );
    await open('web-search');
    await pick(/worker-a/);
    await pick(/分发到/);

    await waitFor(() => /下载 Nacos 技能失败/.test(dialogText()), '下载错误');
    expect(dialogText()).toContain(
      '下载 Nacos 技能失败: 404 {"error":"技能不存在"}',
    );
    expect(mockDownloadSkill).toHaveBeenCalledWith('web-search');
    expect(mockDownloadNacosSkill).toHaveBeenCalledWith('web-search');
    expect(mockUploadWorkerSkill).not.toHaveBeenCalled();
    // 回到 idle：还是选择列表，按钮可再点。
    expect(clean(buttonMatching(/分发到/))).toBe('分发到 1 个 Worker');
    expect(buttonMatching(/分发到/).disabled).toBe(false);

    // 第二次：Nacos 下载成功，流程继续，错误框清掉。
    mockDownloadNacosSkill.mockResolvedValueOnce(makeFile());
    mockUploadWorkerSkill.mockResolvedValue(uploadOk);
    mockGetWorker.mockResolvedValue({ name: 'worker-a', skills: [] });
    mockUpdateWorker.mockResolvedValue({});
    mockRestartWorker.mockResolvedValue({ success: true, note: '' });
    await pick(/分发到/);
    await waitFor(() => findButton('完成') !== undefined, '分发结束');
    expect(dialogText()).not.toContain('下载 Nacos 技能失败');
    expect(dialogText()).toContain('技能 "web-search" 已分发到 1 个 Worker');
  });

  it('下载抛出的不是 Error 时显示「下载技能失败」', async () => {
    mockDownloadSkill.mockRejectedValue('x');
    mockDownloadNacosSkill.mockRejectedValue('y');
    await open();
    await pick(/worker-a/);
    await pick(/分发到/);
    await waitFor(() => /下载技能失败/.test(dialogText()), '兜底文案');
    expect(mockUploadWorkerSkill).not.toHaveBeenCalled();
  });

  it('进行中：列表换成逐个 Worker 的状态，显示三步进度，按钮禁用并随步骤改文案', async () => {
    const download = deferred<File>();
    const upload = deferred<typeof uploadOk>();
    const restart = deferred<{ note: string; success: boolean }>();
    mockDownloadSkill.mockReturnValue(download.promise);
    mockUploadWorkerSkill.mockReturnValueOnce(upload.promise);
    mockUploadWorkerSkill.mockResolvedValue(uploadOk);
    mockGetWorker.mockImplementation(async (name: string) => ({
      name,
      skills: [],
    }));
    mockUpdateWorker.mockResolvedValue({});
    mockRestartWorker.mockReturnValueOnce(restart.promise);
    mockRestartWorker.mockResolvedValue({ success: true, note: 'reloaded' });

    await open();
    await pick(/worker-a/);
    await pick(/worker-b/);
    await pick(/分发到/);

    // 下载中
    expect(clean(buttonMatching(/下载中/))).toBe('下载中...');
    expect(buttonMatching(/下载中/).disabled).toBe(true);
    expect(findButton('取消')).toBeDefined();
    const steps = () =>
      queryAll(String.raw`[role="dialog"] .bg-muted\/30 > div`).map((el) =>
        clean(el),
      );
    expect(steps()).toEqual([
      '下载技能包',
      '上传到 2 个 Worker',
      '重启 Worker',
    ]);
    expect(
      queryAll(String.raw`[role="dialog"] .bg-muted\/30 svg.animate-spin`),
    ).toHaveLength(1);

    // 上传中：第一个 Worker 上传中，第二个等待
    download.resolve(makeFile());
    await waitFor(() => /上传中\.\.\./.test(dialogText()), '进入上传');
    const states = () =>
      queryAll('[role="dialog"] .max-h-48 > div').map((el) => clean(el));
    expect(states()).toEqual(['worker-a上传中', 'worker-b等待']);
    expect(query('[role="dialog"] .max-h-48 button')).toBeNull();
    expect(
      queryAll(String.raw`[role="dialog"] .bg-muted\/30 svg.text-green-500`),
    ).toHaveLength(1);

    // 重启中：都已上传，第一个重启中
    upload.resolve(uploadOk);
    await waitFor(() => /重启中\.\.\./.test(dialogText()), '进入重启');
    expect(states()).toEqual(['worker-a重启中', 'worker-b已上传']);
    expect(buttonMatching(/重启中\.\.\./).disabled).toBe(true);

    restart.resolve({ success: true, note: 'reloaded' });
    await waitFor(() => findButton('完成') !== undefined, '分发结束');
    expect(dialogText()).toContain('技能 "my-skill" 已分发到 2 个 Worker');
    expect(dialogText()).not.toContain('个失败');
    expect(findButton('关闭')).toBeDefined();
    expect(findButton('取消')).toBeUndefined();
    // 结束后回到选择列表（已选保留）。
    expect(buttonMatching(/worker-a/).className).toContain('bg-primary/5');
  });

  it('重启失败：该 Worker 记为失败，说明里带「文件与 spec.skills 已就绪，但重启失败」', async () => {
    mockUploadWorkerSkill.mockResolvedValue(uploadOk);
    mockGetWorker.mockImplementation(async (name: string) => ({
      name,
      skills: [],
    }));
    mockUpdateWorker.mockResolvedValue({});
    mockRestartWorker.mockImplementation(async (name: string) => {
      if (name === 'worker-a') throw new Error('Worker 重启失败: 502 ');
      return { success: true, note: 'reloaded' };
    });

    await open();
    await pick(/worker-a/);
    await pick(/worker-b/);
    await pick(/分发到/);
    await waitFor(() => findButton('完成') !== undefined, '分发结束');

    expect(mockRestartWorker).toHaveBeenCalledTimes(2);
    expect(dialogText()).toContain(
      '技能 "my-skill" 已分发到 1 个 Worker，1 个失败',
    );
    expect(clean(must('[role="dialog"] .border-red-200.text-red-600'))).toBe(
      'worker-a文件与 spec.skills 已就绪，但重启失败: Worker 重启失败: 502',
    );
  });

  it('上传返回的技能名为空：不读取也不更新 spec、不重启（原版行为）', async () => {
    mockUploadWorkerSkill.mockResolvedValue({ ...uploadOk, skillName: '' });
    await open();
    await pick(/worker-a/);
    await pick(/分发到/);
    await waitFor(() => findButton('完成') !== undefined, '分发结束');

    expect(mockGetWorker).not.toHaveBeenCalled();
    expect(mockUpdateWorker).not.toHaveBeenCalled();
    expect(mockRestartWorker).not.toHaveBeenCalled();
    expect(dialogText()).toContain('技能 "my-skill" 已分发到 0 个 Worker');
  });

  it('点「完成」/「关闭」：发 update:open(false) 并把选择、结果、错误都清掉', async () => {
    mockUploadWorkerSkill.mockResolvedValue(uploadOk);
    mockGetWorker.mockResolvedValue({ name: 'worker-a', skills: [] });
    mockUpdateWorker.mockResolvedValue({});
    mockRestartWorker.mockResolvedValue({ success: true, note: 'reloaded' });

    const wrapper = await open();
    await pick(/worker-a/);
    await pick(/分发到/);
    await waitFor(() => findButton('完成') !== undefined, '分发结束');

    userClick(buttonMatching(/^完成$/));
    await settle(0);
    expect(wrapper.emitted('update:open')).toEqual([[false]]);
    // 父组件没把 open 收回去时弹窗还在，能看到已回到初始状态。
    expect(dialogText()).toContain('目标 Worker * (0 个已选)');
    expect(dialogText()).not.toContain('已分发到');
    expect(findButton('取消')).toBeDefined();
    expect(buttonMatching(/分发到/).disabled).toBe(true);
  });
});
