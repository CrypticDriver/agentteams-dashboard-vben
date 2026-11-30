import type {
  ManagerResponse,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

import type { VueWrapper } from '@vue/test-utils';
import type { Ref } from 'vue';

import { mount } from '@vue/test-utils';

import {
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetInitialIntentHandoff } from './team-agents-section';
import TeamAgentsSection from './team-agents-section.vue';

const teamsFixture = [
  {
    name: 'alpha',
    teamName: 'Alpha',
    phase: 'Active',
    description: '',
    admin: { name: 'boss' },
    humanMembers: [],
    leaderName: 'lead',
    leaderHeartbeat: null,
    workerIdleTimeout: '720m',
    teamRoomID: '!team:server',
    leaderDMRoomID: '!dm:server',
    leaderReady: true,
    readyWorkers: 2,
    totalWorkers: 2,
    message: '',
    workerNames: ['lead', 'w1'],
    workerExposedPorts: {},
  },
  {
    name: 'beta',
    teamName: 'Beta',
    phase: 'Active',
    description: '',
    admin: null,
    humanMembers: [],
    leaderName: 'lead2',
    leaderHeartbeat: null,
    workerIdleTimeout: '720m',
    teamRoomID: '!team2:server',
    leaderDMRoomID: '!dm2:server',
    leaderReady: true,
    readyWorkers: 1,
    totalWorkers: 1,
    message: '',
    workerNames: ['lead2'],
    workerExposedPorts: {},
  },
] as unknown as TeamResponse[];

function worker(name: string, team: string): WorkerResponse {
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
    team,
    role: 'worker',
  } as unknown as WorkerResponse;
}

const workersFixture = [
  worker('lead', 'alpha'),
  worker('w1', 'alpha'),
  worker('lead2', 'beta'),
  worker('solo', ''),
];

const managersFixture = [
  {
    name: 'boss',
    phase: 'Active',
    state: 'Running',
    runtime: 'qwenpaw',
    model: 'boss-model',
    image: 'img:latest',
    matrixUserID: '@boss:server',
    roomID: '!boss:server',
    message: '',
  },
] as unknown as ManagerResponse[];

// 可变 mock 状态：权限 / 搜索 / 模型目录场景在同一套件里切换。
// 搜索词与模型目录在 Vue 版是 ref（钩子返回值），由 mock 工厂写回这里。
const mockState = vi.hoisted(() => ({
  hash: '',
  searchQuery: undefined as Ref<string> | undefined,
  modelOptions: undefined as Ref<ModelSelectionOption[]> | undefined,
}));
const refetchTeams = vi.hoisted(() => vi.fn());
const setHashSpy = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/use-agentteams-teams', async () => {
  const { ref } = await import('vue');
  return {
    useTeams: () => ({
      data: ref(teamsFixture),
      isLoading: ref(false),
      isError: ref(false),
      refetch: refetchTeams,
      isRefetching: ref(false),
    }),
  };
});
vi.mock('@/hooks/use-agentteams-workers', async () => {
  const { ref } = await import('vue');
  return { useWorkers: () => ({ data: ref(workersFixture) }) };
});
vi.mock('@/hooks/use-agentteams-managers', async () => {
  const { ref } = await import('vue');
  return { useManagers: () => ({ data: ref(managersFixture) }) };
});
vi.mock('@/hooks/use-model-selection', async () => {
  const { ref } = await import('vue');
  const options = ref<ModelSelectionOption[]>([]);
  mockState.modelOptions = options;
  return {
    useModelSelection: () => ({
      options,
      providers: ref([]),
      aiRoutes: ref([]),
      isLoading: ref(false),
      sessionIssue: ref(null),
    }),
  };
});
vi.mock('@/hooks/use-agentteams-mutations', async () => {
  const { ref } = await import('vue');
  const hook = () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(async () => null),
    isPending: ref(false),
  });
  return {
    useCreateTeam: hook,
    useCreateWorker: hook,
    useUpdateTeam: hook,
    useDeleteTeam: hook,
    useUpdateWorker: hook,
    useDeleteWorker: hook,
    useWakeWorker: hook,
    useSleepWorker: hook,
    useEnsureReadyWorker: hook,
    useUpdateManager: hook,
  };
});
vi.mock('@/lib/search-context', async () => {
  const { ref } = await import('vue');
  const searchQuery = ref('');
  mockState.searchQuery = searchQuery;
  return { useSearch: () => ({ searchQuery, setSearchQuery: vi.fn() }) };
});
// 原版改写 window.location.hash；转写后页面读写的是 router-bridge 的虚拟 hash。
vi.mock('@/core/router-bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/router-bridge')>()),
  getHash: () => mockState.hash,
  setHash: (hash: string) => {
    setHashSpy(hash);
    mockState.hash = `#${hash}`;
  },
}));
vi.mock('../teams/team-create-dialog.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
    default: defineComponent({
      props: { open: { type: Boolean, default: false } },
      setup(props) {
        return () => (props.open ? h('div', 'team-create-dialog') : null);
      },
    }),
  };
});
vi.mock('../workers/worker-create-dialog.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
    default: defineComponent({
      props: { open: { type: Boolean, default: false } },
      setup(props) {
        return () => (props.open ? h('div', 'worker-create-dialog') : null);
      },
    }),
  };
});
vi.mock('../teams/millforge/millforge-dialog.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
    default: defineComponent({
      props: {
        open: { type: Boolean, default: false },
        team: { type: Object, required: true },
        workers: { type: Array, required: true },
      },
      emits: ['update:open', 'injected'],
      setup(props, { emit }) {
        return () =>
          props.open
            ? h('div', [
                h(
                  'div',
                  { 'data-testid': 'mock-millforge-dialog' },
                  `millforge-dialog:${(props.team as { name: string }).name}:workers-${props.workers.length}`,
                ),
                h(
                  'button',
                  { type: 'button', onClick: () => emit('injected') },
                  'mock-injected',
                ),
                h(
                  'button',
                  { type: 'button', onClick: () => emit('update:open', false) },
                  'mock-millforge-close',
                ),
              ])
            : null;
      },
    }),
  };
});

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
}

