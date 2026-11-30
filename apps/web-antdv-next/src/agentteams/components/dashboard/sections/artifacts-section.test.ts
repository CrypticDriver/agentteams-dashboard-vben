import type {
  ProjectSummary,
  WorkflowResponse,
} from '@/lib/agentteams-projects-api';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { cleanup, settle } from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ArtifactsSection from './artifacts-section.vue';

const mocks = vi.hoisted(() => ({
  listProjects: vi.fn(),
  getProjectWorkflow: vi.fn(),
  getTaskArtifactUrl: vi.fn(),
  listTeams: vi.fn(),
  fetch: vi.fn(),
}));

const PROJECTS: ProjectSummary[] = [
  {
    project_id: 'proj-20260901-aaa',
    title: 'A 项目',
    status: 'active',
    team_id: 'sysdev',
  },
  {
    project_id: 'proj-20260914-bbb',
    title: 'B 项目',
    status: 'active',
    team_id: 'sysdev',
  },
];

function workflowFixture(): WorkflowResponse {
  return {
    project_id: 'proj-20260914-bbb',
    title: 'B 项目',
    status: 'active',
    nodes: [],
    edges: [],
    next: [],
    interrupts: [],
    tasks_detail: [
      {
        task_id: 't1',
        assigned_to: 'w1',
        deliverables: ['docs/report.md', 'img/pic.png', 'data.json'],
        result_path: 'result.md',
      },
    ],
  };
}

vi.mock('@/lib/agentteams-projects-api', () => ({
  listProjects: (...a: unknown[]) => mocks.listProjects(...a),
  getProjectWorkflow: (...a: unknown[]) => mocks.getProjectWorkflow(...a),
  getTaskArtifactUrl: (...a: unknown[]) => mocks.getTaskArtifactUrl(...a),
}));

vi.mock('@/lib/agentteams-api', () => ({
  agentteamsApi: {
    listTeams: (...a: unknown[]) => mocks.listTeams(...a),
  },
}));

vi.mock(
  '@/components/dashboard/sections/chat/markdown-message.vue',
  async () => {
    const { defineComponent, h } = await import('vue');
    return {
      default: defineComponent({
        props: { content: { type: String, default: '' } },
        setup(props) {
          return () => h('div', { 'data-testid': 'md' }, props.content);
        },
      }),
    };
  },
);

const wrappers: Array<{ unmount: () => void }> = [];

function renderSection() {
  const wrapper = mount(ArtifactsSection, { attachTo: document.body });
  wrappers.push(wrapper);
  return wrapper;
}

// —— testing-library 等价查询 ——

/** 元素自身文本节点拼接（testing-library getByText 的默认匹配口径）。 */
function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function queryAllByText(text: string): HTMLElement[] {
  return [...document.body.querySelectorAll<HTMLElement>('*')].filter(
    (el) => ownText(el) === text,
  );
}

function getAllByText(text: string): HTMLElement[] {
  const all = queryAllByText(text);
  if (all.length === 0) throw new Error(`找不到文本：${text}`);
  return all;
}

function queryByText(text: string): HTMLElement | null {
  return queryAllByText(text)[0] ?? null;
}

function getByText(text: string): HTMLElement {
  return getAllByText(text)[0] as HTMLElement;
}

function getByTitle(title: string): HTMLElement {
  const el = [...document.body.querySelectorAll<HTMLElement>('[title]')].find(
    (node) => node.getAttribute('title') === title,
  );
  if (!el) throw new Error(`找不到 title：${title}`);
  return el;
}

function getAllByLabelText(label: string): HTMLElement[] {
  const all = [
    ...document.body.querySelectorAll<HTMLElement>('[aria-label]'),
  ].filter((node) => node.getAttribute('aria-label') === label);
  if (all.length === 0) throw new Error(`找不到 aria-label：${label}`);
  return all;
}

