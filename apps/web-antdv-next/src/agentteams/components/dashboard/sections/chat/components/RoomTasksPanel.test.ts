import { mount } from '@vue/test-utils';

import { cleanup } from '@/components/ui/_shared/test-helpers';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import { useTaskStore } from '@/lib/task-store';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import RoomTasksPanel from './RoomTasksPanel.vue';

const getProjectWorkflow = vi.fn();

vi.mock('@/lib/agentteams-projects-api', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/agentteams-projects-api')>();
  return {
    ...actual,
    getProjectWorkflow: (...args: unknown[]) => getProjectWorkflow(...args),
  };
});

const wrappers: Array<{ unmount: () => void }> = [];

function renderPanel(roomId = '!room:test') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const wrapper = mount(RoomTasksPanel, {
    attachTo: document.body,
    props: { roomId },
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  return wrapper;
}

function seedTask(
  overrides: Partial<
    Parameters<ReturnType<typeof useTaskStore.getState>['upsertTask']>[0]
  > = {},
) {
  useTaskStore.getState().upsertTask({
    runId: 'proj-1',
    title: '产品介绍页生产线',
    status: 'running',
    roomId: '!room:test',
    senderMatrixUserId: '@manager:test',
    subagents: [],
    steps: [
      { id: 'info', name: '信息架构', status: 'completed' },
      {
        id: 'design',
        name: '页面设计',
        status: 'in_progress',
        assignedTo: 'designer',
      },
    ],
    ...overrides,
  });
}

function textOf(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

/** testing-library `getByText` 的等价物：自身文本（不含子元素）精确匹配。 */
function queryByText(text: string): HTMLElement | null {
  return (
    [...document.body.querySelectorAll<HTMLElement>('*')].find(
      (el) =>
        [...el.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent ?? '')
          .join('')
          .replaceAll(/\s+/g, ' ')
          .trim() === text,
    ) ?? null
  );
}

async function waitFor<T>(read: () => T, timeout = 2000): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      return read();
    } catch (error) {
      if (Date.now() - start > timeout) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

function findByText(text: string): Promise<HTMLElement> {
  return waitFor(() => {
    const el = queryByText(text);
    if (!el) throw new Error(`找不到文本：${text}`);
    return el;
  });
}

describe('RoomTasksPanel（房间任务 tab · 底座接线）', () => {
  beforeEach(() => {
    useTaskStore.getState().clearTasks();
    useHitlInboxStore.setState({ pendingProjectKey: null });
    useSectionStore.setState({ activeSection: 'chat' });
    getProjectWorkflow.mockResolvedValue({
      project_id: 'proj-1',
      title: '产品介绍页生产线（正源）',
      status: 'running',
      team_id: 'team-1',
      nodes: [
        { id: 'info', name: '信息架构', status: 'completed' },
        {
          id: 'design',
          name: '页面设计',
          status: 'in_progress',
          assignee: 'designer',
        },
      ],
      edges: [],
      next: [],
      interrupts: [],
    });
  });

  afterEach(() => {
    while (wrappers.length > 0) wrappers.pop()?.unmount();
    cleanup();
    vi.clearAllMocks();
  });

  it('只展示当前房间的工作流任务，并用项目正源覆盖状态', async () => {
    seedTask();
    seedTask({ runId: 'proj-2', title: '别的空间任务', roomId: '!other:test' });

    renderPanel();

    expect(queryByText('别的空间任务')).toBeNull();
    expect(await findByText('产品介绍页生产线（正源）')).not.toBeNull();
    expect(queryByText('1/2 完成')).not.toBeNull();
    expect(queryByText('live')).not.toBeNull();
    expect(getProjectWorkflow).toHaveBeenCalledWith('proj-1', {
      includeTasks: true,
    });
  });

  it('「任务中心」把项目 id 与 team 写入真实深链通道', async () => {
    seedTask();
    renderPanel();
    // 等正源 overlay 落地后再点，deep-link 才能带上 Controller 的 team_id。
    await findByText('live');

    const buttons = [
      ...document.querySelectorAll<HTMLElement>('button'),
    ].filter((el) =>
      /任务中心/.test(el.getAttribute('aria-label') ?? textOf(el)),
    );
    expect(buttons).toHaveLength(1);
    buttons[0]?.click();

    await waitFor(() => {
      expect(useHitlInboxStore.getState().pendingProjectKey).toEqual({
        id: 'proj-1',
        team: 'team-1',
      });
    });
    expect(useSectionStore.getState().activeSection).toBe('tasks');
  });

  it('没有工作流消息时给出真实来源的空态，不填充假任务', () => {
    renderPanel('!empty:test');

    expect(queryByText('本空间还没有任务消息')).not.toBeNull();
    expect(queryByText('产品介绍页生产线')).toBeNull();
    expect(getProjectWorkflow).not.toHaveBeenCalled();
  });
});
