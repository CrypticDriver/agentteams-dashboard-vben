import type { ProjectAttentionResponse } from '@/lib/agentteams-projects-api';

/**
 * 项目待决策面板单测（controller /attention 读端，上游 #1434）。
 *
 * 契约：
 *   · 打开时加载未处理项，显示未处理计数与超时计数
 *   · 绑定了任务房间的项可深链到聊天；未绑定的只读
 *   · 404（旧 Controller）→ 升级占位，不渲染错误
 */
import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { cleanup, queryAll } from '@/components/ui/_shared/test-helpers';
import { ApiError } from '@/lib/api-error';
import { openChatRoom } from '@/lib/open-chat-room';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ProjectAttentionPanel from './project-attention-panel.vue';

const mockAttention = vi.fn();

vi.mock('@/lib/agentteams-projects-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agentteams-projects-api')>()),
  getProjectAttention: (...args: unknown[]) => mockAttention(...args),
}));

vi.mock('@/lib/open-chat-room', () => ({
  openChatRoom: vi.fn(),
}));

const wrappers: VueWrapper[] = [];

beforeEach(() => {
  mockAttention.mockReset();
});
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

function renderPanel(now: number) {
  const wrapper = mount(ProjectAttentionPanel, {
    attachTo: document.body,
    props: { projectId: 'p1', teamId: 'team-a', now },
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

const response: ProjectAttentionResponse = {
  project_id: 'p1',
  count: 2,
  items: [
    {
      task_id: 't1',
      task_title: '实现登录',
      task_status: 'in_progress',
      room_id: '!task-t1:example.org',
      kind: 'approval',
      question: '是否允许部署到生产？',
      attempt: 1,
      requested_at: '2026-11-04T09:00:00Z',
      resolved: false,
      expires_at: '2026-11-04T09:30:00Z',
    },
    {
      task_id: 't2',
      task_title: '生成报告',
      task_status: 'in_progress',
      kind: 'decision',
      question: '选哪个方案？',
      attempt: 0,
      requested_at: '2026-11-04T09:10:00Z',
      resolved: false,
    },
  ],
};

describe('projectAttentionPanel', () => {
  it('loads on open and shows unresolved + overdue counts', async () => {
    mockAttention.mockResolvedValue(response);
    renderPanel(Date.parse('2026-11-04T09:45:00Z'));

    await click(getButton(/待决策/));

    await vi.waitFor(() =>
      expect(getByText('是否允许部署到生产？')).toBeTruthy(),
    );
    expect(getByText('选哪个方案？')).toBeTruthy();
    expect(mockAttention).toHaveBeenCalledWith('p1', 'team-a');
    // t1 已过 expires_at，t2 无 deadline：徽标与行内各出现一次。
    expect(getByText('超时 1')).toBeTruthy();
    expect(getByText(/已超时/)).toBeTruthy();
  });

  it('deep-links only room-bound items', async () => {
    mockAttention.mockResolvedValue(response);
    renderPanel(Date.parse('2026-11-04T09:20:00Z'));

    await click(getButton(/待决策/));
    await vi.waitFor(() =>
      expect(getByText('是否允许部署到生产？')).toBeTruthy(),
    );

    await click(
      getByText('是否允许部署到生产？').closest('button') as HTMLElement,
    );
    expect(openChatRoom).toHaveBeenCalledWith('!task-t1:example.org');
    // t2 没有 room_id，是只读行，点击不会触发深链。
    expect(getByText('选哪个方案？').closest('button')).toBeNull();
  });

  it('renders the upgrade placeholder on 404', async () => {
    mockAttention.mockRejectedValue(
      new ApiError('not found', 404, 'attention'),
    );
    renderPanel(Date.now());

    await click(getButton(/待决策/));
    await vi.waitFor(() => expect(getByText(/待决策端点未部署/)).toBeTruthy());
  });
});
