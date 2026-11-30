import type { WorkflowResponse } from '@/lib/agentteams-projects-api';

import type { RoomInfo } from '../room-info';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AssistantTaskNote from './AssistantTaskNote.vue';

const api = vi.hoisted(() => ({
  listProjects: vi.fn(),
  getProjectWorkflow: vi.fn(),
  notify: vi.fn(),
}));
vi.mock('@/lib/agentteams-projects-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agentteams-projects-api')>()),
  listProjects: api.listProjects,
  getProjectWorkflow: api.getProjectWorkflow,
}));
vi.mock('@/core/toast', () => ({ toast: { info: api.notify } }));

const room: RoomInfo = {
  id: '!leader:test',
  name: '设计团队助手',
  type: 'manager',
  agentRole: 'leader',
  members: [],
  parentTeam: 'design',
  team: { name: 'design', teamName: '设计团队' } as RoomInfo['team'],
};
const wf: WorkflowResponse = {
  project_id: 'project',
  title: '网站改版',
  status: 'active',
  team_id: 'design',
  nodes: [
    {
      id: 'task',
      name: '首页设计',
      status: 'in-progress',
      assignee: 'designer',
    },
  ],
  tasks_detail: [{ task_id: 'task', status: 'submitted' }],
  edges: [],
  next: [],
  interrupts: [],
};

const wrappers: Array<{ unmount: () => void }> = [];

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  wrappers.push(
    mount(AssistantTaskNote, {
      attachTo: document.body,
      props: { room, rooms: [room] },
      global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
    }),
  );
  return client;
}

function accName(el: Element): string {
  return (el.getAttribute('aria-label') ?? el.textContent ?? '')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function queryNamed<T extends HTMLElement>(
  selector: string,
  name: RegExp | string,
): null | T {
  return (
    [...document.querySelectorAll<T>(selector)].find((el) => {
      const label = accName(el);
      return typeof name === 'string' ? label === name : name.test(label);
    }) ?? null
  );
}

function getNamed<T extends HTMLElement>(
  selector: string,
  name: RegExp | string,
): T {
  const el = queryNamed<T>(selector, name);
  if (!el) throw new Error(`找不到 ${selector}：${String(name)}`);
  return el;
}

const HEADING = 'h1, h2, h3, h4, h5, h6';

function bodyHasText(text: RegExp | string): boolean {
  const content = document.body.textContent ?? '';
  return typeof text === 'string' ? content.includes(text) : text.test(content);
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

function findButton(name: RegExp | string): Promise<HTMLButtonElement> {
  return waitFor(() => getNamed<HTMLButtonElement>('button', name));
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  });
  useHitlInboxStore.setState({
    confirmations: {},
    pendingProjectKey: null,
    pendingChatRoomId: null,
  });
  useSectionStore.setState({ activeSection: 'chat' });
  api.listProjects.mockResolvedValue({
    projects: [
      {
        project_id: 'project',
        title: '网站改版',
        team_id: 'design',
        status: 'active',
      },
      { project_id: 'other', team_id: 'other', status: 'active' },
    ],
    total: 2,
  });
  api.getProjectWorkflow.mockResolvedValue(wf);
});
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

describe('human intervention entry', () => {
  async function open() {
    const trigger = await findButton(/待我处理，1 项待处理/);
    userClick(trigger);
    await settle();
  }

  it('starts collapsed and opens submitted task details in the correct team', async () => {
    setup();
    expect(bodyHasText('首页设计')).toBe(false);
    await open();
    expect(queryNamed(HEADING, /待验收/)).not.toBeNull();
    expect(api.getProjectWorkflow).toHaveBeenCalledWith('project', {
      includeTasks: true,
      teamId: 'design',
    });
    userClick(getNamed('button', '查看任务：首页设计'));
    await settle();
    expect(useHitlInboxStore.getState().pendingProjectKey).toEqual({
      id: 'project',
      team: 'design',
    });
    expect(useSectionStore.getState().activeSection).toBe('tasks');
  });

  it('routes confirmation to the original conversation without approving it', async () => {
    api.getProjectWorkflow.mockResolvedValue({
      ...wf,
      tasks_detail: [{ task_id: 'task', status: 'completed' }],
    });
    useHitlInboxStore.setState({
      confirmations: {
        approval: {
          id: 'approval',
          roomId: room.id,
          eventId: '$approval',
          sender: '@leader:test',
          toolName: '发布',
          question: '现在发布吗？',
          timestamp: 1,
          approveReply: 'yes',
          rejectReply: 'no',
        },
      },
    });
    setup();
    await open();
    userClick(getNamed('button', '去确认：现在发布吗？'));
    await settle();
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe(room.id);
    expect(useHitlInboxStore.getState().confirmations.approval).toBeDefined();
  });

  it('does not mix running or completed tasks into intervention items', async () => {
    const states = [
      'failed',
      'blocked',
      'revision',
      'completed',
      'in_progress',
    ] as const;
    api.getProjectWorkflow.mockResolvedValue({
      ...wf,
      nodes: states.map((status) => ({
        id: status,
        name: `${status}任务`,
        status: 'pending',
      })),
      tasks_detail: states.map((status) => ({ task_id: status, status })),
    });
    setup();
    userClick(await findButton(/待我处理，3 项待处理/));
    await settle();
    for (const title of ['失败', '阻塞', '需修订']) {
      expect(queryNamed(HEADING, new RegExp(title))).not.toBeNull();
    }
    expect(bodyHasText('completed任务')).toBe(false);
    expect(bodyHasText('in_progress任务')).toBe(false);
  });

  it('shows zero without opening an empty panel', async () => {
    api.getProjectWorkflow.mockResolvedValue({
      ...wf,
      tasks_detail: [{ task_id: 'task', status: 'completed' }],
    });
    setup();
    await waitFor(() =>
      expect(
        getNamed<HTMLButtonElement>('button', /待我处理，0 项待处理/).disabled,
      ).toBe(true),
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('keeps update failures visible rather than treating them as an empty inbox', async () => {
    api.listProjects.mockResolvedValue({
      projects: [],
      total: 0,
      degraded: true,
    });
    setup();
    const trigger = await findButton(/数据待更新/);
    expect(trigger.disabled).toBe(false);
    userClick(trigger);
    await settle();
    expect(bodyHasText(/任务暂时无法更新/)).toBe(true);
  });

  it('reminds about newly actionable tasks while closed once per state change', async () => {
    api.getProjectWorkflow.mockResolvedValue({
      ...wf,
      tasks_detail: [{ task_id: 'task', status: 'in_progress' }],
    });
    const client = setup();
    await waitFor(() =>
      expect(
        getNamed<HTMLButtonElement>('button', /待我处理，0 项待处理/).disabled,
      ).toBe(true),
    );
    client.setQueryData(
      ['agentteams-project-workflow', 'design', 'project'],
      wf,
    );
    await waitFor(() => expect(api.notify).toHaveBeenCalledTimes(1));
    client.setQueryData(['agentteams-project-workflow', 'design', 'project'], {
      ...wf,
    });
    await settle();
    expect(api.notify).toHaveBeenCalledTimes(1);
  });
});
