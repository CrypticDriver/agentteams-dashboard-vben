import type { BoardProject, BoardTask } from '@/hooks/use-task-board';
import type {
  InfrastructureInfo,
  ManagerResponse,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';
import type { DeploymentMode } from '@/lib/deployment-mode';
import type { Notification } from '@/lib/notification-store';
import type { StatusToken } from '@/lib/status-tokens';

import type { Ref } from 'vue';

import { effectScope, h, nextTick, ref } from 'vue';

import {
  cleanup,
  mountBody,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { DASHBOARD_REPOSITORY } from '@/lib/dashboard-runtime';
import { useNotificationStore } from '@/lib/notification-store';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { usePluginRegistry } from '@/lib/plugins/registry';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  activeWorkRows,
  countActiveTeams,
  countActiveWorkers,
  countMatrixRooms,
  FALLBACK_AGENTTEAMS_REPO,
  formatActivityTime,
  healthCardState,
  insightColorClass,
  insightIconKind,
  phaseBreakdown,
  phaseData,
  phaseMiniBarSegments,
  phasePieOption,
  PROJECT_STATUS_META,
  recentActivity,
  repoLinks,
  taskBoardStats,
  teamReadinessBarOption,
  teamReadinessData,
  teamReadinessPct,
  useRefreshCountdown,
} from './overview-section';
import OverviewSection from './overview-section.vue';

const mocks = vi.hoisted(() => ({
  useClusterStatus: vi.fn(),
  useVersion: vi.fn(),
  useWorkers: vi.fn(),
  useTeams: vi.fn(),
  useManagers: vi.fn(),
  useInfrastructure: vi.fn(),
  useLatestVersions: vi.fn(),
  useDeploymentMode: vi.fn(),
  useApiTaskBoard: vi.fn(),
  useCounter: vi.fn(),
  setHash: vi.fn(),
  computeInsights: vi.fn(),
  echartsInit: vi.fn(),
  echartsUse: vi.fn(),
}));

vi.mock('@/hooks/use-agentteams-cluster-status', () => ({
  useClusterStatus: () => mocks.useClusterStatus(),
}));
vi.mock('@/hooks/use-agentteams-version', () => ({
  useVersion: () => mocks.useVersion(),
}));
vi.mock('@/hooks/use-agentteams-workers', () => ({
  useWorkers: () => mocks.useWorkers(),
}));
vi.mock('@/hooks/use-agentteams-teams', () => ({
  useTeams: () => mocks.useTeams(),
}));
vi.mock('@/hooks/use-agentteams-managers', () => ({
  useManagers: () => mocks.useManagers(),
}));
vi.mock('@/hooks/use-agentteams-infrastructure', () => ({
  useInfrastructure: () => mocks.useInfrastructure(),
}));
vi.mock('@/hooks/use-latest-versions', () => ({
  useLatestVersions: () => mocks.useLatestVersions(),
}));
vi.mock('@/hooks/use-deployment-mode', () => ({
  useDeploymentMode: () => mocks.useDeploymentMode(),
}));
vi.mock('@/hooks/use-projects', () => ({
  useApiTaskBoard: () => mocks.useApiTaskBoard(),
}));
vi.mock('@/hooks/use-counter', () => ({
  useCounter: (...a: unknown[]) => mocks.useCounter(...a),
}));
vi.mock('@/core/router-bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/router-bridge')>()),
  setHash: (...a: unknown[]) => mocks.setHash(...a),
}));
vi.mock('@/lib/insights-engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/insights-engine')>();
  mocks.computeInsights.mockImplementation(actual.computeInsights);
  return {
    ...actual,
    computeInsights: (...a: Parameters<typeof actual.computeInsights>) =>
      mocks.computeInsights(...a),
  };
});
vi.mock('echarts/core', () => ({
  init: (...a: unknown[]) => mocks.echartsInit(...a),
  use: (...a: unknown[]) => mocks.echartsUse(...a),
}));
vi.mock('./hitl-inbox-card.vue', async () => {
  const vue = await import('vue');
  return {
    default: vue.defineComponent({
      name: 'HitlInboxCardStub',
      render: () => vue.h('div', { 'data-testid': 'hitl-inbox-stub' }),
    }),
  };
});

// —— 数据工厂 ——

function worker(
  name: string,
  phase: string,
  extra: Partial<WorkerResponse> = {},
): WorkerResponse {
  return {
    name,
    phase,
    model: 'qwen',
    team: 'alpha',
    ...extra,
  } as WorkerResponse;
}

function team(
  name: string,
  phase: string,
  extra: Partial<TeamResponse> = {},
): TeamResponse {
  return {
    name,
    phase,
    readyWorkers: 1,
    totalWorkers: 1,
    ...extra,
  } as TeamResponse;
}

function manager(name: string, roomID?: string): ManagerResponse {
  return { name, phase: 'Running', roomID } as ManagerResponse;
}

function project(
  runId: string,
  status: BoardProject['status'],
  name = runId,
): BoardProject {
  return {
    runId,
    name,
    status,
    roomId: '',
    workers: [],
    phases: [],
    createdAt: 0,
    source: 'api',
  };
}

function task(
  runId: string,
  status: BoardTask['status'],
  projectId?: string,
): BoardTask {
  return {
    runId,
    title: runId,
    status,
    assignedTo: '',
    projectId,
    roomId: '',
    dependsOn: [],
    createdAt: 0,
    outcome: null,
    source: 'api',
  };
}

function notification(
  id: string,
  type: Notification['type'],
  timestamp: number,
): Notification {
  return {
    id,
    type,
    title: `标题-${id}`,
    message: `内容-${id}`,
    timestamp,
    read: false,
  };
}

const STATUS_COLORS: Record<StatusToken, string> = {
  running: '#111111',
  waiting: '#222222',
  blocked: '#333333',
  done: '#444444',
  failed: '#555555',
  info: '#666666',
};

// —— 页面状态（各 hook 的返回值都是 ref，测试里直接改） ——

interface PageState {
  boardLoading: Ref<boolean>;
  boardProjects: Ref<BoardProject[]>;
  boardTasks: Ref<BoardTask[]>;
  clusterStatus: Ref<undefined | { kubeMode: boolean }>;
  infrastructure: Ref<InfrastructureInfo | null | undefined>;
  latestVersions: Ref<
    undefined | { repositories: { agentteams: string; dashboard: string } }
  >;
  managers: Ref<ManagerResponse[] | undefined>;
  mode: Ref<DeploymentMode | null>;
  teams: Ref<TeamResponse[] | undefined>;
  version: Ref<undefined | { controller: string; kubeMode: boolean }>;
  workers: Ref<undefined | WorkerResponse[]>;
}

let state: PageState;

interface FakeChart {
  dispose: ReturnType<typeof vi.fn>;
  resize: ReturnType<typeof vi.fn>;
  setOption: ReturnType<typeof vi.fn>;
}

let charts: FakeChart[] = [];
let resizeCallbacks: Array<() => void> = [];
let resizeDisconnects = 0;

