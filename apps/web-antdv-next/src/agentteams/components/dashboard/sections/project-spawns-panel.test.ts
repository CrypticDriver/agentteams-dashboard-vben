import type {
  ProjectSpawnsResponse,
  SpawnMessagesResponse,
} from '@/lib/agentteams-projects-api';

/**
 * 项目「子会话」卡单测。
 *
 * 契约：
 *   · /spawns 404/405 → 整块隐藏（不留空壳、不报错）
 *   · 整卡标题可折叠（默认展开），收起只隐藏正文，标题/计数/副标题/刷新保留
 *   · 每个 Worker 分组可独立折叠（默认展开），不影响整卡与其他分组
 *   · 树按 root_session_id 递归，节点显示状态/时间/白名单/子会话数，caret 可折叠
 *   · 节点「消息」懒加载：404 空态、403 无权限、其余失败可重试
 *   · 消息正文超 6 行折叠，「展开」看全文
 *   · 整卡 / 分组折叠支持 Enter、Space 键盘激活
 */
import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import {
  cleanup,
  keydown,
  queryAll,
} from '@/components/ui/_shared/test-helpers';
import { ApiError } from '@/lib/api-error';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ProjectSpawnsPanel from './project-spawns-panel.vue';

const mockSpawns = vi.fn();
const mockMessages = vi.fn();

vi.mock('@/lib/agentteams-projects-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agentteams-projects-api')>()),
  getProjectSpawns: (...args: unknown[]) => mockSpawns(...args),
  getSpawnMessages: (...args: unknown[]) => mockMessages(...args),
}));

const wrappers: VueWrapper[] = [];

beforeEach(() => {
  mockSpawns.mockReset();
  mockMessages.mockReset();
});
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

const spawnsResponse: ProjectSpawnsResponse = {
  project_id: 'p1',
  workers: [
    {
      worker: 'alice',
      spawns: [
        {
          session_id: 'sub-root',
          name: '实现登录',
          status: 'running',
          last_activity: '2026-11-08T10:20:00Z',
          created_at: '2026-11-08T09:00:00Z',
          root_session_id: null,
          allowedTools: ['read_file'],
          skills: ['deploy'],
        },
        {
          session_id: 'sub-child',
          name: '补测试',
          status: 'done',
          root_session_id: 'sub-root',
        },
      ],
    },
  ],
};

const twoWorkerSpawns: ProjectSpawnsResponse = {
  project_id: 'p1',
  workers: [
    ...spawnsResponse.workers,
    {
      worker: 'bob',
      spawns: [
        {
          session_id: 'sub-bob',
          name: '巡检日志',
          status: 'idle',
          root_session_id: null,
        },
      ],
    },
  ],
};

/**
 * 等价于 testing-library 的 `render()` 返回的 container：test-utils 会在挂载点下
 * 包一层应用根节点，组件渲染出的内容都在这层里面。
 */
function renderPanel(): { container: HTMLElement } {
  const wrapper = mount(ProjectSpawnsPanel, {
    attachTo: document.body,
    props: { projectId: 'p1', teamId: 'team-a' },
  });
  wrappers.push(wrapper);
  return { container: wrapper.element.parentElement as HTMLElement };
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

/** 等价于 jest-dom 的 `toBeEmptyDOMElement`：注释节点（Vue 的 v-if 占位）不算内容。 */
function isEmptyDomElement(el: Element): boolean {
  return [...el.childNodes].every(
    (node) => node.nodeType === Node.COMMENT_NODE,
  );
}

/** 等价于 jest-dom 的 `toBeVisible`：在文档内，且自身与祖先都没被隐藏。 */
function isVisible(el: Element): boolean {
  if (!el.isConnected) return false;
  for (let cur: Element | null = el; cur; cur = cur.parentElement) {
    if (cur.hasAttribute('hidden')) return false;
    const style = getComputedStyle(cur);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse' ||
      style.opacity === '0'
    ) {
      return false;
    }
  }
  return true;
}

async function pressKey(el: Element, key: string): Promise<void> {
  keydown(el, key);
  await nextTick();
}

function cardToggle() {
  return getButton('展开或收起子会话');
}

function workerToggle(worker = 'alice') {
  return getButton(`展开或收起 ${worker}`);
}

function controlledPanel(toggle: HTMLElement): HTMLElement {
  const id = toggle.getAttribute('aria-controls');
  expect(id).toBeTruthy();
  const panel = document.querySelector<HTMLElement>(`[id="${id as string}"]`);
  expect(panel).not.toBeNull();
  return panel as HTMLElement;
}