function setHash(hash: string) {
  mockState.hash = hash;
}

function setUserLevel(userLevel: number) {
  useAgentTeamsStore.setState({ isConnected: true, userLevel });
}

function setSearchQuery(value: string) {
  if (!mockState.searchQuery) throw new Error('search-context mock 未初始化');
  mockState.searchQuery.value = value;
}

function setModelOptions(value: ModelSelectionOption[]) {
  if (!mockState.modelOptions) throw new Error('model-selection mock 未初始化');
  mockState.modelOptions.value = value;
}

function makeClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

const mounted: VueWrapper[] = [];

function renderSection(client: QueryClient = makeClient()) {
  const wrapper = mount(TeamAgentsSection, {
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
  });
  mounted.push(wrapper);
  return wrapper;
}

// ── testing-library 等价查询 ──

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/** 等价 `getAllByText`：按元素自身文本匹配（字符串 = 全等，正则 = test）。 */
function queryAllByText(
  root: ParentNode,
  matcher: RegExp | string,
): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('*')].filter((el) => {
    const text = ownText(el);
    if (!text) return false;
    return typeof matcher === 'string' ? text === matcher : matcher.test(text);
  });
}

/** 等价 `getByText`：必须恰好一个匹配。 */
function getByText(root: ParentNode, matcher: RegExp | string): HTMLElement {
  const hits = queryAllByText(root, matcher);
  if (hits.length !== 1) {
    throw new Error(`期望唯一匹配 ${String(matcher)}，实际 ${hits.length} 个`);
  }
  return hits[0] as HTMLElement;
}

function queryByText(
  root: ParentNode,
  matcher: RegExp | string,
): HTMLElement | null {
  return queryAllByText(root, matcher)[0] ?? null;
}

function getByTestId(id: string, root: ParentNode = document): HTMLElement {
  const el = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  if (!el) throw new Error(`找不到 data-testid=${id}`);
  return el;
}

function queryByTestId(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
}

/** 等价 `queryByRole('region', { name })`：带 aria-label 的 section。 */
function queryRegion(
  name: string,
  root: ParentNode = document,
): HTMLElement | null {
  return root.querySelector<HTMLElement>(`section[aria-label="${name}"]`);
}

function getRegion(name: string, root: ParentNode = document): HTMLElement {
  const el = queryRegion(name, root);
  if (!el) throw new Error(`找不到 region：${name}`);
  return el;
}

function accName(el: Element): string {
  return el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
}

function queryAllButtons(
  root: ParentNode,
  matcher: RegExp | string,
): HTMLButtonElement[] {
  return [...root.querySelectorAll<HTMLButtonElement>('button')].filter(
    (el) => {
      const name = accName(el);
      return typeof matcher === 'string'
        ? name === matcher
        : matcher.test(name);
    },
  );
}

