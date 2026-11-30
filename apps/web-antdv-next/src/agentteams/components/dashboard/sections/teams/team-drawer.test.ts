import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import type { VueWrapper } from '@vue/test-utils';
import type { Component } from 'vue';

import { mount } from '@vue/test-utils';
import { defineComponent, ref } from 'vue';

import {
  cleanup,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import TeamsSection from '../teams-section.vue';
import TeamDrawer from './team-drawer.vue';
import TeamTable from './team-table.vue';

const mocks = vi.hoisted(() => ({
  updateTeamAsync: vi.fn(),
  updateTeamMutate: vi.fn(),
  updateWorkerAsync: vi.fn(),
  updateWorkerMutate: vi.fn(),
  deleteTeamAsync: vi.fn(),
  deleteTeamMutate: vi.fn(),
  createTeamMutate: vi.fn(),
  refetch: vi.fn(),
}));

vi.mock('@/hooks/use-agentteams-mutations', async () => {
  const { ref: vueRef } = await import('vue');
  return {
    useCreateTeam: () => ({
      mutate: mocks.createTeamMutate,
      mutateAsync: vi.fn(),
      isPending: vueRef(false),
    }),
    useUpdateTeam: () => ({
      mutate: mocks.updateTeamMutate,
      mutateAsync: mocks.updateTeamAsync,
      isPending: vueRef(false),
    }),
    useUpdateWorker: () => ({
      mutate: mocks.updateWorkerMutate,
      mutateAsync: mocks.updateWorkerAsync,
      isPending: vueRef(false),
    }),
    useDeleteTeam: () => ({
      mutate: mocks.deleteTeamMutate,
      mutateAsync: mocks.deleteTeamAsync,
      isPending: vueRef(false),
    }),
  };
});

vi.mock('@/hooks/use-skill-center', async () => {
  const { ref: vueRef } = await import('vue');
  return {
    useSkills: () => ({
      data: vueRef({
        skills: [
          {
            name: 's1',
            description: '一',
            source: 'custom',
            version: '1',
            fileCount: 1,
            createdAt: '',
          },
          {
            name: 's2',
            description: '二',
            source: 'builtin',
            version: '1',
            fileCount: 1,
            createdAt: '',
          },
        ],
        total: 2,
      }),
      isFetching: vueRef(false),
      refetch: mocks.refetch,
    }),
  };
});

// 原版还 mock 了 shared/model-selector（原生 input）——批量画笔早已改走统一的
// WorkerModelDialog，团队这棵子树两版都不再引用它，Vue 版不需要这条 mock。
// 行内 / 批量模型弹窗走真实组件（PUT 由 useUpdateWorker 下发，见下方断言）。

interface McpServer {
  name: string;
  transport: string;
  url: string;
}

vi.mock('@/components/dashboard/sections/mcps/mcp-selector.vue', async () => {
  const { defineComponent: define, h } = await import('vue');
  return {
    default: define({
      props: { value: { type: Array, default: () => [] } },
      emits: ['update:value'],
      setup(props, { emit }) {
        return () => {
          const value = props.value as McpServer[];
          return h('div', [
            h('span', `mcp:${value.map((item) => item.name).join(',') || '-'}`),
            h(
              'button',
              {
                type: 'button',
                onClick: () =>
                  emit('update:value', [
                    ...value,
                    { name: 'new-mcp', url: 'http://mcp', transport: 'http' },
                  ]),
              },
              '选择 MCP',
            ),
          ]);
        };
      },
    }),
  };
});

vi.mock(
  '@/components/dashboard/sections/skills/skill-upload-dialog.vue',
  async () => {
    const { defineComponent: define, h } = await import('vue');
    return { default: define(() => () => h('div', 'upload-dialog')) };
  },
);
vi.mock(
  '@/components/dashboard/sections/skills/skill-edit-dialog.vue',
  async () => {
    const { defineComponent: define, h } = await import('vue');
    return { default: define(() => () => h('div', 'edit-dialog')) };
  },
);
vi.mock(
  '@/components/dashboard/sections/skills/skill-detail-dialog.vue',
  async () => {
    const { defineComponent: define, h } = await import('vue');
    return { default: define(() => () => h('div', 'detail-dialog')) };
  },
);

vi.mock('@/core/toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

// ---- TeamsSection 入口测试所需的列表 hooks ----
vi.mock('@/hooks/use-agentteams-teams', async () => {
  const { ref: vueRef } = await import('vue');
  return {
    useTeams: () => ({
      data: vueRef([teamFixture]),
      isLoading: vueRef(false),
      isError: vueRef(false),
      refetch: mocks.refetch,
      isRefetching: vueRef(false),
    }),
  };
});
vi.mock('@/hooks/use-agentteams-workers', async () => {
  const { ref: vueRef } = await import('vue');
  return { useWorkers: () => ({ data: vueRef(workersFixture) }) };
});
vi.mock('@/hooks/use-agentteams-managers', async () => {
  const { ref: vueRef } = await import('vue');
  return { useManagers: () => ({ data: vueRef([]) }) };
});
vi.mock('@/hooks/use-model-selection', async () => {
  const { ref: vueRef } = await import('vue');
  return {
    useModelSelection: () => ({
      options: vueRef([]),
      providers: vueRef([]),
      aiRoutes: vueRef([]),
      isLoading: vueRef(false),
      sessionIssue: vueRef(null),
    }),
  };
});
// 原版 mock 了 search-context（空搜索词）与 agentteams-store（已连接 / level 3）。
// 这里用真实实现：useSearch 没有 provider 时本来就是空搜索词；store 在
// beforeEach 里 setState 成同样的值。
// 原版把 Select 换成原生 select；这里用真实的 ui Select：候选 = 点开触发器
// 后的 [role="option"]，选择 = 点候选项。

// 旧详情弹窗：若仍被渲染则出现该标记（回归守卫）。
vi.mock('./team-detail-dialog.vue', async () => {
  const { defineComponent: define, h } = await import('vue');
  return { default: define(() => () => h('div', 'legacy-team-detail')) };
});

function worker(
  name: string,
  patch: Partial<WorkerResponse> = {},
): WorkerResponse {
  return {
    name,
    phase: 'Running',
    state: 'Running',
    containerManaged: true,
    model: `${name}-model`,
    runtime: 'qwenpaw',
    image: 'img:latest',
    containerState: 'running',
    matrixUserID: `@${name}:server`,
    roomID: `!${name}:server`,
    message: '',
    team: 'alpha',
    role: 'worker',
    skills: [],
    mcpServers: [],
    ...patch,
  } as unknown as WorkerResponse;
}

const teamFixture = {
  name: 'alpha',
  teamName: 'Alpha',
  phase: 'Active',
  description: '原描述',
  admin: null,
  humanMembers: [],
  leaderName: 'lead',
  leaderHeartbeat: null,
  workerIdleTimeout: '720m',
  teamRoomID: '!team:server',
  leaderDMRoomID: '!dm:server',
  leaderReady: true,
  readyWorkers: 3,
  totalWorkers: 3,
  message: '',
  peerMentions: true,
  workerNames: ['w1', 'w2'],
  workerExposedPorts: {},
} as unknown as TeamResponse;

const workersFixture = [worker('lead'), worker('w1'), worker('w2')];

const wrappers: VueWrapper[] = [];

interface HostOptions {
  components: Record<string, Component>;
  setup?: () => Record<string, unknown>;
  template: string;
}

async function renderWithClient(options: HostOptions): Promise<VueWrapper> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = mount(defineComponent(options), {
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  await settle();
  return wrapper;
}

function unmountAll() {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
}

interface DrawerOptions {
  team?: TeamResponse;
  userLevel?: number;
  workers?: WorkerResponse[];
}

function renderDrawerWith(options: DrawerOptions = {}) {
  const team = options.team ?? teamFixture;
  return renderWithClient({
    components: { TeamDrawer },
    setup: () => ({
      allTeams: [team],
      team,
      userLevel: options.userLevel ?? 3,
      workers: options.workers ?? workersFixture,
    }),
    template: `
      <TeamDrawer
        :team="team"
        :all-teams="allTeams"
        :workers="workers"
        :model-options="[]"
        :user-level="userLevel"
        @update:open="() => {}"
        @changed="() => {}"
        @deleted="() => {}"
      />
    `,
  });
}

function renderDrawer(userLevel = 3) {
  return renderDrawerWith({ userLevel });
}

function normalize(text: null | string | undefined): string {
  return (text ?? '').replaceAll(/\s+/g, ' ').trim();
}

function accName(el: Element): string {
  return el.getAttribute('aria-label') ?? normalize(el.textContent);
}

function ownText(el: Element): string {
  return normalize(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(''),
  );
}

function matches(value: string, matcher: RegExp | string): boolean {
  return typeof matcher === 'string' ? value === matcher : matcher.test(value);
}

/** testing-library `within(root)` 的最小等价物（按可访问名 / 元素自身文本匹配）。 */
function within(root: ParentNode) {
  const all = <T extends HTMLElement = HTMLElement>(selector: string) => [
    ...root.querySelectorAll<T>(selector),
  ];
  const one = <T>(found: T[], what: string): T => {
    if (found.length !== 1) {
      throw new Error(`${what} 期望 1 个，实际 ${found.length} 个`);
    }
    return found[0] as T;
  };
  return {
    buttons: (name: RegExp | string) =>
      all<HTMLButtonElement>('button').filter((el) =>
        matches(accName(el), name),
      ),
    byText: (matcher: RegExp | string) =>
      all('*').filter((el) => {
        const own = ownText(el);
        return own !== '' && matches(own, matcher);
      }),
    getButton(name: RegExp | string) {
      return one(this.buttons(name), `按钮 ${String(name)}`);
    },
    /** `getByLabelText`：aria-label，或 <label>（for / 包裹）对应的控件。 */
    getByLabel(text: string) {
      const found = new Set<HTMLElement>();
      for (const el of all('input, textarea, select, button')) {
        if (el.getAttribute('aria-label') === text) found.add(el);
      }
      for (const label of all<HTMLLabelElement>('label')) {
        if (normalize(label.textContent) !== text) continue;
        // jsdom 没有 CSS.escape；本文件里的 id 都是字母 / 数字 / 连字符，
        // 用属性选择器按 id 取即可。
        const control = label.htmlFor
          ? document.querySelector<HTMLElement>(`[id="${label.htmlFor}"]`)
          : label.querySelector<HTMLElement>('input, textarea, select');
        if (control) found.add(control);
      }
      return one([...found], `标签 ${text}`) as HTMLInputElement;
    },
    getByText(matcher: RegExp | string) {
      return one(this.byText(matcher), `文本 ${String(matcher)}`);
    },
  };
}

const page = () => within(document.body);
const byTestId = (id: string) => must(`[data-testid="${id}"]`);
const queryTestId = (id: string) => query(`[data-testid="${id}"]`);

/** `getAllByRole('dialog', { name })`：按 aria-labelledby 指向的标题取名。 */
function dialogsNamed(title: string): HTMLElement[] {
  return queryAll('[role="dialog"]').filter((dialog) => {
    const labelledBy = dialog.getAttribute('aria-labelledby');
    if (!labelledBy) return false;
    const heading = document.querySelector(`#${labelledBy}`);
    return normalize(heading?.textContent) === title;
  });
}

/** 批量画笔：从角色列打开统一模型弹窗，选模型并保存（只刷本地草稿）。 */
async function paintBatch(
  testId: 'batch-leader' | 'batch-workers',
  dialogTitle: string,
  model: string,
) {
  userClick(within(byTestId(testId)).getButton('设置模型'));
  await settle();
  // 抽屉自身也是 role=dialog，按标题锁定嵌套的模型弹窗。
  const found = dialogsNamed(dialogTitle);
  expect(found).toHaveLength(1);
  const dialog = found[0] as HTMLElement;
  typeInto(within(dialog).getByLabel('请求模型别名'), model);
  await settle();
  userClick(within(dialog).getButton('保存'));
  await vi.waitFor(() => expect(dialogsNamed(dialogTitle)).toHaveLength(0));
}

async function clickAndSettle(el: Element) {
  userClick(el);
  await settle();
}

beforeEach(() => {
  // jsdom 无 ResizeObserver；弹层的尺寸钩子在布局阶段会用到。
  vi.stubGlobal(
    'ResizeObserver',
    class {
      disconnect() {}
      observe() {}
      unobserve() {}
    },
  );
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.updateTeamAsync.mockResolvedValue(teamFixture);
  mocks.updateWorkerAsync.mockResolvedValue({});
  mocks.deleteTeamAsync.mockResolvedValue(undefined);
  mocks.refetch.mockResolvedValue({ data: [teamFixture] });
  useAgentTeamsStore.setState({ isConnected: true, userLevel: 3 });
});

afterEach(() => {
  unmountAll();
  cleanup();
  vi.unstubAllGlobals();
});

describe('teamDrawer · 分区与骨架', () => {
  it('渲染四分区（+未归属/危险区），团队技能默认收起', async () => {
    await renderDrawer();
    for (const title of [
      '基本信息',
      'LLM 调优',
      '团队成员',
      '团队技能',
      '加入未归属 Worker',
      '危险区',
    ]) {
      expect(page().getButton(title)).toBeTruthy();
    }
    expect(page().getButton('LLM 调优').getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(page().getButton('危险区').getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(queryAll('[placeholder="搜索技能…"]')).toHaveLength(0);
    await clickAndSettle(page().getButton('团队技能'));
    expect(queryAll('[placeholder="搜索技能…"]')).toHaveLength(1);
  });

  it('sheet 宽 560 / 窄屏全宽且不产生横向滚动', async () => {
    await renderDrawer();
    const sheet = byTestId('team-drawer');
    expect(sheet.className).toContain('w-full');
    expect(sheet.className).toContain('sm:w-[560px]');
    expect(sheet.className).toContain('sm:max-w-[560px]');
    expect(sheet.className).toContain('overflow-x-hidden');
    const body = document.querySelector('[data-slot="team-drawer-body"]');
    expect(body?.className).toContain('overflow-x-hidden');
    expect(body?.className).toContain('min-w-0');
  });

  it('危险区删除按钮仅 L1（dashboard level 3）可见', async () => {
    await renderDrawer(2);
    await clickAndSettle(page().getButton('危险区'));
    expect(queryTestId('danger-delete')).toBeNull();
    expect(page().getByText('删除团队需要管理员（L1）权限。')).toBeTruthy();
    unmountAll();
    cleanup();
    await renderDrawer(3);
    await clickAndSettle(page().getButton('危险区'));
    expect(queryTestId('danger-delete')).not.toBeNull();
  });

  it('千锻入口不在团队设置抽屉（只在「团队与Agent」拓扑头部，对齐插件）', async () => {
    await renderDrawer();
    // 守卫本身要成立：抽屉确实渲染出来了。
    expect(queryTestId('team-drawer')).not.toBeNull();
    expect(queryTestId('millforge-card')).toBeNull();
    expect(queryTestId('millforge-logo')).toBeNull();
  });
});

describe('teamDrawer · 基本信息 / LLM 调优', () => {
  it('保存基本信息调用 updateTeam（只发改动字段）', async () => {
    await renderDrawer();
    typeInto(page().getByLabel('描述'), '新描述');
    await settle();
    userClick(byTestId('basic-save'));
    await vi.waitFor(() =>
      expect(mocks.updateTeamAsync).toHaveBeenCalledWith({
        name: 'alpha',
        data: { description: '新描述' },
      }),
    );
  });

  it('团队 LLM 调优随同一次团队 PUT 提交', async () => {
    await renderDrawer();
    await clickAndSettle(page().getButton('LLM 调优'));
    typeInto(page().getByLabel('最大重试次数'), '5');
    await settle();
    userClick(byTestId('basic-save'));
    await vi.waitFor(() =>
      expect(mocks.updateTeamAsync).toHaveBeenCalledWith({
        name: 'alpha',
        data: { llmMaxRetries: '5' },
      }),
    );
  });

  it('无改动时不发 PUT', async () => {
    await renderDrawer();
    userClick(byTestId('basic-save'));
    await settle();
    expect(mocks.updateTeamAsync).not.toHaveBeenCalled();
  });
});

describe('teamDrawer · 团队成员', () => {
  it('批量 Leader 模型只刷 Leader 行，保存只写该行 updateWorker', async () => {
    await renderDrawer();
    await paintBatch(
      'batch-leader',
      '批量设置模型 - Leader 批',
      'leader-batch',
    );
    expect(
      within(byTestId('batch-leader')).getByText('leader-batch'),
    ).toBeTruthy();
    expect(byTestId('member-lead').textContent).toContain('leader-batch');
    expect(byTestId('member-w1').textContent).toContain('w1-model');

    userClick(byTestId('members-save'));
    await vi.waitFor(() =>
      expect(mocks.updateWorkerAsync).toHaveBeenCalledWith({
        name: 'lead',
        data: { model: 'leader-batch' },
      }),
    );
    expect(mocks.updateWorkerAsync).toHaveBeenCalledTimes(1);
  });

  it('workers 批量只刷 worker 行', async () => {
    await renderDrawer();
    await paintBatch(
      'batch-workers',
      '批量设置模型 - Workers 批',
      'worker-batch',
    );
    userClick(byTestId('members-save'));
    await vi.waitFor(() =>
      expect(mocks.updateWorkerAsync).toHaveBeenCalledTimes(2),
    );
    expect(
      mocks.updateWorkerAsync.mock.calls.map((call) => call[0].name),
    ).toEqual(['w1', 'w2']);
    expect(
      mocks.updateWorkerAsync.mock.calls.map((call) => call[0].data.model),
    ).toEqual(['worker-batch', 'worker-batch']);
  });

  it('行内「改模型」打开统一模型弹窗，保存走 updateWorker', async () => {
    await renderDrawer();
    const rows = page().buttons('改模型');
    await clickAndSettle(rows[1] as HTMLElement);
    const input = await vi.waitFor(() =>
      must<HTMLInputElement>('[placeholder="例如 team-chat"]'),
    );
    typeInto(input, 'm1-new');
    await settle();
    // 抽屉自身也是 role=dialog：取输入框所在的那一个（模型弹窗）。
    const dialog = input.closest<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.dataset.testid).not.toBe('team-drawer');
    userClick(within(dialog as HTMLElement).getButton('保存'));
    await vi.waitFor(() =>
      expect(mocks.updateWorkerMutate).toHaveBeenCalledWith(
        { name: 'w1', data: { model: 'm1-new' } },
        expect.anything(),
      ),
    );
  });

  it('缺失 Worker 红标并禁止提交，移除后恢复', async () => {
    const ghostTeam = {
      ...teamFixture,
      workerNames: ['w1', 'ghost'],
    } as TeamResponse;
    await renderDrawerWith({ team: ghostTeam });
    expect(page().getByText(/以下 Worker 不存在/).textContent).toContain(
      'ghost',
    );
    expect(byTestId<HTMLButtonElement>('members-save').disabled).toBe(true);

    await clickAndSettle(page().getButton('移除 ghost'));
    expect(page().byText(/以下 Worker 不存在/)).toHaveLength(0);
    expect(byTestId<HTMLButtonElement>('members-save').disabled).toBe(false);
  });

  it('添加成员只列已有 Worker，保存提交合并后的 workerNames', async () => {
    const loose = worker('w9', { team: '' });
    await renderDrawerWith({ workers: [...workersFixture, loose] });
    // 原版在所有原生 select 里找「含 w9 选项」的那个；这里逐个点开真实
    // Select 的触发器找同一个东西。
    let w9Option: HTMLElement | undefined;
    for (const trigger of queryAll('button[role="combobox"]')) {
      await clickAndSettle(trigger);
      w9Option = queryAll('[role="option"]').find(
        (option) => option.dataset.value === 'w9',
      );
      if (w9Option) break;
    }
    expect(w9Option).toBeTruthy();
    await clickAndSettle(w9Option as HTMLElement);
    await vi.waitFor(() => expect(queryTestId('member-w9')).not.toBeNull());

    userClick(byTestId('members-save'));
    await vi.waitFor(() =>
      expect(mocks.updateTeamAsync).toHaveBeenCalledWith({
        name: 'alpha',
        data: { workerNames: ['w1', 'w2', 'w9'], leader: { name: 'lead' } },
      }),
    );
  });

  it('只改模型时不再重复 PUT 团队成员', async () => {
    await renderDrawer();
    await paintBatch(
      'batch-leader',
      '批量设置模型 - Leader 批',
      'leader-batch',
    );
    userClick(byTestId('members-save'));
    await vi.waitFor(() => expect(mocks.updateWorkerAsync).toHaveBeenCalled());
    expect(mocks.updateTeamAsync).not.toHaveBeenCalled();
  });
});

describe('teamDrawer · 团队技能（独立保存）', () => {
  it('分配矩阵保存走 updateWorker{skills}，不触发团队 PUT', async () => {
    await renderDrawer();
    await clickAndSettle(page().getButton('团队技能'));
    page().getByLabel('w1 s1').click();
    await settle();
    userClick(byTestId('skills-save'));
    await vi.waitFor(() =>
      expect(mocks.updateWorkerAsync).toHaveBeenCalledWith({
        name: 'w1',
        data: { skills: ['s1'] },
      }),
    );
    expect(mocks.updateTeamAsync).not.toHaveBeenCalled();
  });

  it('mCP 卡保存写 updateWorker{mcpServers}，独立于团队保存', async () => {
    await renderDrawer();
    await clickAndSettle(page().getButton('团队技能'));
    await clickAndSettle(page().getButton('编辑 w1 MCP'));
    await clickAndSettle(page().getButton('选择 MCP'));
    await vi.waitFor(() =>
      expect(page().getByText('mcp:new-mcp')).toBeTruthy(),
    );
    userClick(byTestId('mcp-save'));
    await vi.waitFor(() =>
      expect(mocks.updateWorkerAsync).toHaveBeenCalledWith({
        name: 'w1',
        data: {
          mcpServers: [
            { name: 'new-mcp', url: 'http://mcp', transport: 'http' },
          ],
        },
      }),
    );
    expect(mocks.updateTeamAsync).not.toHaveBeenCalled();
  });
});

describe('teamDrawer · 危险区', () => {
  it('删除需要输入团队名完全一致', async () => {
    await renderDrawer();
    await clickAndSettle(page().getButton('危险区'));
    await clickAndSettle(byTestId('danger-delete'));
    const confirm = await vi.waitFor(() =>
      byTestId<HTMLButtonElement>('danger-delete-confirm'),
    );
    expect(confirm.disabled).toBe(true);

    typeInto(page().getByLabel('输入团队名以确认'), 'alph');
    await settle();
    expect(confirm.disabled).toBe(true);

    typeInto(page().getByLabel('输入团队名以确认'), 'alpha');
    await settle();
    expect(confirm.disabled).toBe(false);
    userClick(confirm);
    await vi.waitFor(() =>
      expect(mocks.deleteTeamAsync).toHaveBeenCalledWith('alpha'),
    );
  });
});

describe('团队详情入口（表格行 / 卡片详情）', () => {
  function renderTableHarness() {
    return renderWithClient({
      components: { TeamDrawer, TeamTable },
      setup: () => {
        const selected = ref<null | TeamResponse>(null);
        return {
          deleting: new Set<string>(),
          getAvailableFor: () => [],
          isAddWorkerOpen: () => false,
          selected,
          setSelected: (team: null | TeamResponse) => {
            selected.value = team;
          },
          teams: [teamFixture],
          workers: workersFixture,
        };
      },
      template: `
        <TeamTable
          :teams="teams"
          :get-available-for="getAvailableFor"
          :is-add-worker-open="isAddWorkerOpen"
          :deleting-team-names="deleting"
          @add-worker-popover-change="() => {}"
          @view="setSelected"
          @edit="() => {}"
          @delete="() => {}"
          @add-worker="() => {}"
          @show-topology="() => {}"
        />
        <TeamDrawer
          :team="selected"
          :all-teams="teams"
          :workers="workers"
          :model-options="[]"
          :user-level="3"
          @update:open="(open) => !open && setSelected(null)"
        />
      `,
    });
  }

  it('表格行点击打开右侧 Sheet，旧详情弹窗不再出现', async () => {
    await renderTableHarness();
    userClick(byTestId('team-row-alpha'));
    await vi.waitFor(() => expect(queryTestId('team-drawer')).not.toBeNull());
    expect(page().byText('团队详情 - alpha')).toHaveLength(0);
    expect(page().byText('legacy-team-detail')).toHaveLength(0);
  });

  it('卡片「详情」打开 Sheet（不再用 TeamDetailDialog）', async () => {
    await renderWithClient({
      components: { TeamsSection },
      template: '<TeamsSection />',
    });
    const detailButtons = await vi.waitFor(() => {
      const found = page().buttons(/详情/);
      expect(found.length).toBeGreaterThan(0);
      return found;
    });
    userClick(detailButtons[0] as HTMLElement);
    await vi.waitFor(() => expect(queryTestId('team-drawer')).not.toBeNull());
    expect(page().byText('团队详情 - alpha')).toHaveLength(0);
    expect(page().byText('legacy-team-detail')).toHaveLength(0);
  });

  it('表格操作列按钮不会误触整行（点击编辑不打开抽屉）', async () => {
    const onView = vi.fn();
    const onEdit = vi.fn();
    await renderWithClient({
      components: { TeamTable },
      setup: () => ({
        deleting: new Set<string>(),
        getAvailableFor: () => [],
        isAddWorkerOpen: () => false,
        onEdit,
        onView,
        teams: [teamFixture],
      }),
      template: `
        <TeamTable
          :teams="teams"
          :get-available-for="getAvailableFor"
          :is-add-worker-open="isAddWorkerOpen"
          :deleting-team-names="deleting"
          @add-worker-popover-change="() => {}"
          @view="onView"
          @edit="onEdit"
          @delete="() => {}"
          @add-worker="() => {}"
          @show-topology="() => {}"
        />
      `,
    });
    // 原版用 pointerDown 打开 Radix 菜单；这里的菜单在 click 时打开。
    await clickAndSettle(page().getButton('alpha 更多操作'));
    const item = queryAll('[role="menuitem"]').find(
      (el) => normalize(el.textContent) === '编辑',
    );
    expect(item).toBeTruthy();
    await clickAndSettle(item as HTMLElement);
    // 守卫本身要成立：菜单项确实被点中了。
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onView).not.toHaveBeenCalled();
  });
});
