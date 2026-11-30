import type { BoardTask } from '@/hooks/use-task-board';

import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { cleanup, query, queryAll } from '@/components/ui/_shared/test-helpers';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import TasksSection from './tasks-section.vue';

// 9/17 装验反馈回归：任务看板项目视图**右栏详情独立滚动**——
// 详情卡内层必须有 overflow-y-auto + max-h 容器（滚动只动详情，
// 不带着整个页面滚）。mock 面=数据 hooks（组件逻辑不动）。
// 与原版的差别只在形状：这里的 hooks 返回 ref / computed（目标端约定）。

const FAKE_PROJECT = {
  runId: 'proj-1',
  name: '测试项目',
  status: 'in_progress' as const,
  roomId: '!room:example.org',
  workers: ['w1'],
  phases: [],
  createdAt: 1,
  source: 'minio', // minio 源 → 右栏渲染任务网格（不拉 WorkflowDetail API）
};

vi.mock('@/lib/matrix-store', async () => {
  const { computed } = await import('vue');
  return {
    useMatrixStore: (fn: (_s: unknown) => unknown) =>
      computed(() => fn({ isLoggedIn: true })),
  };
});
vi.mock('@/components/dashboard/use-active-section', () => ({
  useActiveSection: () => ({ setActiveSection: vi.fn() }),
}));
vi.mock('@/hooks/use-agentteams-managers', async () => {
  const { ref } = await import('vue');
  return { useManagers: () => ({ data: ref([]) }) };
});
vi.mock('@/hooks/use-agentteams-workers', async () => {
  const { ref } = await import('vue');
  return { useWorkers: () => ({ data: ref([]) }) };
});
vi.mock('@/hooks/use-projects', async () => {
  const { ref } = await import('vue');
  return {
    useApiTaskBoard: () => ({
      projects: ref([FAKE_PROJECT]),
      tasks: ref(viewPreference.tasks),
      degraded: ref(false),
      isLoading: ref(false),
      refetch: vi.fn(),
    }),
  };
});
vi.mock('@/hooks/use-task-board', async () => {
  const { ref } = await import('vue');
  return {
    useMergedTaskBoard: () => ({
      projects: ref([]),
      tasks: ref([]),
      scannedKeys: ref([]),
      matchedPrefixes: ref([]),
      bucket: ref('b'),
      error: ref(null),
      isLoading: ref(false),
      refetch: vi.fn(),
    }),
    useLogTaskBoardScan: vi.fn(),
  };
});
vi.mock('@/lib/task-store', async () => {
  const { computed } = await import('vue');
  return {
    useTaskStore: (sel: (_s: unknown) => unknown) =>
      computed(() => sel({ tasks: {}, clearTasks: vi.fn() })),
  };
});
vi.mock('@/lib/hitl-inbox', () => ({
  useHitlInboxStore: {
    getState: () => ({ takePendingProjectKey: () => null }),
  },
}));
const viewPreference = vi.hoisted(() => ({
  value: 'projects',
  tasks: [] as BoardTask[],
}));
// 视图模式/选中项目持久化：直接给 projects 视图 + 选中 proj-1
vi.mock('@/lib/use-persistent-state', async () => {
  const { ref } = await import('vue');
  return {
    usePersistentState: (key: string, initial: unknown) => {
      if (key === 'agentteams:tasks-view')
        return [ref(viewPreference.value), vi.fn()];
      if (key === 'agentteams:tasks-selected-project')
        return [ref('proj-1'), vi.fn()];
      return [ref(initial), vi.fn()];
    },
  };
});

// 真实 vue-query 环境（项目视图的 room 时间戳兜底 hook 走 useQueries；
// 此处 query 均为空列表/不启用，零网络）。
const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

const wrappers: VueWrapper[] = [];

