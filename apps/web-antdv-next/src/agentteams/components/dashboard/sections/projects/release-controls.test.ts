/**
 * 放行控制（F3.3）单测。原版没有这个文件的用例，这里是转写时补的：
 * 钉住查询门控、按钮出现条件、写入载荷、写后重新拉取与失败提示。
 */

import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  must,
  query,
  queryAll,
} from '@/components/ui/_shared/test-helpers';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ReleaseControls from './release-controls.vue';

const mocks = vi.hoisted(() => ({ userLevel: 2 }));

vi.mock('@/lib/agentteams-store', async () => {
  const { computed } = await import('vue');
  return {
    useAgentTeamsStore: (selector: (_s: { userLevel: number }) => unknown) =>
      computed(() => selector({ userLevel: mocks.userLevel })),
  };
});

vi.mock('@/lib/matrix-store', async () => {
  const { computed } = await import('vue');
  return {
    useMatrixStore: (selector: (_s: { userId: null | string }) => unknown) =>
      computed(() => selector({ userId: '@me:example.org' })),
  };
});

const mockFetchRoomState = vi.fn();
const mockSendReleaseRecord = vi.fn();

vi.mock('@/lib/release-record', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/release-record')>()),
  fetchRoomState: (...args: unknown[]) => mockFetchRoomState(...args),
  sendReleaseRecord: (...args: unknown[]) => mockSendReleaseRecord(...args),
}));

const ROOM = '!room:example.org';

const releasedState = [
  {
    type: 'com.agentteams.release',
    state_key: 'release-1',
    content: { action: 'release', actor: '@alice:example.org', ts: 1 },
  },
];

const wrappers: VueWrapper[] = [];

function render(props: Record<string, unknown>): VueWrapper {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const wrapper = mount(ReleaseControls, {
    attachTo: document.body,
    props: { projectId: 'proj-1', ...props },
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  return wrapper;
}

function buttonsNamed(name: string): HTMLButtonElement[] {
  return queryAll<HTMLButtonElement>('button').filter(
    (el) => (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim() === name,
  );
}

function badgeTexts(): string[] {
  return queryAll('[data-slot="badge"]').map((el) =>
    (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim(),
  );
}

describe('ReleaseControls（F3.3 放行控制）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.userLevel = 2;
    mockFetchRoomState.mockResolvedValue([]);
    mockSendReleaseRecord.mockResolvedValue(undefined);
  });

  afterEach(() => {
    while (wrappers.length > 0) wrappers.pop()?.unmount();
    cleanup();
  });

  it('没有 roomId：不查房间状态、不出按钮；已完成任务标「已放行」并注明完成态推导', async () => {
    render({ taskStatus: 'completed' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mockFetchRoomState).not.toHaveBeenCalled();
    expect(badgeTexts()).toEqual(['已放行']);
    expect(queryAll('button')).toHaveLength(0);
    expect(document.body.textContent).toContain('（完成态推导）');
  });

  it('compact：不出「（完成态推导）」说明', () => {
    render({ taskStatus: 'completed', compact: true });
    expect(badgeTexts()).toEqual(['已放行']);
    expect(document.body.textContent).not.toContain('（完成态推导）');
  });

  it('有房间且无放行历史：点「放行」写入记录并重新拉取房间状态', async () => {
    render({ roomId: ROOM, taskId: 't1', round: 2, taskStatus: 'in-progress' });
    await vi.waitFor(() => expect(mockFetchRoomState).toHaveBeenCalledTimes(1));
    expect(mockFetchRoomState).toHaveBeenCalledWith(ROOM);
    expect(badgeTexts()).toEqual(['草稿']);
    expect(buttonsNamed('撤销')).toHaveLength(0);
    const release = buttonsNamed('放行');
    expect(release).toHaveLength(1);

    mockFetchRoomState.mockResolvedValue(releasedState);
    release[0]?.click();
    await vi.waitFor(() =>
      expect(mockSendReleaseRecord).toHaveBeenCalledTimes(1),
    );
    expect(mockSendReleaseRecord).toHaveBeenCalledWith(ROOM, {
      action: 'release',
      project_id: 'proj-1',
      task_id: 't1',
      round: 2,
      actor: '@me:example.org',
    });
    // 写后失效同一 queryKey → 重新拉取，按钮换成「撤销」。
    await vi.waitFor(() => expect(buttonsNamed('撤销')).toHaveLength(1));
    expect(mockFetchRoomState).toHaveBeenCalledTimes(2);
    expect(buttonsNamed('放行')).toHaveLength(0);
    expect(query('[role="alert"]')).toBeNull();
  });

  it('已有放行记录：版本徽标带放行人，点「撤销」写 revoke（不带缺省的 task_id / round）', async () => {
    mockFetchRoomState.mockResolvedValue(releasedState);
    render({ roomId: ROOM });
    await vi.waitFor(() => expect(buttonsNamed('撤销')).toHaveLength(1));
    expect(badgeTexts()).toEqual(['已放行', 'v1']);
    const version = queryAll('[data-slot="badge"]')[1];
    expect(version?.getAttribute('title')).toBe('放行人 @alice:example.org');

    buttonsNamed('撤销')[0]?.click();
    await vi.waitFor(() =>
      expect(mockSendReleaseRecord).toHaveBeenCalledTimes(1),
    );
    expect(mockSendReleaseRecord).toHaveBeenCalledWith(ROOM, {
      action: 'revoke',
      project_id: 'proj-1',
      actor: '@me:example.org',
    });
  });

  it('写入失败：就地给出错误文案；非 Error 的拒因用兜底文案', async () => {
    render({ roomId: ROOM });
    await vi.waitFor(() => expect(buttonsNamed('放行')).toHaveLength(1));

    mockSendReleaseRecord.mockRejectedValueOnce(new Error('403 无权放行'));
    buttonsNamed('放行')[0]?.click();
    await vi.waitFor(() =>
      expect(must('[role="alert"]').textContent).toContain('403 无权放行'),
    );

    mockSendReleaseRecord.mockRejectedValueOnce('boom');
    buttonsNamed('放行')[0]?.click();
    await vi.waitFor(() =>
      expect(must('[role="alert"]').textContent).toContain('放行写入失败'),
    );
    // 写入没成功就不该触发重新拉取。
    expect(mockFetchRoomState).toHaveBeenCalledTimes(1);
  });

  it('只读级别（userLevel=1）：有房间也不出放行 / 撤销按钮', async () => {
    mocks.userLevel = 1;
    mockFetchRoomState.mockResolvedValue(releasedState);
    render({ roomId: ROOM });
    await vi.waitFor(() => expect(badgeTexts()).toEqual(['已放行', 'v1']));
    expect(queryAll('button')).toHaveLength(0);
  });
});
