import type { RoomInfo } from './room-info';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ChatPanel from './ChatPanel.vue';

const api = vi.hoisted(() => ({
  listProjects: vi.fn(),
  getProjectWorkflow: vi.fn(),
}));
vi.mock('@/lib/agentteams-projects-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agentteams-projects-api')>()),
  listProjects: api.listProjects,
  getProjectWorkflow: api.getProjectWorkflow,
}));
vi.mock('./ChatRoom.vue', async () => {
  const vue = await import('vue');
  return {
    default: vue.defineComponent({
      name: 'ChatRoomStub',
      inheritAttrs: false,
      props: {
        roomName: { type: String, required: true },
        integratedSidebar: { type: Boolean, default: undefined },
      },
      setup(props, { slots }) {
        return () =>
          vue.h(
            'div',
            { 'data-integrated-sidebar': String(props.integratedSidebar) },
            [props.roomName, slots.headerActions?.()],
          );
      },
    }),
  };
});

const teamRoom: RoomInfo = {
  id: '!team:test',
  name: '设计群聊',
  type: 'team',
  members: [],
  parentTeam: 'design',
  team: { name: 'design', teamName: '设计团队' } as RoomInfo['team'],
};

const wrappers: Array<{ unmount: () => void }> = [];

function renderChat(room: RoomInfo) {
  wrappers.push(
    mount(ChatPanel, {
      attachTo: document.body,
      props: { room, rooms: [room], contextPanel: null },
      global: {
        plugins: [
          [
            VueQueryPlugin,
            {
              queryClient: new QueryClient({
                defaultOptions: { queries: { retry: false, gcTime: 0 } },
              }),
            },
          ],
        ],
      },
    }),
  );
}

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/** 等价于 testing-library 的 `getByText`：按元素自身文本精确匹配，且只能命中一个。 */
function getByText(text: string): HTMLElement {
  const hits = [...document.body.querySelectorAll<HTMLElement>('*')].filter(
    (el) => ownText(el) === text,
  );
  if (hits.length !== 1) {
    throw new Error(`按文本「${text}」命中 ${hits.length} 个元素`);
  }
  return hits[0] as HTMLElement;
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

const HEADING = 'h1, h2, h3, h4, h5, h6';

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
  useHitlInboxStore.setState({ confirmations: {}, pendingChatRoomId: null });
  api.listProjects.mockResolvedValue({
    projects: [
      {
        project_id: 'project',
        title: '网站改版',
        team_id: 'design',
        status: 'active',
      },
      { project_id: 'other-project', team_id: 'other', status: 'active' },
    ],
    total: 2,
  });
  api.getProjectWorkflow.mockResolvedValue({
    project_id: 'project',
    title: '网站改版',
    status: 'active',
    team_id: 'design',
    nodes: [{ id: 'task', name: '首页设计', status: 'in-progress' }],
    tasks_detail: [{ task_id: 'task', status: 'submitted' }],
    edges: [],
    next: [],
    interrupts: [],
  });
});
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

describe('chat task note entry points', () => {
  it('shows a scoped task note in a Team group without changing it into an assistant DM', async () => {
    useHitlInboxStore.setState({
      confirmations: {
        approval: {
          id: 'approval',
          roomId: teamRoom.id,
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
    renderChat(teamRoom);
    const title = getByText('设计群聊');
    expect(
      title.closest('[data-integrated-sidebar]')?.dataset.integratedSidebar,
    ).toBe('true');
    userClick(
      await waitFor(() =>
        getNamed<HTMLButtonElement>('button', /待我处理，2 项待处理/),
      ),
    );
    await settle();
    expect(getByText('首页设计')).toBeTruthy();
    expect(queryNamed(HEADING, /待验收/)).not.toBeNull();
    expect(api.getProjectWorkflow).toHaveBeenCalledTimes(1);
    expect(api.getProjectWorkflow).toHaveBeenCalledWith('project', {
      includeTasks: true,
      teamId: 'design',
    });
    userClick(getNamed('button', '去确认：现在发布吗？'));
    await settle();
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe(teamRoom.id);
    expect(useHitlInboxStore.getState().confirmations.approval).toBeDefined();
  });

  it('does not add a task note to an ordinary Worker DM', () => {
    renderChat({
      id: '!worker:test',
      name: 'Worker 私聊',
      type: 'worker',
      members: [],
      parentTeam: 'design',
    });
    expect(queryNamed('aside, [role="complementary"]', '任务便签')).toBeNull();
    expect(getByText('Worker 私聊').dataset.integratedSidebar).toBe('false');
    expect(api.listProjects).not.toHaveBeenCalled();
  });
});