const renderSection = () => {
  const queryClient = makeQueryClient();
  const wrapper = mount(TasksSection, {
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  return wrapper;
};

/** 等价于 testing-library 的 `cleanup()`：卸载所有已挂载的实例并清空 body。 */
function unmountAll(): void {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
}

function accName(el: Element): string {
  return (
    el.getAttribute('aria-label') ??
    (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim()
  );
}

/** 等价于 `queryAllByRole('button', { name })`。 */
function buttons(
  name: RegExp | string,
  root: ParentNode = document.body,
): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>('button, [role="button"]'),
  ].filter((el) =>
    typeof name === 'string' ? accName(el) === name : name.test(accName(el)),
  );
}

function getButton(name: RegExp | string, root?: ParentNode): HTMLElement {
  const found = buttons(name, root);
  if (found.length !== 1) {
    throw new Error(`按钮 ${String(name)} 期望 1 个，实际 ${found.length} 个`);
  }
  return found[0] as HTMLElement;
}

/** 等价于 `queryAllByText`：按元素自身的文本节点匹配。 */
function byText(
  matcher: RegExp | string,
  root: ParentNode = document.body,
): HTMLElement[] {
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

/** 等价于 `getByText`：必须恰好命中一个。 */
function getByText(matcher: RegExp | string, root?: ParentNode): HTMLElement {
  const found = byText(matcher, root);
  if (found.length !== 1) {
    throw new Error(
      `文本 ${String(matcher)} 期望 1 处，实际 ${found.length} 处`,
    );
  }
  return found[0] as HTMLElement;
}

/** 等价于 `getByLabelText`（本文件只用到 aria-label 这一种标注方式）。 */
function byLabel(
  label: string,
  root: ParentNode = document.body,
): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(`[aria-label="${label}"]`)];
}

function getByLabel(label: string, root?: ParentNode): HTMLElement {
  const found = byLabel(label, root);
  if (found.length !== 1) {
    throw new Error(`标注 ${label} 期望 1 处，实际 ${found.length} 处`);
  }
  return found[0] as HTMLElement;
}

/** 等价于 `getByRole('region', { name })`：带可访问名的 <section>。 */
function getRegion(name: string): HTMLElement {
  const found = queryAll(
    `section[aria-label="${name}"], [role="region"][aria-label="${name}"]`,
  );
  if (found.length !== 1) {
    throw new Error(`region ${name} 期望 1 个，实际 ${found.length} 个`);
  }
  return found[0] as HTMLElement;
}

/** 原版 fireEvent 在 act 里同步刷新；Vue 的渲染是异步的，所以点完等一拍。 */
async function click(el: Element): Promise<void> {
  (el as HTMLElement).click();
  await nextTick();
}

describe('任务看板项目视图：右栏详情独立滚动（9/17 验收反馈）', () => {
  afterEach(() => {
    unmountAll();
    viewPreference.value = 'projects';
    viewPreference.tasks = [];
    vi.unstubAllGlobals();
  });

  it('详情卡内容包在 overflow-y-auto + max-h 容器内（滚动不带动整页）', async () => {
    renderSection();
    // 右栏详情落地（项目名多处出现：左栏看板卡 + 右栏详情 h3——取 h3）
    const all = await vi.waitFor(() => {
      const found = byText('测试项目');
      expect(found.length).toBeGreaterThan(0);
      return found;
    });
    const h3 = all.find((el) => el.tagName === 'H3');
    expect(h3).toBeDefined();
    const card = (h3 as Element).closest(
      '[class*="glass-card"]',
    ) as HTMLElement | null;
    expect(card).not.toBeNull();
    // 卡片内层滚动容器：overflow-y-auto 且 max-h 封顶（100vh-260px）
    const scroller = card?.querySelector(
      '[class*="overflow-y-auto"][class*="max-h-[calc(100vh-260px)]"]',
    );
    expect(scroller).not.toBeNull();
    expect(scroller).not.toBeUndefined();
    // 详情内容在滚动容器内部
    expect(scroller?.contains(h3 as Element)).toBe(true);
  });

  it('项目视图 grid 有显式行轨道 minmax(0,1fr)：h-full 子元素才解析为定高、右栏可滚动（验收第六轮「右边无法滚动」根因回归）', async () => {
    renderSection();
    await vi.waitFor(() => {
      expect(byText('测试项目').length).toBeGreaterThan(0);
    });
    // 外层 grid 容器：固定剩余屏高
    const grid = query('[class*="lg:h-[calc(100vh-220px)]"]');
    expect(grid).not.toBeNull();
    // 显式单行轨道（缺了它，隐式 auto 轨道让 h-full 百分比解析失败）
    expect(grid?.className).toContain('lg:grid-rows-[minmax(0,1fr)]');
    // 右栏 scroller：lg 下定高滚动（h-full + max-h-none），非 max-h 封顶
    const scroller = grid?.querySelector(
      '[class*="lg:max-h-none"][class*="lg:h-full"][class*="overflow-y-auto"]',
    );
    expect(scroller).not.toBeNull();
    expect(scroller).not.toBeUndefined();
  });
});