describe('projectSpawnsPanel', () => {
  it('hides the whole block when the spawn endpoint is absent (404/405)', async () => {
    mockSpawns.mockRejectedValue(new ApiError('not found', 404, '/spawns'));
    const { container } = renderPanel();

    await vi.waitFor(() => expect(mockSpawns).toHaveBeenCalled());
    await vi.waitFor(() => expect(isEmptyDomElement(container)).toBe(true));
  });

  it('renders the recursive tree with status, whitelists and child count', async () => {
    mockSpawns.mockResolvedValue(spawnsResponse);
    renderPanel();

    await vi.waitFor(() => expect(getByText('实现登录')).toBeTruthy());
    expect(getByText('补测试')).toBeTruthy();
    expect(getByText('进行中')).toBeTruthy();
    expect(getByText('已完成')).toBeTruthy();
    expect(getByText('工具白名单')).toBeTruthy();
    expect(getByText('read_file')).toBeTruthy();
    expect(getByText('技能白名单')).toBeTruthy();
    expect(getByText('deploy')).toBeTruthy();
    expect(getByText('1 子会话')).toBeTruthy();
    expect(mockSpawns).toHaveBeenCalledWith('p1', 'team-a', expect.anything());
  });

  it('collapses and expands a node subtree with the caret', async () => {
    mockSpawns.mockResolvedValue(spawnsResponse);
    renderPanel();

    await vi.waitFor(() => expect(getByText('补测试')).toBeTruthy());
    await click(getButton(/展开或收起 实现登录/));
    expect(byText('补测试')).toHaveLength(0);

    await click(getButton(/展开或收起 实现登录/));
    expect(getByText('补测试')).toBeTruthy();
  });

  it('treats a 404 message stream as the empty state', async () => {
    mockSpawns.mockResolvedValue(spawnsResponse);
    mockMessages.mockRejectedValue(new ApiError('missing', 404, '/messages'));
    renderPanel();

    await vi.waitFor(() => expect(getByText('实现登录')).toBeTruthy());
    await click(buttons(/消息/)[0] as HTMLElement);

    await vi.waitFor(() => expect(getByText('暂无消息')).toBeTruthy());
    expect(mockMessages).toHaveBeenCalledWith(
      'p1',
      'sub-root',
      expect.anything(),
    );
  });

  it('shows the forbidden state on 403', async () => {
    mockSpawns.mockResolvedValue(spawnsResponse);
    mockMessages.mockRejectedValue(new ApiError('denied', 403, '/messages'));
    renderPanel();

    await vi.waitFor(() => expect(getByText('实现登录')).toBeTruthy());
    await click(buttons(/消息/)[0] as HTMLElement);

    await vi.waitFor(() => expect(getByText('无权限查看')).toBeTruthy());
  });

  it('retries a failed message load and renders has_more', async () => {
    mockSpawns.mockResolvedValue(spawnsResponse);
    const ok: SpawnMessagesResponse = {
      session_id: 'sub-root',
      messages: [
        {
          seq: 1,
          role: 'user',
          name: 'alice',
          content: '请实现登录',
          created_at: '2026-11-08T09:01:00Z',
        },
      ],
      has_more: true,
    };
    mockMessages
      .mockRejectedValueOnce(new ApiError('boom', 500, '/messages'))
      .mockResolvedValueOnce(ok);
    renderPanel();

    await vi.waitFor(() => expect(getByText('实现登录')).toBeTruthy());
    await click(buttons(/消息/)[0] as HTMLElement);
    await vi.waitFor(() => expect(getButton(/加载失败 · 重试/)).toBeTruthy());

    await click(getButton(/加载失败 · 重试/));
    await vi.waitFor(() => expect(getByText('请实现登录')).toBeTruthy());
    expect(getByText('仅显示最近 1 条')).toBeTruthy();
  });

  it('folds long message content behind 展开 and reveals it on click', async () => {
    mockSpawns.mockResolvedValue(spawnsResponse);
    const lines = Array.from({ length: 8 }, (_, i) => `line-${i + 1}`);
    mockMessages.mockResolvedValue({
      session_id: 'sub-root',
      messages: [{ seq: 1, role: 'assistant', content: lines.join('\n') }],
      has_more: false,
    } satisfies SpawnMessagesResponse);
    renderPanel();

    await vi.waitFor(() => expect(getByText('实现登录')).toBeTruthy());
    await click(buttons(/消息/)[0] as HTMLElement);

    await vi.waitFor(() => expect(getByText(/line-1/)).toBeTruthy());
    expect(getByText(/line-1/).textContent).not.toContain('line-7');
    expect(getByText(/line-1/).textContent).not.toContain('line-8');

    await click(getButton('展开'));
    expect(getByText(/line-1/).textContent).toContain('line-8');
    expect(getButton('收起')).toBeTruthy();
  });

  it('hides the whole block on 405 as well', async () => {
    mockSpawns.mockRejectedValue(
      new ApiError('method not allowed', 405, '/spawns'),
    );
    const { container } = renderPanel();

    await vi.waitFor(() => expect(mockSpawns).toHaveBeenCalled());
    await vi.waitFor(() => expect(isEmptyDomElement(container)).toBe(true));
  });

  it('starts expanded and folds only the body when the header title is clicked', async () => {
    mockSpawns.mockResolvedValue(spawnsResponse);
    renderPanel();

    await vi.waitFor(() => expect(getByText('实现登录')).toBeTruthy());
    const toggle = cardToggle();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(controlledPanel(toggle).hasAttribute('hidden')).toBe(false);

    await click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(controlledPanel(toggle).hasAttribute('hidden')).toBe(true);
    expect(isVisible(getByText('实现登录'))).toBe(false);
    // 收起只隐藏正文：副标题、计数与刷新按钮仍在
    expect(isVisible(getByText('按 Worker 分组 · 共 2 个'))).toBe(true);
    expect(isVisible(getButton('刷新子会话'))).toBe(true);

    await click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(isVisible(getByText('实现登录'))).toBe(true);
  });

  it('keeps refresh working while the card is collapsed without re-expanding it', async () => {
    mockSpawns.mockResolvedValue(spawnsResponse);
    renderPanel();

    await vi.waitFor(() => expect(getByText('实现登录')).toBeTruthy());
    const toggle = cardToggle();
    await click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(mockSpawns).toHaveBeenCalledTimes(1);

    await click(getButton('刷新子会话'));

    await vi.waitFor(() => expect(mockSpawns).toHaveBeenCalledTimes(2));
    expect(mockSpawns).toHaveBeenLastCalledWith(
      'p1',
      'team-a',
      expect.anything(),
    );
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('collapses one worker group without collapsing the card or other groups', async () => {
    mockSpawns.mockResolvedValue(twoWorkerSpawns);
    renderPanel();

    await vi.waitFor(() => expect(getByText('实现登录')).toBeTruthy());
    const toggle = workerToggle('alice');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(controlledPanel(toggle).hasAttribute('hidden')).toBe(false);

    await click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(controlledPanel(toggle).hasAttribute('hidden')).toBe(true);
    expect(isVisible(getByText('实现登录'))).toBe(false);
    expect(isVisible(getByText('补测试'))).toBe(false);
    // 整卡与其他分组不受影响
    expect(cardToggle().getAttribute('aria-expanded')).toBe('true');
    expect(isVisible(getByText('巡检日志'))).toBe(true);

    await click(toggle);
    expect(isVisible(getByText('实现登录'))).toBe(true);
  });

  it('keeps node-level collapse and message toggles working inside an open group', async () => {
    mockSpawns.mockResolvedValue(spawnsResponse);
    mockMessages.mockRejectedValue(new ApiError('missing', 404, '/messages'));
    renderPanel();

    await vi.waitFor(() => expect(getByText('实现登录')).toBeTruthy());
    expect(cardToggle().getAttribute('aria-expanded')).toBe('true');
    expect(workerToggle().getAttribute('aria-expanded')).toBe('true');

    await click(getButton(/展开或收起 实现登录/));
    expect(byText('补测试')).toHaveLength(0);

    await click(buttons(/消息/)[0] as HTMLElement);
    await vi.waitFor(() => expect(getByText('暂无消息')).toBeTruthy());
    expect(mockMessages).toHaveBeenCalledWith(
      'p1',
      'sub-root',
      expect.anything(),
    );

    // 节点级操作不改变整卡/分组的展开态
    expect(cardToggle().getAttribute('aria-expanded')).toBe('true');
    expect(workerToggle().getAttribute('aria-expanded')).toBe('true');
  });

  it('activates the card and group toggles with Enter and Space', async () => {
    mockSpawns.mockResolvedValue(twoWorkerSpawns);
    renderPanel();

    await vi.waitFor(() => expect(getByText('实现登录')).toBeTruthy());
    const card = cardToggle();

    await pressKey(card, 'Enter');
    expect(card.getAttribute('aria-expanded')).toBe('false');
    expect(isVisible(getByText('实现登录'))).toBe(false);

    await pressKey(card, ' ');
    expect(card.getAttribute('aria-expanded')).toBe('true');
    expect(isVisible(getByText('实现登录'))).toBe(true);

    const group = workerToggle('alice');
    await pressKey(group, 'Enter');
    expect(group.getAttribute('aria-expanded')).toBe('false');
    expect(isVisible(getByText('实现登录'))).toBe(false);

    await pressKey(group, ' ');
    expect(group.getAttribute('aria-expanded')).toBe('true');
    expect(isVisible(getByText('实现登录'))).toBe(true);
  });
});