/** `getAllByRole('button', { name })` 的等价：按钮的可访问名精确等于 name。 */
function queryAllButtonsByName(name: string): HTMLButtonElement[] {
  return [
    ...document.body.querySelectorAll<HTMLButtonElement>('button'),
  ].filter(
    (b) =>
      (b.getAttribute('aria-label') ?? b.textContent ?? '')
        .replaceAll(/\s+/g, ' ')
        .trim() === name,
  );
}

function getAllButtonsByName(name: string): HTMLButtonElement[] {
  const all = queryAllButtonsByName(name);
  if (all.length === 0) throw new Error(`找不到按钮：${name}`);
  return all;
}

/**
 * `fireEvent.click` 的等价：React 版包在 act() 里，点击后同步刷完渲染；
 * Vue 的 DOM 更新在下一个 tick，这里补一个 nextTick 保持"点完即是新界面"。
 */
async function click(el: Element): Promise<void> {
  (el as HTMLElement).click();
  await nextTick();
}

async function waitFor<T>(fn: () => T, timeout = 2000): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      return fn();
    } catch (error) {
      if (Date.now() - start > timeout) throw error;
    }
    await settle(10);
  }
}

function findByText(text: string): Promise<HTMLElement> {
  return waitFor(() => getByText(text));
}

function findAllByText(text: string): Promise<HTMLElement[]> {
  return waitFor(() => getAllByText(text));
}

function findByTitle(title: string): Promise<HTMLElement> {
  return waitFor(() => getByTitle(title));
}

function findBySelector(selector: string): Promise<HTMLElement> {
  return waitFor(() => {
    const el = document.body.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`找不到元素：${selector}`);
    return el;
  });
}