/** 等价 `getByRole('button', { name })`：必须恰好一个匹配。 */
function getButton(
  root: ParentNode,
  matcher: RegExp | string,
): HTMLButtonElement {
  const hits = queryAllButtons(root, matcher);
  if (hits.length !== 1) {
    throw new Error(`期望唯一按钮 ${String(matcher)}，实际 ${hits.length} 个`);
  }
  return hits[0] as HTMLButtonElement;
}

/** 等价 `getByLabelText`：label 文本 → for → 控件。 */
function getByLabelText(
  root: ParentNode,
  text: string,
): HTMLInputElement | HTMLTextAreaElement {
  const label = [...root.querySelectorAll<HTMLLabelElement>('label')].find(
    (el) => el.textContent?.trim() === text,
  );
  const id = label?.getAttribute('for');
  const control = id
    ? document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        `[id="${id}"]`,
      )
    : null;
  if (!control) throw new Error(`找不到 label 为 ${text} 的控件`);
  return control;
}

function shell() {
  return getByTestId('team-agents-shell');
}

function detailRegion() {
  return getRegion('详情');
}

function listRegion() {
  return getRegion('团队列表');
}

async function layoutIs(layout: string) {
  await vi.waitFor(() =>
    expect(getByTestId('team-agents-section').dataset.layout).toBe(layout),
  );
  await settle();
}

/** 列表区域内找含指定文本的按钮并点击（团队行 / Manager 行 / 独立 Worker 行）。 */
async function clickListButton(region: HTMLElement, text: string) {
  const button = [...region.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(text),
  );
  if (!button) throw new Error(`list button containing ${text} not found`);
  userClick(button);
  await settle(0);
}

/** 展开「未归属团队的 Worker」折叠行。 */
async function openStandaloneRow() {
  const region = listRegion();
  userClick(getByText(region, /未归属团队的 Worker/));
  await vi.waitFor(() => expect(getByText(region, 'solo')).toBeTruthy());
  return region;
}

/** 点拓扑成员行（div[role=button]，data-worker-name）。 */
async function clickTopologyMember(name: string) {
  const node = document.querySelector(`[data-worker-name="${name}"]`);
  if (!node) throw new Error(`topology member ${name} not found`);
  userClick(node);
  await settle(0);
}

beforeEach(() => {
  setWidth(1500);
  setHash('');
  setSearchQuery('');
  setUserLevel(3);
  setModelOptions([]);
  refetchTeams.mockClear();
  setHashSpy.mockClear();
  // 真实面板里的只读查询（技能 / 待决策等）与本套件无关：一律快速失败。
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ error: 'not found' }, { status: 404 })),
  );
});

afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.unmount();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  // 模块级的意图交接（见下方「转写新增」）不带到下一条用例。
  resetInitialIntentHandoff();
});