describe('任务看板看板视图', () => {
  afterEach(() => {
    unmountAll();
    vi.unstubAllGlobals();
    viewPreference.value = 'projects';
    viewPreference.tasks = [];
  });

  it('shows one restrained empty board instead of eight colored empty columns', () => {
    viewPreference.value = 'kanban';
    renderSection();
    expect(getByText('暂无任务').isConnected).toBe(true);
    expect(byText('待办')).toHaveLength(0);
    expect(getByLabel('任务状态汇总').isConnected).toBe(true);
  });

  it('opens the selected task detail and keeps populated groups at a fixed height', async () => {
    viewPreference.value = 'kanban';
    viewPreference.tasks = [
      {
        runId: 'task-demo',
        title: '检查交付文件',
        status: 'in_progress',
        assignedTo: '分析助手',
        projectId: 'proj-1',
        roomId: '',
        dependsOn: [],
        createdAt: 0,
        outcome: null,
        source: 'api',
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            summary: '核对分析结论和原始文件',
            status: 'submitted',
            deliverables: ['报告.md'],
          },
          { status: 200 },
        ),
      ),
    );
    renderSection();
    const card = getButton(/检查交付文件/);
    expect(card.closest('[class*="h-[360px]"]')).not.toBeNull();
    expect(byText('进行中', card)).toHaveLength(0);
    expect(
      getByLabel('任务正在执行', card).classList.contains(
        'motion-safe:animate-spin',
      ),
    ).toBe(true);
    expect(
      card
        .closest('[class*="h-[360px]"]')
        ?.querySelector('[aria-hidden="true"]')
        ?.classList.contains('motion-safe:animate-pulse'),
    ).toBe(true);
    await click(card);
    const dialog = await vi.waitFor(() => {
      const found = queryAll('[role="dialog"]');
      expect(found).toHaveLength(1);
      return found[0] as HTMLElement;
    });
    expect(dialog.isConnected).toBe(true);
    await vi.waitFor(() => {
      expect(getByText('核对分析结论和原始文件').isConnected).toBe(true);
    });
    expect(getByText('报告.md').isConnected).toBe(true);
    expect(getByText('待验收', dialog).isConnected).toBe(true);
  });

  it('separates lifecycle columns from attention states and places submitted tasks in review', () => {
    viewPreference.value = 'kanban';
    viewPreference.tasks = [
      {
        runId: 'review-task',
        title: '待确认的报告',
        status: 'submitted',
        assignedTo: '审核',
        projectId: 'proj-1',
        roomId: '',
        dependsOn: [],
        createdAt: 0,
        outcome: null,
        source: 'api',
      },
    ];
    renderSection();
    const flow = getRegion('任务流程');
    const attention = getRegion('需要关注');
    expect(
      byText(/^(待办|已派发|进行中|待验收|已完成)$/, flow).map((el) =>
        (el.textContent ?? '').trim(),
      ),
    ).toEqual(['待办', '已派发', '进行中', '待验收', '已完成']);
    expect(
      byText(/^(阻塞|需修订|失败)$/, attention).map((el) =>
        (el.textContent ?? '').trim(),
      ),
    ).toEqual(['阻塞', '需修订', '失败']);
    const card = getButton(/待确认的报告/, flow);
    expect(card.closest('[class*="h-[360px]"]')?.textContent).toContain(
      '待验收',
    );
    expect(byLabel('任务正在执行', card)).toHaveLength(0);
  });
});