describe('ArtifactsSection（9/14 UX 对齐插件）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listProjects.mockResolvedValue({
      projects: PROJECTS,
      total: PROJECTS.length,
    });
    mocks.getProjectWorkflow.mockResolvedValue(workflowFixture());
    mocks.getTaskArtifactUrl.mockImplementation(
      (pid: string, tid: string, path?: string) =>
        `/api/agentteams/projects/${encodeURIComponent(pid)}/tasks/${encodeURIComponent(tid)}/artifact${path ? `?path=${encodeURIComponent(path)}` : ''}`,
    );
    mocks.listTeams.mockResolvedValue([]);
    mocks.fetch.mockImplementation(
      (_url: string) =>
        Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => 'text/markdown' },
          blob: async () => ({
            size: 10,
            text: async () => '# hello md',
          }),
        }) as unknown as Promise<Response>,
    );
    vi.stubGlobal('fetch', mocks.fetch);
  });

  afterEach(() => {
    while (wrappers.length > 0) wrappers.pop()?.unmount();
    cleanup();
    vi.unstubAllGlobals();
  });

  it('① 时间排序：无时间戳项目按 project_id 内嵌日期兜底（0914 在 0901 前）', async () => {
    renderSection();
    const b = await findByTitle('B 项目');
    expect(getByTitle('A 项目')).toBeTruthy();
    // 默认 时间 新→旧：0914 的 B 在 0901 的 A 之前
    expect(
      b.compareDocumentPosition(getByTitle('A 项目')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('⑤ 类型分类节点带计数，点击按 kind 过滤（自动预取后计数 = 全部项目）', async () => {
    renderSection();
    // 自动预取：两个项目的产物无需手动展开即已加载
    await waitFor(() => {
      expect(mocks.getProjectWorkflow).toHaveBeenCalledTimes(2);
    });
    // 「图片」现有多处（右栏文件行也有 kind 徽章）——取树分类节点（非 badge）
    const imageNodes = await findAllByText('图片');
    const treeNode = imageNodes.find(
      (el) => el.closest('[data-slot="badge"]') === null,
    ) as HTMLElement;
    await click(treeNode);
    // 两个项目各一个 pic.png → 图片过滤后右栏 2 条
    const pics = await findAllByText('pic.png');
    expect(pics.length).toBe(2);
    await waitFor(() => {
      expect(queryByText('report.md')).toBeNull();
    });
    // 树分类行计数角标（图片/数据 各 2，两项目合计）
    for (const label of ['图片', '数据']) {
      const treeRow = getAllByText(label).find(
        (el) => el.textContent === label,
      );
      expect(treeRow?.closest('div')?.textContent).toContain('2');
    }
  });

  it('⑥ 分类自动加载：项目列表就绪后自动拉全部项目（无需展开），展开不重拉', async () => {
    renderSection();
    await findByText('B 项目');
    await waitFor(() => {
      expect(mocks.getProjectWorkflow).toHaveBeenCalledTimes(2);
    });
    // 分类计数 = 两项目合计（文档 4：report.md×2 + result.md×2）
    const docNodes = await findAllByText('文档');
    const treeRow = docNodes.find((el) => el.textContent === '文档');
    await waitFor(() => {
      expect(treeRow?.closest('div')?.textContent).toContain('4');
    });
    // 展开项目 = 缓存命中，不重复拉取
    await click(getAllByLabelText('展开')[0] as HTMLElement);
    await findByText('t1');
    expect(mocks.getProjectWorkflow).toHaveBeenCalledTimes(2);
  });

  it('② 点文件行直接开预览（不再只选中）', async () => {
    renderSection();
    await click(await findByText('B 项目'));
    await click(await findByText('report.md'));
    await waitFor(() => {
      expect(mocks.fetch).toHaveBeenCalled();
      const url = (mocks.fetch.mock.calls[0] as unknown[])[0] as string;
      expect(url).toBe(
        '/api/agentteams/projects/proj-20260914-bbb/tasks/t1/artifact?path=docs%2Freport.md',
      );
    });
    await findByText('report.md — 预览');
  });

  it('③ 面包屑回上级：任务 → 项目 → 全部产物', async () => {
    renderSection();
    // 等项目列表就绪，再展开 B 项目（chevron，不改选中）→ 任务行出现
    await findByText('B 项目');
    await click(getAllByLabelText('展开')[0] as HTMLElement);
    const taskRow = await findByText('t1');
    await click(taskRow);
    // 任务层：面包屑出现「B 项目」段（可点）与 active「t1」段
    await waitFor(() => {
      expect(getAllButtonsByName('B 项目').length).toBeGreaterThanOrEqual(1);
    });
    // 点面包屑「B 项目」回项目层
    const projBtns = getAllButtonsByName('B 项目');
    const clickable = projBtns.find((b) => !b.hasAttribute('disabled'));
    expect(clickable).toBeTruthy();
    await click(clickable as HTMLButtonElement);
    await waitFor(() => {
      // 任务段消失
      expect(queryAllButtonsByName('t1')).toHaveLength(0);
    });
    // 点面包屑「全部产物」回根
    const rootBtns = getAllButtonsByName('全部产物');
    const rootClickable = rootBtns.find((b) => !b.hasAttribute('disabled'));
    expect(rootClickable).toBeTruthy();
    await click(rootClickable as HTMLButtonElement);
    await waitFor(() => {
      // 回根后面包屑「全部产物」段变 active（disabled）
      const buttons = getAllButtonsByName('全部产物');
      expect(buttons.length).toBeGreaterThanOrEqual(1);
      expect(buttons.some((b) => b.hasAttribute('disabled'))).toBe(true);
    });
  });

  it('④ 预览框加宽：DialogContent 带 sm:max-w-5xl', async () => {
    renderSection();
    await click(await findByText('B 项目'));
    await click(await findByText('report.md'));
    const dialog = await findBySelector('[role="dialog"]');
    expect(dialog.className).toContain('sm:max-w-5xl');
    const md = await findBySelector('[data-testid="md"]');
    expect(md.textContent).toBe('# hello md');
  });
});
