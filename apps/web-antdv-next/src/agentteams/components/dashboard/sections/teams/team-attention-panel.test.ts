/**
 * 团队待决策面板单测（controller /teams/{name}/attention 读端，上游 #1503）。
 *
 * 契约：
 *   · 打开时加载收件箱，显示未处理计数与超时计数
 *   · 绑定了房间的项深链到聊天；只有项目绑定的项深链到任务看板
 *   · 未通知 / 通知缺口在行内标出，便于区分「没人被通知」和「通知了没回复」
 *   · 截断时提示还有更多匹配项
 *   · 404（旧 Controller）→ 升级占位，不渲染错误
 */
import type { TeamAttentionResponse } from '@/lib/agentteams-api';

import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { cleanup, queryAll } from '@/components/ui/_shared/test-helpers';
import { ApiError } from '@/lib/api-error';
import { openChatRoom } from '@/lib/open-chat-room';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import TeamAttentionPanel from './team-attention-panel.vue';

const mockAttention = vi.fn();

vi.mock('@/lib/agentteams-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agentteams-api')>()),
  agentteamsApi: {
    getTeamAttention: (...args: unknown[]) => mockAttention(...args),
  },
}));

vi.mock('@/lib/open-chat-room', () => ({
  openChatRoom: vi.fn(),
}));

const setPendingProjectKey = vi.fn();
const setActiveSection = vi.fn();

vi.mock('@/lib/hitl-inbox', () => ({
  useHitlInboxStore: {
    getState: () => ({ setPendingProjectKey }),
  },
}));

vi.mock('@/lib/section-store', () => ({
  useSectionStore: {
    getState: () => ({ setActiveSection }),
  },
}));

const wrappers: VueWrapper[] = [];

beforeEach(() => {
  mockAttention.mockReset();
  setPendingProjectKey.mockReset();
  setActiveSection.mockReset();
  // 原版靠用例顺序之外的全局配置清调用记录；这里显式清，否则上一条用例的
  // 深链调用会让「not.toHaveBeenCalled」误判。
  vi.mocked(openChatRoom).mockReset();
});
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

const response: TeamAttentionResponse = {
  team_id: 'biz-team',
  count: 3,
  truncated: false,
  items: [
    {
      taskId: 't1',
      eventId: '$evt-1',
      teamId: 'biz-team',
      projectId: 'p1',
      kind: 'approval',
      question: '是否允许部署到生产？',
      options: [
        { id: 'yes', label: '允许', description: '' },
        { id: 'no', label: '拒绝', description: '' },
      ],
      requestedAt: '2026-11-04T09:00:00Z',
      timeoutAt: '2026-11-04T09:30:00Z',
      overdue: true,
      resolved: false,
      resolvedVia: null,
      resolvedBy: null,
      resolvedAt: null,
      resolution: null,
      freeform: false,
      notified: null,
      roomId: '!task-t1:example.org',
      url: '/projects/p1/tasks/t1',
    },
    {
      taskId: 't2',
      eventId: null,
      teamId: 'biz-team',
      projectId: 'p2',
      kind: 'decision',
      question: '选哪个方案？',
      options: [],
      requestedAt: '2026-11-04T09:10:00Z',
      timeoutAt: '2099-01-01T00:00:00Z',
      overdue: false,
      resolved: false,
      resolvedVia: null,
      resolvedBy: null,
      resolvedAt: null,
      resolution: null,
      freeform: true,
      notified: {
        sent: true,
        roomAccepted: true,
        channelAccepted: null,
        recipients: [],
        gaps: ['dm'],
        at: '2026-11-04T09:10:01Z',
      },
      roomId: '',
      url: '/projects/p2/tasks/t2',
    },
    {
      taskId: 't3',
      eventId: '$evt-3',
      teamId: 'biz-team',
      projectId: 'p3',
      kind: 'escalation',
      question: '升级处理？',
      options: [],
      requestedAt: '2026-11-04T08:00:00Z',
      timeoutAt: '2026-11-04T08:30:00Z',
      overdue: false,
      resolved: true,
      resolvedVia: 'matrix',
      resolvedBy: 'alice',
      resolvedAt: '2026-11-04T08:20:00Z',
      resolution: 'approved',
      freeform: false,
      notified: null,
      roomId: '',
      url: '/projects/p3/tasks/t3',
    },
  ],
};

function renderPanel(defaultOpen = true) {
  const wrapper = mount(TeamAttentionPanel, {
    attachTo: document.body,
    props: { teamName: 'biz-team', defaultOpen },
  });
  wrappers.push(wrapper);
  return wrapper;
}