function resetState(): void {
  state = {
    clusterStatus: ref(undefined),
    version: ref(undefined),
    workers: ref(undefined),
    teams: ref(undefined),
    managers: ref(undefined),
    infrastructure: ref(undefined),
    latestVersions: ref(undefined),
    mode: ref(null),
    boardTasks: ref([]),
    boardProjects: ref([]),
    boardLoading: ref(false),
  };
  mocks.useClusterStatus.mockReturnValue({ data: state.clusterStatus });
  mocks.useVersion.mockReturnValue({ data: state.version });
  mocks.useWorkers.mockReturnValue({ data: state.workers });
  mocks.useTeams.mockReturnValue({ data: state.teams });
  mocks.useManagers.mockReturnValue({ data: state.managers });
  mocks.useInfrastructure.mockReturnValue({ data: state.infrastructure });
  mocks.useLatestVersions.mockReturnValue({ data: state.latestVersions });
  mocks.useDeploymentMode.mockReturnValue({ mode: state.mode });
  mocks.useApiTaskBoard.mockReturnValue({
    tasks: state.boardTasks,
    projects: state.boardProjects,
    isLoading: state.boardLoading,
  });
  // 计数动画（rAF 800ms）与本文件要测的分支无关：直接给终值。
  mocks.useCounter.mockImplementation((end: () => number) => ({
    get value() {
      return end();
    },
    __v_isRef: true,
  }));
  charts = [];
  mocks.echartsInit.mockImplementation(() => {
    const chart: FakeChart = {
      setOption: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
    };
    charts.push(chart);
    return chart;
  });
}

function setConnected(isConnected: boolean): void {
  useAgentTeamsStore.setState({ isConnected });
}

function renderSection() {
  return mountBody(OverviewSection);
}

// —— 查询辅助 ——

function norm(text: null | string | undefined): string {
  return (text ?? '').replaceAll(/\s+/g, ' ').trim();
}

function ownText(el: Element): string {
  return norm(
    [...el.childNodes]
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent ?? '')
      .join(''),
  );
}

function queryByText(text: string): HTMLElement | null {
  return queryAll('*').find((el) => ownText(el) === text) ?? null;
}

function getByText(text: string): HTMLElement {
  const el = queryByText(text);
  if (!el) throw new Error(`找不到文本：${text}`);
  return el;
}

function closest(el: Element, selector: string): HTMLElement {
  const found = el.closest<HTMLElement>(selector);
  if (!found) throw new Error(`找不到祖先：${selector}`);
  return found;
}

/** 指标卡：按标题找到整张卡。 */
function statCard(label: string): HTMLElement {
  return closest(getByText(label), '[data-slot="card"]');
}

function statValue(label: string): string {
  const value = statCard(label).querySelector('p.text-2xl');
  return norm(value?.textContent);
}

/** 带标题的大卡（进行中的工作 / 操作动态 / 基础设施健康 / 两张图表）。 */
function titledCard(title: string): HTMLElement {
  return closest(getByText(title), '[data-slot="card"]');
}

/** 基础设施健康里的一行：按名称找到整行。 */
function healthRow(name: string): HTMLElement | null {
  const label = queryAll('span.text-xs.font-medium:not([data-slot])').find(
    (el) => norm(el.textContent) === name,
  );
  return label ? closest(label, '.rounded-lg') : null;
}

function healthNames(): string[] {
  return [
    ...titledCard('基础设施健康').querySelectorAll(
      'span.font-medium:not([data-slot])',
    ),
  ].map((el) => norm(el.textContent));
}

function button(label: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (el) => norm(el.textContent) === label,
  );
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

beforeEach(() => {
  resetState();
  setConnected(true);
  useNotificationStore.setState({ notifications: [] });
  useExtensionStore.getState().clear();
  usePluginRegistry.setState({
    records: {},
    installedUrls: [],
    disabledIds: [],
    ready: true,
  });
  resizeCallbacks = [];
  resizeDisconnects = 0;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resizeCallbacks.push(callback);
      }

      disconnect(): void {
        resizeDisconnects += 1;
      }

      observe(): void {}

      unobserve(): void {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.useRealTimers();
});

// ======================================================================
// 纯逻辑
// ======================================================================