describe('TeamAgentsSection · 四栏壳', () => {
  it('xwide renders list + topology + inline detail (3 content columns)', async () => {
    renderSection();
    await layoutIs('xwide');
    const list = listRegion();
    // 统一列表（F1）：Manager 行 + 团队行 + 未归属折叠行同在一个列表。
    expect(getByText(list, 'boss')).toBeTruthy();
    expect(getByText(list, 'alpha')).toBeTruthy();
    expect(getByText(list, /未归属团队的 Worker/)).toBeTruthy();
    expect(getByTestId('team-topology-header')).toBeTruthy();
    const detail = detailRegion();
    // 默认选中首个团队 → 内联 TeamSettingsPanel；千锻入口在拓扑（对齐插件）。
    expect(getByText(detail, 'alpha')).toBeTruthy();
    expect(getByText(detail, '基本信息')).toBeTruthy();
    expect(queryByText(detail, '千锻')).toBeNull();
    expect(getByTestId('millforge-card')).toBeTruthy();
    expect(queryAllButtons(detail, /返回/)).toHaveLength(0);
    expect(shell().children).toHaveLength(3);
    expect(shell().children[2]).toBe(detail);
    expect(shell().className).toContain('minmax(0,1fr)');
  });

  it('wide renders list + topology with a compact inline detail below it (2 content columns)', async () => {
    setWidth(1300);
    renderSection();
    await layoutIs('wide');
    expect(listRegion()).toBeTruthy();
    expect(getByText(detailRegion(), 'alpha')).toBeTruthy();
    expect(shell().children).toHaveLength(2);

    const main = shell().children[1] as HTMLElement;
    const topologyHeader = getByTestId('team-topology-header', main);
    const inlineDetail = getRegion('详情', main);
    expect(
      topologyHeader.compareDocumentPosition(inlineDetail) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('medium renders list + topology with an inline detail below it, not a drawer', async () => {
    setWidth(1100);
    renderSection();
    await layoutIs('medium');
    expect(listRegion()).toBeTruthy();
    expect(getByTestId('team-topology-header')).toBeTruthy();
    expect(getByText(detailRegion(), 'alpha')).toBeTruthy();
    expect(shell().children).toHaveLength(2);

    const main = shell().children[1] as HTMLElement;
    const topologyHeader = getByTestId('team-topology-header', main);
    const inlineDetail = getRegion('详情', main);
    expect(
      topologyHeader.compareDocumentPosition(inlineDetail) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('narrow starts on the list only, with no topology underneath', async () => {
    setWidth(900);
    renderSection();
    await layoutIs('narrow');
    expect(listRegion()).toBeTruthy();
    expect(queryRegion('详情')).toBeNull();
    expect(queryByTestId('team-topology-header')).toBeNull();
    expect(shell().children).toHaveLength(1);
  });

  it('narrow team selection opens a standalone full-height detail page, back returns to the list', async () => {
    setWidth(900);
    renderSection();
    await layoutIs('narrow');

    await clickListButton(listRegion(), 'alpha');
    await vi.waitFor(() => expect(queryRegion('详情')).not.toBeNull());
    const detail = detailRegion();
    expect(getByText(detail, 'alpha')).toBeTruthy();
    expect(queryRegion('团队列表')).toBeNull();
    // 只有详情：拓扑不再堆在详情下方，详情独占整页高度。
    expect(queryByTestId('team-topology-header')).toBeNull();
    expect(shell().children).toHaveLength(1);
    expect(shell().firstElementChild).toBe(detail);
    expect(detail.className).toContain('h-full');
    expect(detail.className).not.toContain('max-h-[45%]');

    const back = getButton(detail, /返回/);
    for (const name of ['min-h-11', 'min-w-11', 'focus-visible:ring-2']) {
      expect(back.classList.contains(name)).toBe(true);
    }
    userClick(back);

    await vi.waitFor(() => expect(queryRegion('团队列表')).not.toBeNull());
    expect(queryRegion('详情')).toBeNull();
    expect(queryByTestId('team-topology-header')).toBeNull();
    expect(shell().children).toHaveLength(1);
  });

  it('narrow standalone worker selection enters the detail page, back returns to the list', async () => {
    setWidth(900);
    renderSection();
    await layoutIs('narrow');

    const region = await openStandaloneRow();
    await clickListButton(region, 'solo');

    await vi.waitFor(() => expect(queryRegion('详情')).not.toBeNull());
    const detail = detailRegion();
    expect(getByText(detail, 'solo')).toBeTruthy();
    expect(queryAllByText(detail, 'solo-model').length).toBeGreaterThan(0);
    expect(queryRegion('团队列表')).toBeNull();
    expect(shell().children).toHaveLength(1);

    userClick(getButton(detail, /返回/));
    await vi.waitFor(() => expect(queryRegion('团队列表')).not.toBeNull());
  });
});

describe('TeamAgentsSection · 统一列表（无分区 tab）', () => {
  it('has no team/agent tab UI; managers, teams and standalone workers share one list', async () => {
    renderSection();
    await layoutIs('xwide');
    expect(document.querySelector('[role="tab"]')).toBeNull();
    expect(document.querySelector('[role="tablist"]')).toBeNull();
    const list = listRegion();
    expect(getByText(list, 'boss')).toBeTruthy(); // Manager 行
    expect(getByText(list, 'alpha')).toBeTruthy(); // 团队行
    expect(getByText(list, /未归属团队的 Worker/)).toBeTruthy(); // 折叠行
    expect(queryRegion('Agent 列表')).toBeNull();
  });
});

describe('TeamAgentsSection · 旧 hash 深链（只负责初始选中）', () => {
  it('legacy workers route preselects the first standalone worker', async () => {
    setHash('#console/resources/workers');
    renderSection();
    await layoutIs('xwide');
    // agents 意图：展开未归属行并选中首个独立 Worker（无 tab UI）。
    expect(document.querySelector('[role="tab"]')).toBeNull();
    expect(getByText(detailRegion(), 'solo')).toBeTruthy();
    // 头部与模型卡都会显示模型名 → 断言至少出现一处。
    expect(queryAllByText(detailRegion(), 'solo-model').length).toBeGreaterThan(
      0,
    );
  });

  it('legacy teams route preselects the first team', async () => {
    setHash('#console/resources/teams');
    renderSection();
    await layoutIs('xwide');
    expect(getByText(detailRegion(), 'alpha')).toBeTruthy();
    expect(getByText(detailRegion(), '基本信息')).toBeTruthy();
  });

  it('explicit tab=agents query maps to the agents intent', async () => {
    setHash('#console/resources/team-agents?tab=agents');
    renderSection();
    await layoutIs('xwide');
    expect(document.querySelector('[role="tab"]')).toBeNull();
    expect(getByText(detailRegion(), 'solo')).toBeTruthy();
  });
});

describe('TeamAgentsSection · 内联详情（不再使用抽屉）', () => {
  it('shows the selected standalone worker inline instead of opening a drawer', async () => {
    renderSection();
    await layoutIs('xwide');
    const region = await openStandaloneRow();
    await clickListButton(region, 'solo');

    await vi.waitFor(() =>
      expect(getByText(detailRegion(), 'solo')).toBeTruthy(),
    );
    // 头部与模型卡都会显示模型名 → 断言至少出现一处。
    expect(queryAllByText(detailRegion(), 'solo-model').length).toBeGreaterThan(
      0,
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('shows the selected team settings inline (no millforge card, no dialog)', async () => {
    renderSection();
    await layoutIs('xwide');
    await clickListButton(listRegion(), 'alpha');

    const detail = detailRegion();
    expect(getByText(detail, 'alpha')).toBeTruthy();
    expect(getByText(detail, '基本信息')).toBeTruthy();
    expect(queryByText(detail, '千锻')).toBeNull();
    expect(getByText(detail, '加入未归属 Worker')).toBeTruthy();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('team topology hosts the millforge entry: click opens the dialog, injected refreshes', async () => {
    renderSection();
    await layoutIs('xwide');
    // 默认已选中 alpha；显式再点一次团队行，避免依赖初始选择时序。
    await clickListButton(listRegion(), 'alpha');

    const card = getByTestId('millforge-card');
    expect(card.textContent).toContain('千锻');
    expect(queryByTestId('mock-millforge-dialog')).toBeNull();
    userClick(card);
    await settle(0);

    expect(getByTestId('mock-millforge-dialog').textContent).toContain(
      'millforge-dialog:alpha:workers-4',
    );
    userClick(getButton(document, 'mock-injected'));
    expect(refetchTeams).toHaveBeenCalled();
    userClick(getButton(document, 'mock-millforge-close'));
    await settle(0);
    expect(queryByTestId('mock-millforge-dialog')).toBeNull();
  });

  it('worker selection keeps the millforge entry on its home team topology', async () => {
    renderSection();
    await layoutIs('xwide');
    await clickListButton(listRegion(), 'alpha');
    await clickTopologyMember('w1');

    await vi.waitFor(() =>
      expect(getByText(detailRegion(), 'w1')).toBeTruthy(),
    );
    expect(getByTestId('millforge-card')).toBeTruthy();
    userClick(getByTestId('millforge-card'));
    await settle(0);
    expect(getByTestId('mock-millforge-dialog').textContent).toContain(
      'millforge-dialog:alpha:workers-4',
    );
  });

  it.each([
    [1300, 'wide'],
    [1100, 'medium'],
  ])(
    'keeps a selected member worker in an inline detail at width %i',
    async (width, layout) => {
      setWidth(width);
      renderSection();
      await layoutIs(layout);
      await clickListButton(listRegion(), 'alpha');
      // 拓扑成员行点击 → 选中该 Worker（内联详情，无抽屉）。
      await clickTopologyMember('w1');

      await vi.waitFor(() =>
        expect(getByText(detailRegion(), 'w1')).toBeTruthy(),
      );
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    },
  );

  it('shows the selected manager inline (ManagerDetailPanel, no dialog)', async () => {
    renderSection();
    await layoutIs('xwide');
    await clickListButton(listRegion(), 'boss');

    await vi.waitFor(() =>
      expect(getByText(detailRegion(), 'boss')).toBeTruthy(),
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('keeps create-team and create-agent entries on the page', async () => {
    renderSection();
    await layoutIs('xwide');
    userClick(getButton(document, /创建团队/));
    await settle(0);
    expect(getByText(document.body, 'team-create-dialog')).toBeTruthy();
    userClick(getButton(document, /创建 Agent/));
    await settle(0);
    expect(getByText(document.body, 'worker-create-dialog')).toBeTruthy();
  });
});

describe('TeamAgentsSection · 搜索（A3）', () => {
  it('keeps teams with matched members and marks the matched names', async () => {
    setSearchQuery('w1');
    renderSection();
    await layoutIs('xwide');
    const list = listRegion();
    expect(getByText(list, '匹配成员：w1')).toBeTruthy();
    expect(queryByText(list, 'beta')).toBeNull();
    expect(getByText(list, '1 / 2')).toBeTruthy();
  });

  it('shows the empty state when nothing matches', async () => {
    setSearchQuery('zzz-no-match');
    renderSection();
    await layoutIs('xwide');
    expect(getByText(listRegion(), '没有匹配的团队 / 成员')).toBeTruthy();
  });
});

describe('TeamAgentsSection · 权限门控（L1）', () => {
  it('hides the worker delete action below L1', async () => {
    setUserLevel(2);
    renderSection();
    await layoutIs('xwide');
    const region = await openStandaloneRow();
    await clickListButton(region, 'solo');

    await vi.waitFor(() =>
      expect(getByText(detailRegion(), 'solo')).toBeTruthy(),
    );
    expect(queryAllButtons(detailRegion(), /删除/)).toHaveLength(0);
  });

  it('shows the worker delete action at L1', async () => {
    setUserLevel(3);
    renderSection();
    await layoutIs('xwide');
    const region = await openStandaloneRow();
    await clickListButton(region, 'solo');

    await vi.waitFor(() =>
      expect(getByText(detailRegion(), 'solo')).toBeTruthy(),
    );
    expect(getButton(detailRegion(), /删除/)).toBeTruthy();
  });
});

describe('TeamAgentsSection · 团队设置草稿（C2）', () => {
  it('keeps an unsaved team draft across a model catalog refresh', async () => {
    renderSection();
    await layoutIs('xwide');
    // 默认选中 alpha；在描述框里写草稿。
    const desc = getByLabelText(detailRegion(), '描述');
    typeInto(desc, '草稿不丢');
    await settle(0);

    // 模型目录刷新（同一组件树重渲染，catalog 引用变化）。
    setModelOptions([{ alias: 'm1', kind: 'configured' }]);
    await settle();
    expect(getByLabelText(detailRegion(), '描述').value).toBe('草稿不丢');
  });
});

// 转写新增（原版没有）：宿主内容区按完整地址给页面定 key，本页抹掉 `?tab=`
// 后会被重新挂载一次；agents 意图要交接给紧接着挂载的那个实例。
describe('TeamAgentsSection · 抹掉 ?tab= 后被宿主重新挂载（转写新增）', () => {
  it('hands the agents intent over to the instance mounted right after the hash rewrite', async () => {
    setHash('#console/resources/team-agents?tab=agents');
    const first = renderSection();
    await layoutIs('xwide');
    expect(setHashSpy).toHaveBeenCalledWith('console/resources/team-agents');
    expect(mockState.hash).toBe('#console/resources/team-agents');

    // 宿主行为：地址变了 → 旧实例卸载、新实例挂载（此时地址已无 ?tab=）。
    first.unmount();
    renderSection();
    await layoutIs('xwide');
    expect(getByText(detailRegion(), 'solo')).toBeTruthy();
    expect(queryByText(detailRegion(), '基本信息')).toBeNull();

    // 只交接一次：再挂载就是默认的 teams 意图。
    while (mounted.length > 0) mounted.pop()?.unmount();
    renderSection();
    await layoutIs('xwide');
    expect(getByText(detailRegion(), 'alpha')).toBeTruthy();
    expect(getByText(detailRegion(), '基本信息')).toBeTruthy();
  });

  it('ignores a handed-over intent when the next mount carries its own deep link', async () => {
    setHash('#console/resources/team-agents?tab=agents');
    const first = renderSection();
    await layoutIs('xwide');
    first.unmount();

    setHash('#console/resources/teams');
    renderSection();
    await layoutIs('xwide');
    expect(getByText(detailRegion(), 'alpha')).toBeTruthy();
    expect(getByText(detailRegion(), '基本信息')).toBeTruthy();
  });
});