function accName(el: Element): string {
  return (
    el.getAttribute('aria-label') ??
    (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim()
  );
}

/** 等价于 `screen.queryAllByRole('button', { name })`。 */
function buttons(name: RegExp | string): HTMLElement[] {
  return queryAll('button, [role="button"]').filter((el) =>
    typeof name === 'string' ? accName(el) === name : name.test(accName(el)),
  );
}

/** 等价于 `screen.getByRole('button', { name })`：必须恰好命中一个。 */
function getButton(name: RegExp | string): HTMLElement {
  const found = buttons(name);
  if (found.length !== 1) {
    throw new Error(`按钮 ${String(name)} 期望 1 个，实际 ${found.length} 个`);
  }
  return found[0] as HTMLElement;
}

/** 等价于 `screen.queryAllByText`：按元素自身的文本节点匹配。 */
function byText(matcher: RegExp | string, root: ParentNode = document.body) {
  return [...root.querySelectorAll<HTMLElement>('*')].filter((el) => {
    const own = [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .replaceAll(/\s+/g, ' ')
      .trim();
    if (!own) return false;
    return typeof matcher === 'string' ? own === matcher : matcher.test(own);
  });
}

/** 等价于 `screen.getByText`：必须恰好命中一个。 */
function getByText(matcher: RegExp | string, root?: ParentNode): HTMLElement {
  const found = byText(matcher, root);
  if (found.length !== 1) {
    throw new Error(
      `文本 ${String(matcher)} 期望 1 处，实际 ${found.length} 处`,
    );
  }
  return found[0] as HTMLElement;
}

/** 原版 fireEvent 在 act 里同步刷新；Vue 的渲染是异步的，所以点完等一拍。 */
async function click(el: Element): Promise<void> {
  (el as HTMLElement).click();
  await nextTick();
}

describe('teamAttentionPanel', () => {
  it('loads on open and shows unresolved + overdue counts', async () => {
    mockAttention.mockResolvedValue(response);
    renderPanel();

    await vi.waitFor(() => expect(getByText('2')).toBeTruthy());
    expect(getByText(/超时 1/)).toBeTruthy();
    expect(mockAttention).toHaveBeenCalledWith('biz-team');
  });

  it('renders rows with kind, question, and notification gaps', async () => {
    mockAttention.mockResolvedValue(response);
    renderPanel();

    await vi.waitFor(() =>
      expect(getByText(/是否允许部署到生产/)).toBeTruthy(),
    );
    expect(getByText(/2 个选项/)).toBeTruthy();
    expect(getByText(/自由回答/)).toBeTruthy();
    expect(getByText(/已超时/)).toBeTruthy();
    expect(getByText(/已处理/)).toBeTruthy();
    expect(getByText(/通知缺口 1/)).toBeTruthy();
  });

  it('maps type / project / task / time into each row (列表映射)', async () => {
    mockAttention.mockResolvedValue(response);
    renderPanel();

    await vi.waitFor(() =>
      expect(getByText(/approval · 2 个选项/)).toBeTruthy(),
    );
    expect(getByText('p1')).toBeTruthy();
    expect(getByText('· t1')).toBeTruthy();
    // Relative time is computed against the local clock; assert the shape
    // instead of a fixed day count so the test stays date-independent.
    expect(byText(/\d+(秒|分钟|小时|天)前/).length).toBeGreaterThan(0);
  });

  it('deep-links a room-bound row into chat', async () => {
    mockAttention.mockResolvedValue(response);
    renderPanel();

    const row = await vi.waitFor(() => getButton(/是否允许部署到生产/));
    await click(row);
    expect(openChatRoom).toHaveBeenCalledWith('!task-t1:example.org');
    expect(setPendingProjectKey).not.toHaveBeenCalled();
  });

  it('deep-links a project-only row into the task board', async () => {
    mockAttention.mockResolvedValue(response);
    renderPanel();

    const row = await vi.waitFor(() => getButton(/选哪个方案/));
    await click(row);
    expect(openChatRoom).not.toHaveBeenCalled();
    expect(setPendingProjectKey).toHaveBeenCalledWith({
      id: 'p2',
      team: 'biz-team',
    });
    expect(setActiveSection).toHaveBeenCalledWith('tasks');
  });

  it('notes truncation when the controller cut the list', async () => {
    mockAttention.mockResolvedValue({ ...response, truncated: true });
    renderPanel();

    await vi.waitFor(() => expect(getByText(/还有更多匹配项/)).toBeTruthy());
  });

  it('renders the upgrade placeholder for 404 instead of an error', async () => {
    mockAttention.mockRejectedValue(
      new ApiError('not found', 404, '/teams/biz-team/attention'),
    );
    renderPanel();

    await vi.waitFor(() => expect(getByText(/上游 #1503/)).toBeTruthy());
  });

  it('loads lazily when collapsed and triggers on expand', async () => {
    mockAttention.mockResolvedValue(response);
    renderPanel(false);

    expect(mockAttention).not.toHaveBeenCalled();
    await click(getButton(/团队待决策/));
    await vi.waitFor(() => expect(mockAttention).toHaveBeenCalledTimes(1));
  });
});