describe('useRefreshCountdown', () => {
  it('从整周期秒数开始，每秒减一，归零那一拍直接回到整周期（0 不出现）', () => {
    vi.useFakeTimers();
    const scope = effectScope();
    const countdown = scope.run(() => useRefreshCountdown(3000));
    if (!countdown) throw new Error('scope 未返回');
    expect(countdown.value).toBe(3);

    const seen: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      vi.advanceTimersByTime(1000);
      seen.push(countdown.value);
    }
    expect(seen).toEqual([2, 1, 3, 2, 1, 3, 2]);
    expect(seen).not.toContain(0);
    scope.stop();
  });

  it('不足整秒的周期向上取整', () => {
    vi.useFakeTimers();
    const scope = effectScope();
    const countdown = scope.run(() => useRefreshCountdown(1500));
    expect(countdown?.value).toBe(2);
    scope.stop();
  });

  it('周期变化时重新起算；作用域销毁后停表', () => {
    vi.useFakeTimers();
    const interval = ref(5000);
    const scope = effectScope();
    const countdown = scope.run(() => useRefreshCountdown(interval));
    if (!countdown) throw new Error('scope 未返回');
    vi.advanceTimersByTime(2000);
    expect(countdown.value).toBe(3);

    interval.value = 10_000;
    scope.run(() => {});
    return nextTick().then(() => {
      expect(countdown.value).toBe(10);
      vi.advanceTimersByTime(1000);
      expect(countdown.value).toBe(9);

      scope.stop();
      vi.advanceTimersByTime(5000);
      expect(countdown.value).toBe(9);
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});

describe('phaseMiniBarSegments', () => {
  it('按固定顺序出段、跳过数量为 0 的阶段、宽度按占比', () => {
    const segments = phaseMiniBarSegments([
      { phase: 'Failed' },
      { phase: 'Running' },
      { phase: 'Running' },
      { phase: 'Updating' },
    ]);
    expect(segments.map((s) => s.phase)).toEqual([
      'Running',
      'Failed',
      'Updating',
    ]);
    expect(segments.map((s) => s.count)).toEqual([2, 1, 1]);
    expect(segments.map((s) => s.pct)).toEqual([50, 25, 25]);
    expect(segments[0]?.color).toBe('var(--status-running)');
  });

  it('不在顺序表里的阶段不出段（但仍计入分母）', () => {
    const segments = phaseMiniBarSegments([
      { phase: 'Running' },
      { phase: 'Mystery' },
    ]);
    expect(segments).toHaveLength(1);
    expect(segments[0]?.pct).toBe(50);
  });

  it('空列表不出段', () => {
    expect(phaseMiniBarSegments([])).toEqual([]);
  });
});

describe('formatActivityTime', () => {
  const now = 1_700_000_000_000;

  it.each([
    [0, '0秒前'],
    [59_999, '59秒前'],
    [60_000, '1分钟前'],
    [3_599_999, '59分钟前'],
    [3_600_000, '1小时前'],
    [86_399_999, '23小时前'],
    [86_400_000, '1天前'],
    [86_400_000 * 3 + 5, '3天前'],
  ])('相差 %i ms → %s', (diff, expected) => {
    expect(formatActivityTime(now - diff, now)).toBe(expected);
  });
});

describe('recentActivity', () => {
  it('按时间倒序取前 10 条，不改动原数组', () => {
    const input = Array.from({ length: 12 }, (_, i) =>
      notification(`n${i}`, 'info', i),
    );
    const snapshot = input.map((n) => n.id);
    const result = recentActivity(input);
    expect(result.map((n) => n.id)).toEqual([
      'n11',
      'n10',
      'n9',
      'n8',
      'n7',
      'n6',
      'n5',
      'n4',
      'n3',
      'n2',
    ]);
    expect(input.map((n) => n.id)).toEqual(snapshot);
  });
});

describe('healthCardState', () => {
  it('true → 健康 100', () => {
    expect(healthCardState(true)).toMatchObject({
      label: '健康',
      pct: 100,
      iconClass: 'text-emerald-500',
    });
  });

  it('false → 异常 15', () => {
    expect(healthCardState(false)).toMatchObject({
      label: '异常',
      pct: 15,
      iconClass: 'text-red-500',
    });
  });

  it.each([undefined, null])('%s → 未知 0', (value) => {
    expect(healthCardState(value)).toMatchObject({
      label: '未知',
      pct: 0,
      iconClass: 'text-gray-400',
    });
  });
});

describe('repoLinks', () => {
  it('没有版本信息时回落到内置仓库地址', () => {
    expect(repoLinks(undefined)).toEqual([
      { name: 'AgentTeams', href: FALLBACK_AGENTTEAMS_REPO },
      { name: 'Dashboard', href: DASHBOARD_REPOSITORY },
    ]);
  });

  it('有版本信息时用接口给的仓库地址', () => {
    expect(
      repoLinks({
        agentteams: null,
        dashboard: null,
        repositories: {
          agentteams: 'https://example.com/a',
          dashboard: 'https://example.com/d',
        },
      }).map((r) => r.href),
    ).toEqual(['https://example.com/a', 'https://example.com/d']);
  });
});

describe('activeWorkRows', () => {
  it('按项目聚合完成数/总数，没有 projectId 的任务不计', () => {
    const rows = activeWorkRows(
      [project('p1', 'active')],
      [
        task('t1', 'completed', 'p1'),
        task('t2', 'in_progress', 'p1'),
        task('t3', 'assigned', 'p1'),
        task('t4', 'completed'),
        task('t5', 'completed', 'other'),
      ],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.stat).toEqual({ done: 1, total: 3 });
    expect(rows[0]?.pct).toBe(33);
    expect(rows[0]?.meta).toBe(PROJECT_STATUS_META.active);
  });

  it('排序 active → planning → paused → unknown → completed，同级保持原序，只取前 6', () => {
    const rows = activeWorkRows(
      [
        project('c1', 'completed'),
        project('u1', 'unknown'),
        project('pa1', 'paused'),
        project('pl1', 'planning'),
        project('a1', 'active'),
        project('a2', 'active'),
        project('c2', 'completed'),
        project('pl2', 'planning'),
      ],
      [],
    );
    expect(rows.map((r) => r.project.runId)).toEqual([
      'a1',
      'a2',
      'pl1',
      'pl2',
      'pa1',
      'u1',
    ]);
  });

  it('没有任务的项目进度为 0；状态不在表里时用「未知」的样式', () => {
    const odd = { ...project('x', 'active'), status: 'weird' } as unknown;
    const rows = activeWorkRows([odd as BoardProject], []);
    expect(rows[0]?.stat).toEqual({ done: 0, total: 0 });
    expect(rows[0]?.pct).toBe(0);
    expect(rows[0]?.meta).toBe(PROJECT_STATUS_META.unknown);
  });
});

describe('指标计算', () => {
  it('taskBoardStats：进行中 = in_progress + assigned；活跃项目 = active + planning', () => {
    expect(
      taskBoardStats(
        [
          task('a', 'in_progress'),
          task('b', 'assigned'),
          task('c', 'completed'),
          task('d', 'pending'),
        ],
        [
          project('p1', 'active'),
          project('p2', 'planning'),
          project('p3', 'paused'),
          project('p4', 'completed'),
        ],
      ),
    ).toEqual({
      runningTasks: 2,
      completedTasks: 1,
      totalTasks: 4,
      activeProjects: 2,
    });
  });

  it('countActiveWorkers：Running + Ready；未连接为 null；已连接无数据为 0', () => {
    const list = [
      { phase: 'Running' },
      { phase: 'Ready' },
      { phase: 'Sleeping' },
      { phase: 'Failed' },
    ];
    expect(countActiveWorkers(list, true)).toBe(2);
    expect(countActiveWorkers(list, false)).toBeNull();
    expect(countActiveWorkers(undefined, true)).toBe(0);
  });

  it('phaseBreakdown：四个阶段各自计数；无数据全 0', () => {
    expect(
      phaseBreakdown([
        { phase: 'Running' },
        { phase: 'Running' },
        { phase: 'Ready' },
        { phase: 'Sleeping' },
        { phase: 'Failed' },
        { phase: 'Pending' },
      ]),
    ).toEqual({ Running: 2, Ready: 1, Sleeping: 1, Failed: 1 });
    expect(phaseBreakdown(undefined)).toEqual({
      Running: 0,
      Ready: 0,
      Sleeping: 0,
      Failed: 0,
    });
  });

  it('countActiveTeams / teamReadinessPct', () => {
    const list = [
      { phase: 'Active' },
      { phase: 'Degraded' },
      { phase: 'Active' },
    ];
    expect(countActiveTeams(list, true)).toBe(2);
    expect(countActiveTeams(list, false)).toBeNull();
    expect(countActiveTeams(undefined, true)).toBe(0);
    expect(teamReadinessPct(2, 3)).toBe(67);
    expect(teamReadinessPct(null, 3)).toBe(0);
    expect(teamReadinessPct(2, 0)).toBe(0);
  });

  it('countMatrixRooms：三类房间去重、忽略空值；未连接为 null', () => {
    const workers = [{ roomID: '!a' }, { roomID: '' }, { roomID: '!b' }];
    const teams = [{ teamRoomID: '!b' }, { teamRoomID: undefined }];
    const managers = [{ roomID: '!c' }, { roomID: '!a' }];
    expect(countMatrixRooms(workers, teams, managers, true)).toBe(3);
    expect(countMatrixRooms(workers, teams, undefined, true)).toBe(2);
    expect(countMatrixRooms(undefined, undefined, undefined, true)).toBe(0);
    expect(countMatrixRooms(workers, teams, managers, false)).toBeNull();
  });

  it('phaseData：按首次出现的顺序给出各阶段数量', () => {
    expect(
      phaseData([{ phase: 'Ready' }, { phase: 'Running' }, { phase: 'Ready' }]),
    ).toEqual([
      { name: 'Ready', value: 2 },
      { name: 'Running', value: 1 },
    ]);
    expect(phaseData(undefined)).toEqual([]);
  });

  it('teamReadinessData：名称超过 10 个字符截断加省略号，缺数按 0', () => {
    expect(
      teamReadinessData([
        { name: 'abcdefghij', readyWorkers: 1, totalWorkers: 2 },
        { name: 'abcdefghijk', readyWorkers: 3, totalWorkers: 4 },
        {
          name: '',
          readyWorkers: undefined as unknown as number,
          totalWorkers: undefined as unknown as number,
        },
      ]),
    ).toEqual([
      { name: 'abcdefghij', ready: 1, total: 2 },
      { name: 'abcdefghij...', ready: 3, total: 4 },
      { name: '', ready: 0, total: 0 },
    ]);
    expect(teamReadinessData(undefined)).toEqual([]);
  });
});

describe('洞察徽章的图标与配色', () => {
  it('critical / warning 优先于类别；其余按类别是否 health', () => {
    expect(insightIconKind({ severity: 'critical', category: 'health' })).toBe(
      'critical',
    );
    expect(insightIconKind({ severity: 'warning', category: 'health' })).toBe(
      'warning',
    );
    expect(insightIconKind({ severity: 'info', category: 'health' })).toBe(
      'health',
    );
    expect(
      insightIconKind({ severity: 'info', category: 'configuration' }),
    ).toBe('info');
  });

  it('critical 红、warning 琥珀、其余翠绿', () => {
    expect(insightColorClass({ severity: 'critical' })).toContain('red-500');
    expect(insightColorClass({ severity: 'warning' })).toContain('amber-500');
    expect(insightColorClass({ severity: 'info' })).toContain('emerald-500');
  });
});

describe('图表配置', () => {
  type Formatter = (params: unknown) => unknown;

  it('饼图：环形 50/80、间隔 3、标签「名称: 数量」，每个扇区按阶段取语义色', () => {
    const option = phasePieOption(
      [
        { name: 'Running', value: 2 },
        { name: 'Failed', value: 1 },
        { name: 'Mystery', value: 4 },
      ],
      STATUS_COLORS,
    );
    const series = (option.series as Array<Record<string, unknown>>)[0];
    expect(series).toMatchObject({
      type: 'pie',
      radius: [50, 80],
      padAngle: 3,
      label: { formatter: '{b}: {c}' },
    });
    expect(series?.data).toEqual([
      { name: 'Running', value: 2, itemStyle: { color: '#111111' } },
      { name: 'Failed', value: 1, itemStyle: { color: '#555555' } },
      // 不认识的阶段回落到 info
      { name: 'Mystery', value: 4, itemStyle: { color: '#666666' } },
    ]);
    expect((option.legend as { data: unknown[] }).data).toEqual([
      { name: 'Running', textStyle: { color: '#111111' } },
      { name: 'Failed', textStyle: { color: '#555555' } },
      { name: 'Mystery', textStyle: { color: '#666666' } },
    ]);
  });

  it('饼图提示框：「名称 : 数量」，按文本写入（名称里的标签不会被解析）', () => {
    const option = phasePieOption([], STATUS_COLORS);
    const formatter = (option.tooltip as { formatter: Formatter }).formatter;
    const node = formatter({
      name: '<img src=x onerror=alert(1)>',
      value: 3,
      color: '#111111',
    }) as HTMLElement;
    expect(node.textContent).toBe('<img src=x onerror=alert(1)> : 3');
    expect(node.querySelector('img')).toBeNull();
    expect(node.style.color).toBe('rgb(17, 17, 17)');
  });

  it('柱图：两组柱（就绪 / 总数）、原版配色与圆角、Y 轴只出整数刻度', () => {
    const option = teamReadinessBarOption([
      { name: 'alpha', ready: 1, total: 3 },
      { name: 'beta', ready: 2, total: 2 },
    ]);
    expect((option.xAxis as { data: string[] }).data).toEqual([
      'alpha',
      'beta',
    ]);
    expect(option.xAxis).toMatchObject({ axisLabel: { fontSize: 11 } });
    expect(option.yAxis).toMatchObject({
      minInterval: 1,
      axisLabel: { fontSize: 12 },
      splitLine: { lineStyle: { type: [3, 3], opacity: 0.3 } },
    });
    expect(option.series).toMatchObject([
      {
        type: 'bar',
        name: '就绪 Workers',
        data: [1, 2],
        itemStyle: { color: '#10b981', borderRadius: [2, 2, 0, 0] },
      },
      {
        type: 'bar',
        name: '总 Workers',
        data: [3, 2],
        itemStyle: { color: '#14b8a6', borderRadius: [2, 2, 0, 0] },
      },
    ]);
  });

  it('柱图提示框：先类目名，再每个系列一行，均按文本写入', () => {
    const option = teamReadinessBarOption([]);
    const formatter = (option.tooltip as { formatter: Formatter }).formatter;
    const lines = formatter([
      {
        name: '<b>x</b>',
        seriesName: '就绪 Workers',
        value: 1,
        color: '#10b981',
      },
      {
        name: '<b>x</b>',
        seriesName: '总 Workers',
        value: 3,
        color: '#14b8a6',
      },
    ]) as HTMLElement[];
    expect(lines.map((line) => line.textContent)).toEqual([
      '<b>x</b>',
      '就绪 Workers : 1',
      '总 Workers : 3',
    ]);
    expect(lines.every((line) => line.querySelector('b') === null)).toBe(true);
  });
});

// ======================================================================
// 页面
// ======================================================================

describe('overviewSection：状态栏', () => {
  it('单根节点', () => {
    const wrapper = renderSection();
    expect(wrapper.element.tagName).toBe('DIV');
    expect(wrapper.element.className).toBe('space-y-4');
  });

  it('已连接显示「已连接」（翠绿），未连接显示「未连接」（琥珀）', async () => {
    renderSection();
    const connected = getByText('已连接');
    expect(connected.className).toContain('text-emerald-600');
    expect(queryByText('未连接')).toBeNull();

    setConnected(false);
    await nextTick();
    const disconnected = getByText('未连接');
    expect(disconnected.className).toContain('text-amber-600');
    expect(queryByText('已连接')).toBeNull();
  });

  it('有 controller 版本才显示版本徽章', async () => {
    renderSection();
    expect(queryByText('v1.4.1')).toBeNull();

    state.version.value = { controller: '1.4.1', kubeMode: false };
    await nextTick();
    expect(getByText('v1.4.1')).toBeTruthy();
  });

  it('集群状态或版本信息任一报 kubeMode 就显示「K8s 模式」', async () => {
    renderSection();
    expect(queryByText('K8s 模式')).toBeNull();

    state.clusterStatus.value = { kubeMode: true };
    await nextTick();
    expect(getByText('K8s 模式')).toBeTruthy();

    state.clusterStatus.value = { kubeMode: false };
    await nextTick();
    expect(queryByText('K8s 模式')).toBeNull();

    state.version.value = { controller: '', kubeMode: true };
    await nextTick();
    expect(getByText('K8s 模式')).toBeTruthy();
    // controller 为空串：不出版本徽章
    expect(queryByText('v')).toBeNull();
  });

  it('仓库快捷链接：无版本信息用内置地址，有则用接口返回的地址；新窗口打开', async () => {
    renderSection();
    const links = () =>
      queryAll<HTMLAnchorElement>('a[target="_blank"]').map((a) => ({
        text: norm(a.textContent),
        href: a.getAttribute('href'),
        title: a.getAttribute('title'),
        rel: a.getAttribute('rel'),
      }));
    expect(links()).toEqual([
      {
        text: 'AgentTeams',
        href: FALLBACK_AGENTTEAMS_REPO,
        title: FALLBACK_AGENTTEAMS_REPO,
        rel: 'noreferrer',
      },
      {
        text: 'Dashboard',
        href: DASHBOARD_REPOSITORY,
        title: DASHBOARD_REPOSITORY,
        rel: 'noreferrer',
      },
    ]);

    state.latestVersions.value = {
      repositories: {
        agentteams: 'https://example.com/a',
        dashboard: 'https://example.com/d',
      },
    };
    await nextTick();
    expect(links().map((l) => l.href)).toEqual([
      'https://example.com/a',
      'https://example.com/d',
    ]);
  });

  it('自动刷新读数从 15s 起，每秒减一，到 1 之后回到 15', async () => {
    vi.useFakeTimers();
    renderSection();
    expect(getByText('自动刷新 15s')).toBeTruthy();

    vi.advanceTimersByTime(1000);
    await nextTick();
    expect(getByText('自动刷新 14s')).toBeTruthy();

    vi.advanceTimersByTime(13_000);
    await nextTick();
    expect(getByText('自动刷新 1s')).toBeTruthy();

    vi.advanceTimersByTime(1000);
    await nextTick();
    expect(getByText('自动刷新 15s')).toBeTruthy();
  });

  it('卸载后停表', () => {
    vi.useFakeTimers();
    const wrapper = renderSection();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    wrapper.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('overviewSection：四张指标卡', () => {
  it('计数动画时长 800ms', () => {
    renderSection();
    expect(mocks.useCounter).toHaveBeenCalledTimes(4);
    for (const call of mocks.useCounter.mock.calls) {
      expect(call[1]).toBe(800);
    }
  });

  it('已连接：各卡显示真实数量', () => {
    state.workers.value = [
      worker('w1', 'Running', { roomID: '!w1' }),
      worker('w2', 'Ready', { roomID: '!w2' }),
      worker('w3', 'Sleeping', { roomID: '!w3' }),
    ];
    state.teams.value = [
      team('alpha', 'Active', { teamRoomID: '!t1' }),
      team('beta', 'Degraded', { teamRoomID: '!w1' }),
    ];
    state.managers.value = [manager('m1', '!m1')];
    state.boardTasks.value = [
      task('a', 'in_progress', 'p1'),
      task('b', 'assigned', 'p1'),
      task('c', 'completed', 'p1'),
    ];
    state.boardProjects.value = [project('p1', 'active')];
    renderSection();

    expect(statValue('活跃 Workers')).toBe('2');
    expect(statValue('活跃团队')).toBe('1');
    expect(statValue('进行中任务')).toBe('2');
    // 3 个 worker 房间 + 1 个团队房间（另一个与 worker 重复）+ 1 个 manager 房间
    expect(statValue('Matrix 房间')).toBe('5');
  });

  it('未连接：Workers / 团队 / 房间显示「—」，任务数仍按任务看板给', () => {
    setConnected(false);
    state.workers.value = [worker('w1', 'Running', { roomID: '!w1' })];
    state.teams.value = [team('alpha', 'Active')];
    state.boardTasks.value = [task('a', 'in_progress')];
    renderSection();

    expect(statValue('活跃 Workers')).toBe('—');
    expect(statValue('活跃团队')).toBe('—');
    expect(statValue('Matrix 房间')).toBe('—');
    expect(statValue('进行中任务')).toBe('1');
    expect(
      statCard('活跃 Workers').querySelector('p.text-2xl')?.className,
    ).toContain('text-muted-foreground');
  });

  it('任务看板加载中：进行中任务显示「—」，加载完显示数量', async () => {
    state.boardLoading.value = true;
    state.boardTasks.value = [task('a', 'assigned')];
    renderSection();
    expect(statValue('进行中任务')).toBe('—');

    state.boardLoading.value = false;
    await nextTick();
    expect(statValue('进行中任务')).toBe('1');
  });

  it('已连接但没有任何数据：数量为 0，且不渲染副信息', () => {
    renderSection();
    expect(statValue('活跃 Workers')).toBe('0');
    expect(statValue('活跃团队')).toBe('0');
    expect(statValue('进行中任务')).toBe('0');
    expect(statValue('Matrix 房间')).toBe('0');
    for (const label of [
      '活跃 Workers',
      '活跃团队',
      '进行中任务',
      'Matrix 房间',
    ]) {
      expect(statCard(label).querySelector('.mt-1 > *')).toBeNull();
    }
  });

  it('Workers 副信息：阶段条 + 运行/就绪/休眠计数；失败数大于 0 才显示', async () => {
    state.workers.value = [
      worker('w1', 'Running'),
      worker('w2', 'Running'),
      worker('w3', 'Ready'),
      worker('w4', 'Sleeping'),
    ];
    renderSection();
    const card = statCard('活跃 Workers');
    const segments = [...card.querySelectorAll<HTMLElement>('[title]')];
    expect(segments.map((s) => s.title)).toEqual([
      'Running: 2',
      'Ready: 1',
      'Sleeping: 1',
    ]);
    expect(segments.map((s) => s.style.width)).toEqual(['50%', '25%', '25%']);
    expect(getByText('运行 2').className).toContain('text-emerald-500');
    expect(getByText('就绪 1').className).toContain('text-green-500');
    expect(getByText('休眠 1').className).toContain('text-blue-500');
    expect(queryByText('失败 0')).toBeNull();

    state.workers.value = [...state.workers.value, worker('w5', 'Failed')];
    await nextTick();
    expect(getByText('失败 1').className).toContain('text-red-500');
  });

  it('Workers 列表为空数组时不渲染副信息', () => {
    state.workers.value = [];
    renderSection();
    expect(statCard('活跃 Workers').querySelector('[title]')).toBeNull();
    expect(queryByText('运行 0')).toBeNull();
  });

  it('团队副信息：活跃占比进度条 + 百分比；没有团队不显示', async () => {
    renderSection();
    expect(
      statCard('活跃团队').querySelector('[role="progressbar"]'),
    ).toBeNull();

    state.teams.value = [
      team('a', 'Active'),
      team('b', 'Active'),
      team('c', 'Pending'),
    ];
    await nextTick();
    const bar = statCard('活跃团队').querySelector('[role="progressbar"]');
    expect(bar?.getAttribute('aria-valuenow')).toBe('67');
    expect(getByText('67%')).toBeTruthy();
  });

  it('未连接时团队占比按 0 计', () => {
    setConnected(false);
    state.teams.value = [team('a', 'Active')];
    renderSection();
    expect(getByText('0%')).toBeTruthy();
  });

  it('任务副信息：完成数/总数 + 活跃项目数；没有任务不显示', async () => {
    renderSection();
    expect(queryByText('活跃项目 0')).toBeNull();

    state.boardTasks.value = [
      task('a', 'completed'),
      task('b', 'completed'),
      task('c', 'pending'),
    ];
    state.boardProjects.value = [
      project('p1', 'active'),
      project('p2', 'planning'),
      project('p3', 'completed'),
    ];
    await nextTick();
    expect(getByText('完成 2/3').className).toContain('text-emerald-500');
    expect(getByText('活跃项目 2').className).toContain('text-violet-500');
  });
});

describe('overviewSection：洞察条', () => {
  it('把页面数据原样交给洞察引擎（基础设施 null 归一成 undefined）', () => {
    state.workers.value = [worker('w1', 'Running')];
    state.teams.value = [team('alpha', 'Active')];
    state.managers.value = [manager('m1')];
    state.infrastructure.value = null;
    state.mode.value = 'k8s';
    renderSection();
    expect(mocks.computeInsights).toHaveBeenLastCalledWith(
      state.workers.value,
      state.teams.value,
      state.managers.value,
      undefined,
      true,
      'k8s',
    );
  });

  it('没有洞察时整条不渲染', () => {
    mocks.computeInsights.mockReturnValueOnce([]);
    renderSection();
    expect(queryAll('.scrollbar-none')).toHaveLength(0);
  });

  it('未连接：出现红色的「Controller 未连接」', () => {
    setConnected(false);
    renderSection();
    const badge = getByText('Controller 未连接');
    expect(badge.className).toContain('text-red-600');
    expect(closest(badge, '.scrollbar-none')).toBeTruthy();
  });

  it('按严重度配色：critical 红、warning 琥珀、info 翠绿', () => {
    mocks.computeInsights.mockReturnValueOnce([
      { id: 'a', severity: 'critical', category: 'health', message: '严重' },
      { id: 'b', severity: 'warning', category: 'capacity', message: '警告' },
      { id: 'c', severity: 'info', category: 'health', message: '健康提示' },
      { id: 'd', severity: 'info', category: 'configuration', message: '配置' },
    ]);
    renderSection();
    expect(getByText('严重').className).toContain('text-red-600');
    expect(getByText('警告').className).toContain('text-amber-600');
    expect(getByText('健康提示').className).toContain('text-emerald-600');
    expect(getByText('配置').className).toContain('text-emerald-600');
    for (const text of ['严重', '警告', '健康提示', '配置']) {
      expect(getByText(text).querySelector('svg')).not.toBeNull();
    }
  });

  it('悬停带 detail 的徽章弹出详情；没有 detail 的不弹', async () => {
    mocks.computeInsights.mockReturnValueOnce([
      {
        id: 'a',
        severity: 'critical',
        category: 'health',
        message: '有详情',
        detail: '详情文字',
      },
      { id: 'b', severity: 'info', category: 'health', message: '无详情' },
    ]);
    renderSection();

    const plain = getByText('无详情');
    plain.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    plain.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
    await settle(150);
    expect(queryAll('[role="tooltip"]')).toHaveLength(0);

    const detailed = getByText('有详情');
    detailed.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    detailed.dispatchEvent(
      new PointerEvent('pointerenter', { bubbles: false }),
    );
    await settle(150);
    const tips = queryAll('[role="tooltip"]');
    expect(tips.map((t) => norm(t.textContent))).toEqual(['详情文字']);
  });
});

describe('overviewSection：进行中的工作', () => {
  it('加载中：三条骨架', () => {
    state.boardLoading.value = true;
    renderSection();
    const loading = titledCard('进行中的工作').querySelector(
      '[role="status"][aria-label="加载中"]',
    );
    expect(loading).not.toBeNull();
    expect(loading?.children).toHaveLength(3);
    expect(queryByText('暂无进行中的项目')).toBeNull();
  });

  it('没有项目：空态文案', () => {
    renderSection();
    expect(getByText('暂无进行中的项目')).toBeTruthy();
    expect(getByText('在聊天中向团队下达目标后，项目将在此跟踪')).toBeTruthy();
  });

  it('项目行：名称 + 状态徽章 + 进度；没有任务的项目不出进度', () => {
    state.boardProjects.value = [
      project('p1', 'active', '官网改版'),
      project('p2', 'paused', '数据迁移'),
      project('p3', 'planning', '调研'),
      project('p4', 'completed', '旧项目'),
    ];
    state.boardTasks.value = [
      task('a', 'completed', 'p1'),
      task('b', 'in_progress', 'p1'),
      task('c', 'completed', 'p2'),
    ];
    renderSection();
    const rows = [
      ...titledCard('进行中的工作').querySelectorAll<HTMLElement>(
        'button.w-full',
      ),
    ];
    expect(
      rows.map((row) => norm(row.querySelector('span.truncate')?.textContent)),
    ).toEqual(['官网改版', '调研', '数据迁移', '旧项目']);
    expect(
      rows.map((row) =>
        norm(row.querySelector('[data-slot="badge"]')?.textContent),
      ),
    ).toEqual(['进行中', '规划中', '已暂停', '已完成']);

    const [first, second, third] = rows;
    expect(
      first
        ?.querySelector('[role="progressbar"]')
        ?.getAttribute('aria-valuenow'),
    ).toBe('50');
    expect(norm(first?.textContent)).toContain('1/2 任务');
    expect(second?.querySelector('[role="progressbar"]')).toBeNull();
    expect(norm(second?.textContent)).not.toContain('任务');
    expect(
      third
        ?.querySelector('[role="progressbar"]')
        ?.getAttribute('aria-valuenow'),
    ).toBe('100');
    expect(norm(third?.textContent)).toContain('1/1 任务');
  });

  it('最多显示 6 个项目', () => {
    state.boardProjects.value = Array.from({ length: 8 }, (_, i) =>
      project(`p${i}`, 'active'),
    );
    renderSection();
    expect(
      titledCard('进行中的工作').querySelectorAll('button.w-full'),
    ).toHaveLength(6);
  });

  it('点「任务看板」或任一项目行都跳到任务页', () => {
    state.boardProjects.value = [project('p1', 'active', '官网改版')];
    renderSection();

    userClick(button('任务看板'));
    expect(mocks.setHash).toHaveBeenLastCalledWith('tasks');

    mocks.setHash.mockClear();
    userClick(closest(getByText('官网改版'), 'button'));
    expect(mocks.setHash).toHaveBeenCalledTimes(1);
    expect(mocks.setHash).toHaveBeenLastCalledWith('tasks');
  });
});

describe('overviewSection：待决策卡与插件小部件', () => {
  it('挂载待决策卡', () => {
    renderSection();
    expect(queryAll('[data-testid="hitl-inbox-stub"]')).toHaveLength(1);
  });

  it('没有插件小部件时不渲染小部件区', () => {
    renderSection();
    expect(queryAll('[data-testid="plugin-widgets"]')).toHaveLength(0);
  });

  it('插件注册了小部件就渲染在总览页，位置在待决策卡之后', async () => {
    useExtensionStore.getState().add('widgets', 'plugin-a', {
      id: 'w1',
      title: 'Widget One',
      component: () => h('div', { 'data-widget': 'w1' }, 'Widget One'),
      size: 'md',
    });
    renderSection();
    await settle(0);

    const grid = queryAll('[data-testid="plugin-widgets"]');
    expect(grid).toHaveLength(1);
    expect(grid[0]?.querySelector('[data-widget="w1"]')?.textContent).toBe(
      'Widget One',
    );
    const stub = queryAll('[data-testid="hitl-inbox-stub"]')[0];
    expect(stub?.nextElementSibling).toBe(grid[0]);
  });
});

describe('overviewSection：图表', () => {
  it('未连接不显示图表区', () => {
    setConnected(false);
    state.workers.value = [worker('w1', 'Running')];
    renderSection();
    expect(queryByText('Worker 阶段分布')).toBeNull();
    expect(queryByText('团队就绪状态')).toBeNull();
    expect(mocks.echartsInit).not.toHaveBeenCalled();
  });

  it.each([
    ['没有 Worker 数据', undefined],
    ['Worker 列表为空', []],
  ])('已连接但%s：不显示图表区', (_label, list) => {
    state.workers.value = list;
    state.teams.value = [team('alpha', 'Active')];
    renderSection();
    expect(queryByText('Worker 阶段分布')).toBeNull();
    expect(queryByText('团队就绪状态')).toBeNull();
    expect(mocks.echartsInit).not.toHaveBeenCalled();
  });

  it('有 Worker 与团队：画出饼图与柱图（SVG 渲染），数据与页面一致', () => {
    state.workers.value = [
      worker('w1', 'Running'),
      worker('w2', 'Running'),
      worker('w3', 'Failed'),
    ];
    state.teams.value = [
      team('alpha', 'Active', { readyWorkers: 2, totalWorkers: 3 }),
      team('a-very-long-team-name', 'Active', {
        readyWorkers: 0,
        totalWorkers: 1,
      }),
    ];
    renderSection();

    expect(mocks.echartsInit).toHaveBeenCalledTimes(2);
    const containers = queryAll('.overview-echart');
    expect(containers).toHaveLength(2);
    expect(containers.map((el) => el.style.height)).toEqual(['220px', '220px']);
    expect(mocks.echartsInit.mock.calls.map((call) => call[0])).toEqual(
      containers,
    );
    for (const call of mocks.echartsInit.mock.calls) {
      expect(call[2]).toEqual({ renderer: 'svg' });
    }
    expect(titledCard('Worker 阶段分布').contains(containers[0] ?? null)).toBe(
      true,
    );
    expect(titledCard('团队就绪状态').contains(containers[1] ?? null)).toBe(
      true,
    );

    const pie = charts[0]?.setOption.mock.calls[0]?.[0];
    expect(
      pie.series[0].data.map((d: { name: string; value: number }) => [
        d.name,
        d.value,
      ]),
    ).toEqual([
      ['Running', 2],
      ['Failed', 1],
    ]);

    const bar = charts[1]?.setOption.mock.calls[0]?.[0];
    expect(bar.xAxis.data).toEqual(['alpha', 'a-very-lon...']);
    expect(bar.series.map((s: { data: number[] }) => s.data)).toEqual([
      [2, 0],
      [3, 1],
    ]);
  });

  it('有 Worker 但没有团队：柱图位置显示「暂无团队数据」', () => {
    state.workers.value = [worker('w1', 'Running')];
    state.teams.value = [];
    renderSection();
    expect(mocks.echartsInit).toHaveBeenCalledTimes(1);
    expect(getByText('暂无团队数据')).toBeTruthy();
    expect(queryByText('暂无 Worker 数据')).toBeNull();
    expect(
      titledCard('团队就绪状态').querySelector('.overview-echart'),
    ).toBeNull();
  });

  it('数据变化后整份重设配置', async () => {
    state.workers.value = [worker('w1', 'Running')];
    state.teams.value = [team('alpha', 'Active')];
    renderSection();
    expect(charts[0]?.setOption).toHaveBeenCalledTimes(1);

    state.workers.value = [worker('w1', 'Running'), worker('w2', 'Sleeping')];
    await nextTick();
    expect(charts[0]?.setOption).toHaveBeenCalledTimes(2);
    const [option, settings] = charts[0]?.setOption.mock.calls[1] ?? [];
    expect(settings).toEqual({ notMerge: true });
    expect(option.series[0].data.map((d: { name: string }) => d.name)).toEqual([
      'Running',
      'Sleeping',
    ]);
    // 团队没变：柱图不重设
    expect(charts[1]?.setOption).toHaveBeenCalledTimes(1);
  });

  it('容器尺寸变化时重排；卸载时销毁实例并停止观察', () => {
    state.workers.value = [worker('w1', 'Running')];
    state.teams.value = [team('alpha', 'Active')];
    const wrapper = renderSection();
    expect(resizeCallbacks).toHaveLength(2);

    resizeCallbacks[0]?.();
    expect(charts[0]?.resize).toHaveBeenCalledTimes(1);
    expect(charts[1]?.resize).not.toHaveBeenCalled();

    wrapper.unmount();
    expect(charts[0]?.dispose).toHaveBeenCalledTimes(1);
    expect(charts[1]?.dispose).toHaveBeenCalledTimes(1);
    expect(resizeDisconnects).toBe(2);
  });

  it('断开连接后图表区消失并销毁实例', async () => {
    state.workers.value = [worker('w1', 'Running')];
    state.teams.value = [team('alpha', 'Active')];
    renderSection();
    setConnected(false);
    await nextTick();
    expect(queryByText('Worker 阶段分布')).toBeNull();
    expect(charts[0]?.dispose).toHaveBeenCalledTimes(1);
    expect(charts[1]?.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('overviewSection：操作动态', () => {
  it('没有通知：空态', () => {
    renderSection();
    expect(getByText('暂无操作动态')).toBeTruthy();
    expect(getByText('执行操作后将在此显示')).toBeTruthy();
  });

  it('按时间倒序列出最近 10 条，带类型图标与相对时间', () => {
    vi.useFakeTimers();
    const now = 1_700_000_000_000;
    vi.setSystemTime(now);
    const types: Notification['type'][] = [
      'success',
      'error',
      'warning',
      'info',
    ];
    useNotificationStore.setState({
      notifications: Array.from({ length: 12 }, (_, i) =>
        notification(`n${i}`, types[i % 4] ?? 'info', now - i * 60_000 - 5000),
      ),
    });
    renderSection();

    const card = titledCard('操作动态');
    const rows = [
      ...card.querySelectorAll<HTMLElement>('.custom-scrollbar > div'),
    ];
    expect(rows).toHaveLength(10);
    expect(
      rows.map((row) => norm(row.querySelector('p.font-medium')?.textContent)),
    ).toEqual(Array.from({ length: 10 }, (_, i) => `标题-n${i}`));
    expect(norm(rows[0]?.textContent)).toContain('内容-n0');
    expect(norm(rows[0]?.querySelector('span')?.textContent)).toBe('5秒前');
    expect(norm(rows[1]?.querySelector('span')?.textContent)).toBe('1分钟前');
    expect(
      rows.slice(0, 4).map((row) => row.querySelector('svg')?.classList.value),
    ).toEqual([
      expect.stringContaining('text-emerald-500'),
      expect.stringContaining('text-red-500'),
      expect.stringContaining('text-amber-500'),
      expect.stringContaining('text-blue-500'),
    ]);
    expect(queryByText('暂无操作动态')).toBeNull();
  });
});

describe('overviewSection：基础设施健康', () => {
  const FULL: InfrastructureInfo = {
    minio: { buckets: [], endpoint: 'minio:9000', healthy: true },
    higress: {
      mode: 'external',
      healthy: true,
      gateway: { configured: true, state: 'reachable', endpoint: 'gw:8080' },
      console: {
        configured: true,
        state: 'unreachable',
        endpoint: 'console:8001',
      },
    },
    matrix: { healthy: true, homeserver: 'https://matrix.local' },
    kubernetes: { healthy: false, version: 'v1.30' },
    controller: { healthy: true, version: '1.4.1' },
  };

  it('未连接：提示先连接 Controller', () => {
    setConnected(false);
    state.infrastructure.value = FULL;
    renderSection();
    expect(getByText('连接 Controller 后查看基础设施状态')).toBeTruthy();
    expect(healthRow('Matrix')).toBeNull();
  });

  it.each([undefined, null])(
    '已连接但基础设施信息为 %s：提示未获取到',
    (value) => {
      state.infrastructure.value = value;
      renderSection();
      expect(getByText('未获取到基础设施信息')).toBeTruthy();
      expect(healthRow('Controller')).toBeNull();
    },
  );

  it('embedded 模式：MinIO / Matrix / Controller，不出 Higress 与 Kubernetes', () => {
    state.mode.value = 'embedded';
    state.infrastructure.value = FULL;
    renderSection();
    expect(healthNames()).toEqual(['MinIO', 'Matrix', 'Controller']);
  });

  it('k8s 模式：Higress 两项 / Matrix / Kubernetes / Controller，不出 MinIO', () => {
    state.mode.value = 'k8s';
    state.infrastructure.value = FULL;
    renderSection();
    expect(healthNames()).toEqual([
      'Higress Gateway',
      'Higress Console',
      'Matrix',
      'Kubernetes',
      'Controller',
    ]);
  });

  it('部署模式未知：全部都出', () => {
    state.mode.value = null;
    state.infrastructure.value = FULL;
    renderSection();
    expect(healthNames()).toEqual([
      'MinIO',
      'Higress Gateway',
      'Higress Console',
      'Matrix',
      'Kubernetes',
      'Controller',
    ]);
  });

  it('各项的健康状态、进度与详情', () => {
    state.infrastructure.value = FULL;
    renderSection();
    const read = (name: string) => {
      const row = healthRow(name);
      return {
        label: norm(row?.querySelector('[data-slot="badge"]')?.textContent),
        pct: row
          ?.querySelector('[role="progressbar"]')
          ?.getAttribute('aria-valuenow'),
        detail: norm(row?.querySelector('p')?.textContent),
      };
    };
    expect(read('MinIO')).toEqual({
      label: '健康',
      pct: '100',
      detail: 'minio:9000',
    });
    expect(read('Higress Gateway')).toEqual({
      label: '健康',
      pct: '100',
      detail: 'gw:8080',
    });
    expect(read('Higress Console')).toEqual({
      label: '异常',
      pct: '15',
      detail: 'console:8001',
    });
    expect(read('Matrix')).toEqual({
      label: '健康',
      pct: '100',
      detail: 'https://matrix.local',
    });
    expect(read('Kubernetes')).toEqual({
      label: '异常',
      pct: '15',
      detail: 'v1.30',
    });
    expect(read('Controller')).toEqual({
      label: '健康',
      pct: '100',
      detail: '1.4.1',
    });
  });

  it('缺字段的项显示「未知」且没有详情；Higress 缺失时按「异常」算（原版如此）', () => {
    state.infrastructure.value = {};
    renderSection();
    for (const name of ['MinIO', 'Matrix', 'Kubernetes', 'Controller']) {
      const row = healthRow(name);
      expect(norm(row?.querySelector('[data-slot="badge"]')?.textContent)).toBe(
        '未知',
      );
      expect(
        row
          ?.querySelector('[role="progressbar"]')
          ?.getAttribute('aria-valuenow'),
      ).toBe('0');
      expect(row?.querySelector('p')).toBeNull();
    }
    for (const name of ['Higress Gateway', 'Higress Console']) {
      expect(
        norm(
          healthRow(name)?.querySelector('[data-slot="badge"]')?.textContent,
        ),
      ).toBe('异常');
    }
  });

  it('SGLang：配置了地址才显示', async () => {
    state.infrastructure.value = {
      ...FULL,
      sglang: { endpoint: '', healthy: false },
    };
    renderSection();
    expect(healthRow('SGLang')).toBeNull();

    state.infrastructure.value = {
      ...FULL,
      sglang: { endpoint: 'http://sglang:30000', healthy: true },
    };
    await nextTick();
    const row = healthRow('SGLang');
    expect(norm(row?.querySelector('[data-slot="badge"]')?.textContent)).toBe(
      '健康',
    );
    expect(norm(row?.querySelector('p')?.textContent)).toBe(
      'http://sglang:30000',
    );
    expect(healthNames().at(-1)).toBe('SGLang');
  });
});

describe('overviewSection：快捷操作', () => {
  it.each([
    ['创建 Worker', 'workers'],
    ['创建团队', 'teams'],
    ['创建用户', 'humans'],
    ['Matrix 聊天', 'chat'],
  ])('点「%s」跳到 %s', (label, section) => {
    renderSection();
    expect(getByText('快捷操作:')).toBeTruthy();
    userClick(button(label));
    expect(mocks.setHash).toHaveBeenCalledTimes(1);
    expect(mocks.setHash).toHaveBeenCalledWith(section);
  });

  it('未连接时四个入口照常显示、可点（原版不做门控）', () => {
    setConnected(false);
    renderSection();
    for (const label of [
      '创建 Worker',
      '创建团队',
      '创建用户',
      'Matrix 聊天',
    ]) {
      expect(button(label).disabled).toBe(false);
    }
  });
});
