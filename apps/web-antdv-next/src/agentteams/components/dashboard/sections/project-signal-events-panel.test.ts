import type { ProjectSignalEventsResponse } from '@/lib/agentteams-projects-api';

/**
 * 项目信号流面板单测（controller /signal-events 读端，上游 #1433）。
 *
 * 契约：
 *   · 打开时加载首页，事件按 id 去重、按时间升序保留、渲染时新→旧
 *   · `next_cursor` 存在时提供「加载更早」，翻页追加旧事件
 *   · 404（旧 Controller）→ 升级占位，不渲染错误
 */
import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { cleanup, queryAll } from '@/components/ui/_shared/test-helpers';
import { ApiError } from '@/lib/api-error';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ProjectSignalEventsPanel from './project-signal-events-panel.vue';

const mockSignal = vi.fn();

vi.mock('@/lib/agentteams-projects-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agentteams-projects-api')>()),
  getProjectSignalEvents: (...args: unknown[]) => mockSignal(...args),
}));

const wrappers: VueWrapper[] = [];

beforeEach(() => {
  mockSignal.mockReset();
});
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

function renderPanel() {
  const wrapper = mount(ProjectSignalEventsPanel, {
    attachTo: document.body,
    props: { projectId: 'p1', teamId: 'team-a' },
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

const firstPage: ProjectSignalEventsResponse = {
  project_id: 'p1',
  count: 2,
  next_cursor: 'cursor-1',
  events: [
    {
      event_id: 'e1',
      task_id: '',
      event_type: 'SIG_PAUSE',
      is_signal: true,
      source_event: { origin: 'controller' },
      occurred_at: '2026-11-04T09:00:00Z',
      payload: { source: 'user' },
    },
    {
      event_id: 'e2',
      task_id: 't1',
      event_type: 'SIG_ESCALATE',
      is_signal: true,
      source_event: { origin: 'teamharness', request_id: 'r1' },
      occurred_at: '2026-11-04T09:05:00Z',
    },
  ],
};

const olderPage: ProjectSignalEventsResponse = {
  project_id: 'p1',
  count: 1,
  events: [
    {
      event_id: 'e0',
      task_id: '',
      event_type: 'SIG_RESUME',
      is_signal: false,
      source_event: { origin: 'controller' },
      occurred_at: '2026-11-04T08:55:00Z',
    },
  ],
};

describe('projectSignalEventsPanel', () => {
  it('loads the latest page on open and renders newest first', async () => {
    mockSignal.mockResolvedValue(firstPage);
    renderPanel();

    await click(getButton(/信号/));

    await vi.waitFor(() => expect(getByText('SIG_PAUSE')).toBeTruthy());
    expect(getByText('SIG_ESCALATE')).toBeTruthy();
    expect(mockSignal).toHaveBeenCalledWith('p1', 'team-a', { limit: 50 });
    // 新→旧：SIG_ESCALATE(09:05) 在 SIG_PAUSE(09:00) 之前。
    const labels = byText(/^SIG_/).map((el) => el.textContent);
    expect(labels).toEqual(['SIG_ESCALATE', 'SIG_PAUSE']);
  });

  it('loads older events with the retained cursor', async () => {
    mockSignal
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce(olderPage);
    renderPanel();

    await click(getButton(/信号/));
    await vi.waitFor(() => expect(getByText('SIG_PAUSE')).toBeTruthy());

    await click(getButton('加载更早的信号'));

    await vi.waitFor(() => expect(getByText('SIG_RESUME')).toBeTruthy());
    expect(mockSignal).toHaveBeenLastCalledWith('p1', 'team-a', {
      limit: 50,
      cursor: 'cursor-1',
    });
  });

  it('renders the upgrade placeholder on 404', async () => {
    mockSignal.mockRejectedValue(
      new ApiError('not found', 404, 'signal-events'),
    );
    renderPanel();

    await click(getButton(/信号/));
    await vi.waitFor(() => expect(getByText(/信号端点未部署/)).toBeTruthy());
  });
});
