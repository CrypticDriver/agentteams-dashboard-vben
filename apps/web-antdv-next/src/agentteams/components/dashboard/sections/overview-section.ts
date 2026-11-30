import type { LatestVersionsResponse } from '@/hooks/use-latest-versions';
import type { BoardProject, BoardTask } from '@/hooks/use-task-board';
import type {
  ManagerResponse,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';
import type { Insight } from '@/lib/insights-engine';
import type { Notification } from '@/lib/notification-store';
import type { StatusToken } from '@/lib/status-tokens';
import type { BarSeriesOption, PieSeriesOption } from 'echarts/charts';
import type {
  GridComponentOption,
  LegendComponentOption,
  TooltipComponentOption,
} from 'echarts/components';
import type { ComposeOption } from 'echarts/core';

import type { MaybeRefOrGetter, Ref } from 'vue';

import { ref, toValue, watch } from 'vue';

import { DASHBOARD_REPOSITORY } from '@/lib/dashboard-runtime';
import { WORKER_PHASE_COLORS } from '@/lib/phase-colors';
import { PHASE_STATUS_TOKEN } from '@/lib/status-tokens';

// ============ Auto-refresh countdown ============

export function useRefreshCountdown(
  intervalMs: MaybeRefOrGetter<number>,
): Readonly<Ref<number>> {
  const countdown = ref(Math.ceil(toValue(intervalMs) / 1000));

  watch(
    () => toValue(intervalMs),
    (ms, _prev, onCleanup) => {
      let startTime = Date.now();
      countdown.value = Math.ceil(ms / 1000);
      const tick = () => {
        const elapsed = Date.now() - startTime;
        const remaining = Math.max(
          0,
          Math.ceil((toValue(intervalMs) - elapsed) / 1000),
        );
        countdown.value = remaining;
        if (remaining <= 0) {
          startTime = Date.now();
          countdown.value = Math.ceil(toValue(intervalMs) / 1000);
        }
      };
      const id = setInterval(tick, 1000);
      onCleanup(() => clearInterval(id));
    },
    { immediate: true },
  );

  return countdown;
}

// ============ Phase Breakdown Mini-Bar ============

export const PHASE_MINI_BAR_ORDER = [
  'Running',
  'Ready',
  'Sleeping',
  'Failed',
  'Pending',
  'Stopped',
  'Updating',
] as const;

export interface PhaseMiniBarSegment {
  color: string;
  count: number;
  pct: number;
  phase: string;
}

export function countPhases(
  workers: readonly { phase: string }[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  workers.forEach((w) => {
    counts[w.phase] = (counts[w.phase] || 0) + 1;
  });
  return counts;
}

export function phaseMiniBarSegments(
  workers: readonly { phase: string }[],
): PhaseMiniBarSegment[] {
  const phases = countPhases(workers);
  const total = workers.length || 1;
  const segments: PhaseMiniBarSegment[] = [];
  for (const phase of PHASE_MINI_BAR_ORDER) {
    const count = phases[phase] || 0;
    if (count === 0) continue;
    segments.push({
      phase,
      count,
      pct: (count / total) * 100,
      color: WORKER_PHASE_COLORS[phase] || '#6b7280',
    });
  }
  return segments;
}

// ============ Activity Feed Item ============

export function formatActivityTime(timestamp: number, now: number): string {
  const diff = now - timestamp;
  if (diff < 60_000) return `${Math.floor(diff / 1000)}秒前`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}小时前`;
  return `${Math.floor(diff / 86_400_000)}天前`;
}

/** Activity feed: last 10 notifications sorted by timestamp descending. */
export function recentActivity(
  notifications: readonly Notification[],
): Notification[] {
  return [...notifications]
    .toSorted((a, b) => b.timestamp - a.timestamp)
    .slice(0, 10);
}

// ============ Infrastructure Health Card ============

export interface HealthCardState {
  badgeClass: string;
  iconClass: string;
  label: string;
  pct: number;
}

export function healthCardState(
  healthy: boolean | null | undefined,
): HealthCardState {
  const isHealthy = healthy === true;
  const isUnknown = healthy === undefined || healthy === null;
  if (isHealthy) {
    return {
      pct: 100,
      label: '健康',
      iconClass: 'text-emerald-500',
      badgeClass:
        'border-emerald-500/30 text-emerald-600 dark:text-emerald-400',
    };
  }
  if (isUnknown) {
    return {
      pct: 0,
      label: '未知',
      iconClass: 'text-gray-400',
      badgeClass: 'border-gray-400/30 text-gray-500',
    };
  }
  return {
    pct: 15,
    label: '异常',
    iconClass: 'text-red-500',
    badgeClass: 'border-red-500/30 text-red-600 dark:text-red-400',
  };
}

// ----- Repo quick links (top status bar) -----

export const FALLBACK_AGENTTEAMS_REPO =
  'https://github.com/agentscope-ai/AgentTeams';

export function repoLinks(
  latestVersions: LatestVersionsResponse | undefined,
): { href: string; name: string }[] {
  return [
    {
      name: 'AgentTeams',
      href: latestVersions?.repositories.agentteams ?? FALLBACK_AGENTTEAMS_REPO,
    },
    {
      name: 'Dashboard',
      href: latestVersions?.repositories.dashboard ?? DASHBOARD_REPOSITORY,
    },
  ];
}

// ----- Active work panel (project-centric team view) -----

export const PROJECT_STATUS_META: Record<
  BoardProject['status'],
  { className: string; label: string }
> = {
  planning: {
    label: '规划中',
    className: 'border-slate-500/30 text-slate-500',
  },
  active: {
    label: '进行中',
    className: 'border-violet-500/30 text-violet-600 dark:text-violet-400',
  },
  paused: {
    label: '已暂停',
    className: 'border-amber-500/30 text-amber-600 dark:text-amber-400',
  },
  completed: {
    label: '已完成',
    className: 'border-emerald-500/30 text-emerald-600 dark:text-emerald-400',
  },
  unknown: { label: '未知', className: 'border-border text-muted-foreground' },
};

export interface ActiveWorkRow {
  meta: { className: string; label: string };
  pct: number;
  project: BoardProject;
  stat: { done: number; total: number };
}

/** Per-project progress: completed vs total tasks, newest / active first. */
export function activeWorkRows(
  projects: readonly BoardProject[],
  tasks: readonly BoardTask[],
): ActiveWorkRow[] {
  const tasksByProject = new Map<string, { done: number; total: number }>();
  for (const t of tasks) {
    if (!t.projectId) continue;
    const stat = tasksByProject.get(t.projectId) ?? { done: 0, total: 0 };
    stat.total += 1;
    if (t.status === 'completed') stat.done += 1;
    tasksByProject.set(t.projectId, stat);
  }
  const rank: Record<BoardProject['status'], number> = {
    active: 0,
    planning: 1,
    paused: 2,
    unknown: 3,
    completed: 4,
  };
  return projects
    .map((p) => ({
      project: p,
      stat: tasksByProject.get(p.runId) ?? { done: 0, total: 0 },
    }))
    .toSorted((a, b) => rank[a.project.status] - rank[b.project.status])
    .slice(0, 6)
    .map(({ project, stat }) => ({
      project,
      stat,
      meta: PROJECT_STATUS_META[project.status] ?? PROJECT_STATUS_META.unknown,
      pct: stat.total > 0 ? Math.round((stat.done / stat.total) * 100) : 0,
    }));
}

// ============ Main section: computed values ============

export interface TaskBoardStats {
  activeProjects: number;
  completedTasks: number;
  runningTasks: number;
  totalTasks: number;
}

export function taskBoardStats(
  tasks: readonly BoardTask[],
  projects: readonly BoardProject[],
): TaskBoardStats {
  return {
    runningTasks: tasks.filter(
      (t) => t.status === 'in_progress' || t.status === 'assigned',
    ).length,
    completedTasks: tasks.filter((t) => t.status === 'completed').length,
    totalTasks: tasks.length,
    activeProjects: projects.filter(
      (p) => p.status === 'active' || p.status === 'planning',
    ).length,
  };
}

export function countActiveWorkers(
  workers: readonly { phase: string }[] | undefined,
  isConnected: boolean,
): null | number {
  return isConnected
    ? (workers?.filter((w) => w.phase === 'Running' || w.phase === 'Ready')
        .length ?? 0)
    : null;
}

export interface PhaseBreakdown {
  Failed: number;
  Ready: number;
  Running: number;
  Sleeping: number;
}

export function phaseBreakdown(
  workers: readonly { phase: string }[] | undefined,
): PhaseBreakdown {
  if (!workers) return { Running: 0, Ready: 0, Sleeping: 0, Failed: 0 };
  return {
    Running: workers.filter((w) => w.phase === 'Running').length,
    Ready: workers.filter((w) => w.phase === 'Ready').length,
    Sleeping: workers.filter((w) => w.phase === 'Sleeping').length,
    Failed: workers.filter((w) => w.phase === 'Failed').length,
  };
}

export function countActiveTeams(
  teams: readonly { phase: string }[] | undefined,
  isConnected: boolean,
): null | number {
  return isConnected
    ? (teams?.filter((t) => t.phase === 'Active').length ?? 0)
    : null;
}

export function teamReadinessPct(
  activeTeams: null | number,
  totalTeams: number,
): number {
  return totalTeams > 0
    ? Math.round(((activeTeams ?? 0) / totalTeams) * 100)
    : 0;
}

export function countMatrixRooms(
  workers: readonly Pick<WorkerResponse, 'roomID'>[] | undefined,
  teams: readonly Pick<TeamResponse, 'teamRoomID'>[] | undefined,
  managers: readonly Pick<ManagerResponse, 'roomID'>[] | undefined,
  isConnected: boolean,
): null | number {
  return isConnected
    ? new Set([
        ...(workers?.map((w) => w.roomID).filter(Boolean) ?? []),
        ...(teams?.map((t) => t.teamRoomID).filter(Boolean) ?? []),
        ...(managers?.map((m) => m.roomID).filter(Boolean) ?? []),
      ]).size
    : null;
}

export interface PhaseDatum {
  name: string;
  value: number;
}

/** Worker Phase Distribution for PieChart. */
export function phaseData(
  workers: readonly { phase: string }[] | undefined,
): PhaseDatum[] {
  if (!workers) return [];
  return Object.entries(countPhases(workers)).map(([name, value]) => ({
    name,
    value,
  }));
}

export interface TeamReadinessDatum {
  name: string;
  ready: number;
  total: number;
}

/** Team Readiness for BarChart. */
export function teamReadinessData(
  teams:
    | readonly Pick<TeamResponse, 'name' | 'readyWorkers' | 'totalWorkers'>[]
    | undefined,
): TeamReadinessDatum[] {
  if (!teams) return [];
  return teams.map((t) => {
    const name = t.name || '';
    return {
      name: name.length > 10 ? `${name.slice(0, 10)}...` : name,
      ready: t.readyWorkers ?? 0,
      total: t.totalWorkers ?? 0,
    };
  });
}

// ============ Insights Bar ============

export type InsightIconKind = 'critical' | 'health' | 'info' | 'warning';

export function insightIconKind(
  insight: Pick<Insight, 'category' | 'severity'>,
): InsightIconKind {
  if (insight.severity === 'critical') return 'critical';
  if (insight.severity === 'warning') return 'warning';
  return insight.category === 'health' ? 'health' : 'info';
}

export function insightColorClass(insight: Pick<Insight, 'severity'>): string {
  if (insight.severity === 'critical') {
    return 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20';
  }
  if (insight.severity === 'warning') {
    return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20';
  }
  return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20';
}

// ============ Charts（原版 recharts → echarts 配置） ============

export type OverviewChartOption = ComposeOption<
  | BarSeriesOption
  | GridComponentOption
  | LegendComponentOption
  | PieSeriesOption
  | TooltipComponentOption
>;

export const CHART_HEIGHT = 220;

export const READY_WORKERS_COLOR = '#10b981';
export const TOTAL_WORKERS_COLOR = '#14b8a6';

/** recharts 的坐标轴 / 网格 / 提示框默认色，原版没有覆盖。 */
const AXIS_COLOR = '#666';
const GRID_COLOR = '#ccc';

// recharts 的图例固定占底部一行（约 24px），绘图区上下各留 5px。
const LEGEND_HEIGHT = 24;
const CHART_MARGIN = 5;

/** recharts 默认提示框：白底、1px #ccc 边框、10px 内边距，条目按系列色着色。 */
const TOOLTIP_BOX = {
  backgroundColor: '#fff',
  borderColor: GRID_COLOR,
  borderWidth: 1,
  padding: 10,
  confine: true,
  extraCssText: 'box-shadow:none;border-radius:0;white-space:nowrap;',
} as const;

const LEGEND_BOX = {
  bottom: 0,
  left: 'center',
  icon: 'rect',
  itemWidth: 14,
  itemHeight: 10,
  // recharts 的图例只是说明，点了不会隐藏系列。
  selectedMode: false,
} as const;

// 用 DOM 节点而不是 HTML 字符串：Worker / 团队名来自后端，不能进 innerHTML。
function tooltipLine(text: string, color?: string): HTMLElement {
  const line = document.createElement('div');
  line.textContent = text;
  line.style.padding = '4px 0';
  if (color) line.style.color = color;
  return line;
}

export function phaseColor(
  phase: string,
  statusColors: Readonly<Record<StatusToken, string>>,
): string {
  return statusColors[PHASE_STATUS_TOKEN[phase] ?? 'info'];
}

export function phasePieOption(
  data: readonly PhaseDatum[],
  statusColors: Readonly<Record<StatusToken, string>>,
): OverviewChartOption {
  const colored = data.map((entry) => ({
    ...entry,
    color: phaseColor(entry.name, statusColors),
  }));
  const plotHeight = CHART_HEIGHT - CHART_MARGIN * 2 - LEGEND_HEIGHT;
  return {
    tooltip: {
      ...TOOLTIP_BOX,
      trigger: 'item',
      formatter: (params) => {
        const item = Array.isArray(params) ? params[0] : params;
        if (!item) return '';
        return tooltipLine(
          `${item.name} : ${String(item.value)}`,
          typeof item.color === 'string' ? item.color : undefined,
        );
      },
    },
    legend: {
      ...LEGEND_BOX,
      data: colored.map((entry) => ({
        name: entry.name,
        textStyle: { color: entry.color },
      })),
    },
    series: [
      {
        type: 'pie',
        center: ['50%', CHART_MARGIN + plotHeight / 2],
        radius: [50, 80],
        padAngle: 3,
        // recharts 从 3 点钟方向起、逆时针排布。
        startAngle: 0,
        clockwise: false,
        itemStyle: { borderColor: '#fff', borderWidth: 1 },
        label: { show: true, formatter: '{b}: {c}', color: 'inherit' },
        labelLine: { show: true },
        emphasis: { scale: false },
        data: colored.map((entry) => ({
          name: entry.name,
          value: entry.value,
          itemStyle: { color: entry.color },
        })),
      },
    ],
  };
}

export function teamReadinessBarOption(
  data: readonly TeamReadinessDatum[],
): OverviewChartOption {
  const gridLine = {
    show: true,
    lineStyle: { color: GRID_COLOR, type: [3, 3], opacity: 0.3 },
  };
  const bar = (
    name: string,
    color: string,
    values: number[],
  ): BarSeriesOption => ({
    type: 'bar',
    name,
    data: values,
    itemStyle: { color, borderRadius: [2, 2, 0, 0] },
    barGap: '5%',
    barCategoryGap: '10%',
    emphasis: { disabled: true },
  });
  return {
    tooltip: {
      ...TOOLTIP_BOX,
      trigger: 'axis',
      axisPointer: {
        type: 'shadow',
        shadowStyle: { color: GRID_COLOR, opacity: 0.5 },
      },
      formatter: (params) => {
        const items = Array.isArray(params) ? params : [params];
        const lines = [tooltipLine(items[0]?.name ?? '')];
        for (const item of items) {
          lines.push(
            tooltipLine(
              `${item.seriesName ?? ''} : ${String(item.value)}`,
              typeof item.color === 'string' ? item.color : undefined,
            ),
          );
        }
        return lines;
      },
    },
    legend: {
      ...LEGEND_BOX,
      data: [
        { name: '就绪 Workers', textStyle: { color: READY_WORKERS_COLOR } },
        { name: '总 Workers', textStyle: { color: TOTAL_WORKERS_COLOR } },
      ],
    },
    // recharts 默认：Y 轴宽 60、X 轴高 30、四周各留 5。
    grid: {
      left: 60 + CHART_MARGIN,
      right: CHART_MARGIN,
      top: CHART_MARGIN,
      bottom: CHART_MARGIN + LEGEND_HEIGHT + 30,
    },
    xAxis: {
      type: 'category',
      data: data.map((d) => d.name),
      axisLine: { lineStyle: { color: AXIS_COLOR } },
      axisTick: { alignWithLabel: true, lineStyle: { color: AXIS_COLOR } },
      axisLabel: { fontSize: 11, color: AXIS_COLOR },
      splitLine: gridLine,
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      axisLine: { show: true, lineStyle: { color: AXIS_COLOR } },
      axisTick: { show: true, lineStyle: { color: AXIS_COLOR } },
      axisLabel: { fontSize: 12, color: AXIS_COLOR },
      splitLine: gridLine,
    },
    series: [
      bar(
        '就绪 Workers',
        READY_WORKERS_COLOR,
        data.map((d) => d.ready),
      ),
      bar(
        '总 Workers',
        TOTAL_WORKERS_COLOR,
        data.map((d) => d.total),
      ),
    ],
  };
}
