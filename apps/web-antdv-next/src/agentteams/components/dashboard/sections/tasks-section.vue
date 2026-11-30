<script setup lang="ts">
import type { BoardTask, TaskStatus } from '@/hooks/use-task-board';

import type { ProjectSort, TaskStatusColumn, ViewMode } from './tasks-section';

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import SectionEmptyState from '@/components/dashboard/section-empty-state.vue';
import SectionHeader from '@/components/dashboard/section-header.vue';
import { useActiveSection } from '@/components/dashboard/use-active-section';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { currentHashParams, getHash, onHashChange } from '@/core/router-bridge';
import { useShallow } from '@/core/zstore';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useProjectRoomTimestamps } from '@/hooks/use-project-room-ts';
import { useApiTaskBoard } from '@/hooks/use-projects';
import {
  useLogTaskBoardScan,
  useMergedTaskBoard,
} from '@/hooks/use-task-board';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useMatrixStore } from '@/lib/matrix-store';
import { openChatRoom } from '@/lib/open-chat-room';
import { useTaskStore } from '@/lib/task-store';
import { usePersistentState } from '@/lib/use-persistent-state';
import {
  Database,
  FolderTree,
  Layers,
  ListTodo,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
} from '@lucide/vue';

// Project governance panel (pause / resume / replan / cancel / artifacts /
// timeline) — defined in the (now-merged) projects section; only the panel
// crosses the module boundary.
import WorkflowDetail from './projects/workflow-detail.vue';
import { isStaleProjectSelection } from './task-selectors';
import {
  findManagerByMatrixId,
  findWorkerByName,
  isProjectIdOrNone,
  isTasksViewMode,
  TASK_STATUS_COLUMNS,
  TASKS_PROJECT_KEY,
  TASKS_VIEW_KEY,
} from './tasks-section';
import ProjectCard from './tasks-section-project-card.vue';
import ProjectDagView from './tasks-section-project-dag-view.vue';
import ProjectPlanPreview from './tasks-section-project-plan-preview.vue';
import ProjectStatusBadge from './tasks-section-project-status-badge.vue';
import TaskCard from './tasks-section-task-card.vue';
import TaskDetailSheet from './tasks-section-task-detail-sheet.vue';

const VIEW_MODES = ['kanban', 'projects'] as const;

const { setActiveSection } = useActiveSection();
const matrixLoggedIn = useMatrixStore((s) => s.isLoggedIn);
const clearTasks = useTaskStore((s) => s.clearTasks);

// D5 双轨：主源 = Controller projects/workflow API（standardized），
// 降级 = MinIO 直读看板（API 未部署/Controller 故障时 fallback）。
// Matrix 实时事件（useTaskStore）作为叠加层两轨共享。
const apiBoard = useApiTaskBoard();
const minioBoard = useMergedTaskBoard({
  refetchInterval: 8000,
  enabled: apiBoard.degraded,
});
const primaryTasks = computed(() =>
  apiBoard.degraded.value ? minioBoard.tasks.value : apiBoard.tasks.value,
);
const boardProjects = computed(() =>
  apiBoard.degraded.value ? minioBoard.projects.value : apiBoard.projects.value,
);
const boardLoading = computed(() =>
  apiBoard.degraded.value
    ? minioBoard.isLoading.value
    : apiBoard.isLoading.value,
);
function boardRefetch() {
  if (apiBoard.degraded.value) minioBoard.refetch();
  else apiBoard.refetch();
}
useLogTaskBoardScan(
  minioBoard.matchedPrefixes,
  minioBoard.scannedKeys,
  minioBoard.bucket,
  minioBoard.error,
);

// Live Matrix workflow events fill in runIds the board doesn't know about
// and refresh statuses. Subscribed reactively (not getState snapshot) so
// live updates re-merge into the board.
const live = useTaskStore(useShallow((s) => s.tasks));
const boardTasks = computed(() => {
  const byId = new Map<string, BoardTask>();
  for (const t of primaryTasks.value) byId.set(t.runId, t);
  for (const [, e] of Object.entries(live.value)) {
    const existing = byId.get(e.runId);
    const liveTask: BoardTask = {
      runId: e.runId,
      title: e.title,
      status: e.status as TaskStatus,
      assignedTo: e.senderMatrixUserId,
      roomId: e.roomId,
      projectId: existing?.projectId,
      dependsOn: existing?.dependsOn ?? [],
      createdAt: e.createdAt,
      completedAt: existing?.completedAt,
      outcome: existing?.outcome ?? null,
      spec: existing?.spec,
      source: 'matrix-live',
    };
    byId.set(
      e.runId,
      existing ? { ...existing, status: liveTask.status } : liveTask,
    );
  }
  return [...byId.values()].toSorted((a, b) => b.createdAt - a.createdAt);
});

const { data: managers } = useManagers();
const { data: workers } = useWorkers();

// View + project selection survive section switches and refreshes
// (a deep link consumed on mount wins over the stored preference).
const [view, setView] = usePersistentState<ViewMode>(
  TASKS_VIEW_KEY,
  'kanban',
  isTasksViewMode,
);
const search = ref('');
const selectedTaskId = ref<null | string>(null);
const selectedTask = computed(
  () =>
    boardTasks.value.find((task) => task.runId === selectedTaskId.value) ??
    null,
);
const [selectedProjectId, setSelectedProjectId] = usePersistentState<
  null | string
>(TASKS_PROJECT_KEY, null, isProjectIdOrNone);
const reloadKey = ref(0);

// 项目视图左栏排序（9/16 装验反馈第 2/3/4 轮：左栏项目要能按时间排序）。
// 9/16 真机 E2E 定位：独立 ProjectsSection 已并入任务看板（nav-items 注释
// 「项目视图已并入任务看板」），修复必须落在本视图——与插件 WorkflowBoard
// 同款语义（时间新→旧 默认）。
const projSort = ref<ProjectSort>('time_desc');
// 9/17 装验第 7 轮：controller projectSummary 无时间戳（源码实锤：struct
// 仅 6 字段）且 proj-<uuid> 无内嵌日期 → 时间排序对 API 项目无数据可用，
// 静默退化为名称序。兜底第三源 = 项目房间最后一条消息 ts（与插件
// projectActivityTs 同款语义，60s 缓存，limit 1）；名称排序时零请求。
const roomTs = useProjectRoomTimestamps(
  boardProjects,
  () => projSort.value !== 'name',
);
const sortedProjects = computed(() => {
  const list = [...boardProjects.value];
  list.sort((a, b) => {
    if (projSort.value === 'name') {
      return a.name.localeCompare(b.name, 'en');
    }
    const ta = (a.completedAt ?? a.createdAt) || roomTs.value.get(a.runId) || 0;
    const tb = (b.completedAt ?? b.createdAt) || roomTs.value.get(b.runId) || 0;
    // 无时间戳的条目垫底（与 projects-section/artifacts-section 同款语义）
    if (!ta && !tb) return a.name.localeCompare(b.name, 'en');
    if (!ta) return 1;
    if (!tb) return -1;
    return projSort.value === 'time_desc' ? tb - ta : ta - tb;
  });
  return list;
});

// 深链消费（方案 v3 C-2）：命令面板命中任务/项目后写的是
// `#workbench/tasks?project=<runId>`；导航只走 hash（C-1 定的单一路径），
// 所以参数得在本视图读回选中态。除了挂载，还听 hashchange：否则从面板
// 第两次点不同项目只会改地址、不切项目。只在当前 hash 就是看板路径时
// 应用，避开别的路径上残留的查询参数。
function applyProjectParam() {
  const path = getHash().replace(/^#/, '').split('?')[0];
  if (path !== 'workbench/tasks') return;
  const projectId = currentHashParams()?.get('project');
  if (!projectId) return;
  setView('projects');
  setSelectedProjectId(projectId);
}

let offHashChange: (() => void) | undefined;

onMounted(() => {
  // Atomically consume the pending project deep-link (HITL inbox card). The
  // task board now owns the project view, so a deep link targets a project in
  // this section rather than the removed standalone projects section. Any
  // pending key only fires on the first mount of TasksSection.
  const pendingProjectKey = useHitlInboxStore
    .getState()
    .takePendingProjectKey();
  if (pendingProjectKey?.id) {
    setView('projects');
    setSelectedProjectId(pendingProjectKey.id);
  }

  applyProjectParam();
  offHashChange = onHashChange(applyProjectParam);
});

onBeforeUnmount(() => {
  offHashChange?.();
});

function handleReload() {
  clearTasks.value();
  reloadKey.value += 1;
  boardRefetch();
}

// Auto-select the first project: derive the effective selection instead of
// syncing state in a watcher, so the first project shows until the user
// picks one explicitly.
const effectiveProjectId = computed(
  () => selectedProjectId.value ?? boardProjects.value[0]?.runId ?? null,
);

// 恢复的选中项目若已不在看板（项目被删/改名），清除持久化值——否则每次
// 刷新都会闪现第一个项目再兜底，脏 id 还会被反复重新持久化。等 board 有
// 数据再判定（加载中 projects 为空，不误清合法存储值；见
// task-selectors.isStaleProjectSelection）。
watch(
  [selectedProjectId, boardProjects],
  ([selected, projects]) => {
    if (
      isStaleProjectSelection(
        selected,
        projects.map((p) => p.runId),
      )
    ) {
      setSelectedProjectId(null);
    }
  },
  { immediate: true },
);

// ---- Filters ----
const filteredTasks = computed(() => {
  if (!search.value) return boardTasks.value;
  const q = search.value.toLowerCase();
  return boardTasks.value.filter((t) => {
    if (t.title.toLowerCase().includes(q)) return true;
    if (t.runId.toLowerCase().includes(q)) return true;
    if (t.assignedTo.toLowerCase().includes(q)) return true;
    if (t.projectId?.toLowerCase().includes(q)) return true;
    return false;
  });
});

function tasksForProject(projectId: string): BoardTask[] {
  return filteredTasks.value.filter((t) => t.projectId === projectId);
}

// Group by status for the kanban view
const tasksByStatus = computed(() => {
  const map = new Map<TaskStatus, BoardTask[]>(
    TASK_STATUS_COLUMNS.map((c) => [c.key, [] as BoardTask[]]),
  );
  for (const t of filteredTasks.value) {
    const list = map.get(t.status) ?? map.get('unknown');
    list?.push(t);
  }
  return map;
});

const counts = computed(() => {
  let running = 0;
  let completed = 0;
  let failed = 0;
  let blocked = 0;
  let revision = 0;
  for (const t of boardTasks.value) {
    switch (t.status) {
      case 'assigned':
      case 'in_progress': {
        running++;
        break;
      }
      case 'blocked': {
        blocked++;
        break;
      }
      case 'completed': {
        completed++;
        break;
      }
      case 'failed': {
        failed++;
        break;
      }
      case 'revision': {
        revision++;
        break;
      }
      default: {
        break;
      }
    }
  }
  return {
    running,
    completed,
    failed,
    blocked,
    revision,
    total: boardTasks.value.length,
  };
});

const summaryItems = computed(() => [
  { label: '进行中', count: counts.value.running, color: 'text-foreground' },
  { label: '已完成', count: counts.value.completed, color: 'text-foreground' },
  { label: '需修订', count: counts.value.revision, color: 'text-foreground' },
  { label: '阻塞', count: counts.value.blocked, color: 'text-foreground' },
  { label: '失败', count: counts.value.failed, color: 'text-foreground' },
]);

const selectedProject = computed(() =>
  boardProjects.value.find((p) => p.runId === effectiveProjectId.value),
);

const minioFailed = computed(
  () => apiBoard.degraded.value && !!minioBoard.error.value,
);
const emptyTitle = computed(() => {
  if (boardLoading.value) return '正在加载任务…';
  if (minioFailed.value) return '暂时无法读取任务';
  return search.value ? '未找到匹配任务' : '暂无任务';
});
const emptyDescription = computed(() => {
  if (minioFailed.value) return '请刷新重试。';
  return search.value
    ? '试试其他关键词。'
    : '与助手创建任务后，可以在这里跟进执行进度。';
});

const kanbanGroups = computed(() => {
  const groups: Array<{ keys: TaskStatus[]; layout: string; title: string }> = [
    {
      title: '任务流程',
      keys: ['pending', 'assigned', 'in_progress', 'submitted', 'completed'],
      layout: 'grid-cols-1 md:grid-cols-3 xl:grid-cols-5',
    },
    {
      title: '需要关注',
      keys: [
        'blocked',
        'revision',
        'failed',
        ...(tasksByStatus.value.get('unknown')?.length
          ? (['unknown'] as const)
          : []),
      ],
      layout: 'grid-cols-1 md:grid-cols-3',
    },
  ];
  return groups.map((group) => ({
    title: group.title,
    layout: group.layout,
    columns: group.keys.flatMap((key) => {
      const col = TASK_STATUS_COLUMNS.find((c) => c.key === key);
      return col ? [{ col, list: tasksByStatus.value.get(col.key) ?? [] }] : [];
    }),
  }));
});

function dotClass(col: TaskStatusColumn, count: number): string {
  return `size-2 shrink-0 rounded-full bg-current ${col.color.split(' ')[0]} ${col.key === 'in_progress' && count > 0 ? 'motion-safe:animate-pulse' : ''}`;
}

function managerNameOf(task: BoardTask): string | undefined {
  return findManagerByMatrixId(managers.value ?? [], task.assignedTo);
}

function workerTeamOf(task: BoardTask): string | undefined {
  return findWorkerByName(workers.value ?? [], task.assignedTo)?.team;
}

const selectedTaskTeamId = computed(
  () =>
    boardProjects.value.find(
      (project) => project.runId === selectedTask.value?.projectId,
    )?.teamId,
);

function handleOpenProject() {
  const projectId = selectedTask.value?.projectId;
  if (projectId) {
    setSelectedProjectId(projectId);
    setView('projects');
    selectedTaskId.value = null;
  }
}
</script>

<template>
  <div class="space-y-4">
    <SectionHeader title="任务看板">
      <template #actions>
        <div class="flex items-center gap-2">
          <div class="flex items-center gap-1">
            <Button
              v-for="v in VIEW_MODES"
              :key="v"
              :variant="view === v ? 'default' : 'outline'"
              size="sm"
              @click="setView(v)"
            >
              <template v-if="v === 'kanban'">
                <Layers class="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                看板
              </template>
              <template v-else>
                <FolderTree class="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                项目
              </template>
            </Button>
          </div>
          <Button
            variant="outline"
            size="sm"
            :disabled="boardLoading"
            :title="
              apiBoard.degraded.value
                ? '清空 Matrix 缓存并重新拉取 MinIO 任务'
                : '清空 Matrix 实时叠加并重新拉取 Controller 项目 API'
            "
            @click="handleReload"
          >
            <RefreshCw
              :class="`h-3.5 w-3.5 mr-1 ${boardLoading ? 'animate-spin' : ''}`"
              aria-hidden="true"
            />
            刷新
          </Button>
        </div>
      </template>
    </SectionHeader>

    <!-- Compact task summary -->
    <div
      aria-label="任务状态汇总"
      class="flex items-center gap-5 overflow-x-auto rounded-lg border border-border px-4 py-2 text-sm"
    >
      <div
        v-for="s in summaryItems"
        :key="s.label"
        class="flex shrink-0 items-center gap-2"
      >
        <span class="text-muted-foreground">{{ s.label }}</span>
        <span :class="`font-mono font-semibold ${s.color}`">{{ s.count }}</span>
      </div>
    </div>

    <!-- Diagnostic banner (MinIO fallback only — the API primary source
         reports its own degraded state via the projects section). -->
    <Card
      v-if="
        apiBoard.degraded.value &&
        minioBoard.bucket.value &&
        minioBoard.scannedKeys.value.length === 0 &&
        !minioBoard.isLoading.value
      "
      class="glass-card border-amber-500/30 bg-amber-500/5"
    >
      <CardContent class="p-3 flex items-start gap-2 text-xs">
        <Database
          class="h-3.5 w-3.5 text-amber-500 mt-0.5 shrink-0"
          aria-hidden="true"
        />
        <div class="space-y-1">
          <p class="font-medium text-amber-700 dark:text-amber-400">
            MinIO 暂未发现任务数据（Controller API 已降级）
          </p>
          <p class="text-muted-foreground">
            Bucket <code class="font-mono">{{ minioBoard.bucket.value }}</code>
            · 扫描路径
            <code class="font-mono">
              {{
                'shared/tasks/, shared/projects/, agents/*/task-history.json'
              }}
            </code>
            <template v-if="minioBoard.matchedPrefixes.value.length > 0">
              · 匹配:
              <code class="font-mono">{{
                minioBoard.matchedPrefixes.value.join(', ')
              }}</code>
            </template>
          </p>
          <!-- eslint-disable vue/html-closing-bracket-newline -- 行内 code 两侧不能有空白，oxfmt 只能把闭合括号折到下一行 -->
          <p class="text-muted-foreground/70">
            数据完全来自 Matrix 房间实时消息:Manager 在 Worker/Project
            房间内的<code class="font-mono mx-1">agentteams.workflow</code
            >结构体会在实时列出现;MinIO 同步后将在持久列出现。
          </p>
          <!-- eslint-enable vue/html-closing-bracket-newline -->
        </div>
      </CardContent>
    </Card>

    <!-- Search -->
    <div class="relative max-w-md">
      <Search
        class="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        v-model:value="search"
        placeholder="搜索任务标题 / Run ID / 负责人 / 项目 ID..."
        class="pl-9"
      />
    </div>

    <!-- One quiet empty state instead of eight oversized empty columns. -->
    <div
      v-if="view === 'kanban' && filteredTasks.length === 0"
      class="rounded-xl border border-border bg-muted/10"
    >
      <SectionEmptyState :title="emptyTitle" :description="emptyDescription" />
    </div>

    <!-- Neutral columns; state color is limited to the header indicator. -->
    <div v-if="view === 'kanban' && filteredTasks.length > 0" class="space-y-5">
      <section
        v-for="group in kanbanGroups"
        :key="group.title"
        class="space-y-3"
        :aria-label="group.title"
      >
        <h3 class="text-sm font-medium text-muted-foreground">
          {{ group.title }}
        </h3>
        <div :class="`grid items-start gap-4 ${group.layout}`">
          <div
            v-for="{ col, list } in group.columns"
            :key="col.key"
            class="flex h-[360px] min-w-0 flex-col gap-3 overflow-hidden rounded-xl border border-border bg-muted/10 p-3"
          >
            <div
              :class="`-mx-3 -mt-3 flex items-center gap-2 border-b px-3 py-3 ${col.color}`"
            >
              <span
                aria-hidden="true"
                :class="dotClass(col, list.length)"
              ></span>
              <p class="text-xs font-semibold">{{ col.label }}</p>
              <span
                class="ml-auto rounded-md bg-background px-1.5 py-0.5 font-mono text-xs text-muted-foreground"
              >
                {{ list.length }}
              </span>
            </div>
            <div
              class="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain custom-scrollbar"
            >
              <p
                v-if="list.length === 0"
                class="py-4 text-center text-xs text-muted-foreground/70"
              >
                暂无任务
              </p>
              <!-- 原版 AnimatePresence(initial=false)+motion.div：进场
                   opacity 0/y 6 → 1/0，退场 opacity 0/scale .95，0.15s。 -->
              <TransitionGroup name="tasks-section-card">
                <div v-for="t in list" :key="t.runId">
                  <TaskCard
                    :task="t"
                    :manager-name="managerNameOf(t)"
                    :worker-team="workerTeamOf(t)"
                    :highlight-project-id="effectiveProjectId ?? undefined"
                    :selected="selectedTaskId === t.runId"
                    :show-status="false"
                    :on-click="() => (selectedTaskId = t.runId)"
                  />
                </div>
              </TransitionGroup>
            </div>
          </div>
        </div>
      </section>
    </div>

    <TaskDetailSheet
      :task="selectedTask"
      :team-id="selectedTaskTeamId"
      @close="selectedTaskId = null"
      @open-project="handleOpenProject"
    />

    <!-- View: Projects (cards + selected project plan)
         9/17 装验反馈 G4：row 容器固定撑满剩余屏高（round-4 同 220px
         顶部偏移常量）——双栏各自内部滚动，滚到底不再带着整页往下滚
         （overscroll-contain 双保险）。
         9/17 验收第六轮：补 lg:grid-rows-[minmax(0,1fr)]——只给容器固定
         高度时隐式行仍是 auto 轨道，子元素 h-full 百分比对 auto 轨道
         解析失败（退化为内容高度），右栏 scroller 因此没有约束高度=
         不可滚动（上一装验轮反馈「右边无法滚动」根因）。minmax(0,1fr)
         让唯一行=容器全高（定高），h-full 链才逐级成立。 -->
    <div
      v-if="view === 'projects'"
      class="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:h-[calc(100vh-220px)] lg:grid-rows-[minmax(0,1fr)]"
    >
      <div
        class="lg:col-span-1 space-y-3 lg:h-full lg:overflow-y-auto lg:overscroll-contain lg:pr-1"
      >
        <Card v-if="boardProjects.length === 0" class="glass-card">
          <CardContent class="p-0">
            <SectionEmptyState
              :icon="FolderTree"
              title="暂无项目"
              description="Manager 创建项目后会写入 shared/projects/{id}/meta.json"
            />
          </CardContent>
        </Card>
        <Card v-else class="glass-card">
          <div
            class="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2"
          >
            <p class="text-xs font-semibold text-muted-foreground">
              选择项目（{{ boardProjects.length }}）
            </p>
            <Select
              :value="projSort"
              @update:value="(v: string) => (projSort = v as ProjectSort)"
            >
              <SelectTrigger class="h-7 w-auto min-w-[108px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="time_desc">时间 新→旧</SelectItem>
                <SelectItem value="time_asc">时间 旧→新</SelectItem>
                <SelectItem value="name">名称</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <!-- 左栏独立滚动（9/16 装验反馈：左栏列表要独立滚动条） -->
          <div
            class="max-h-[calc(100vh-220px)] min-h-[120px] space-y-2 overflow-y-auto p-3"
          >
            <ProjectCard
              v-for="p in sortedProjects"
              :key="p.runId"
              :project="p"
              :task-count="tasksForProject(p.runId).length"
              :selected="p.runId === effectiveProjectId"
              @select="setSelectedProjectId"
              @meta-saved="boardRefetch()"
            />
          </div>
        </Card>
      </div>
      <div class="lg:col-span-2 lg:h-full">
        <Card v-if="selectedProject" class="glass-card lg:h-full lg:min-h-0">
          <!-- G4（9/17 装验反馈）：row 已固定撑满屏高 → 右栏详情
               直接 h-full 顶满行高（Card py-6 自带上下留白），
               内部滚动 + overscroll-contain 止滚轮连锁。移动端
               保持旧 max-h（无固定行高）。 -->
          <div
            class="max-h-[calc(100vh-260px)] lg:max-h-none lg:h-full overflow-y-auto overscroll-contain"
          >
            <CardContent class="p-5 space-y-4">
              <div class="space-y-1">
                <div class="flex items-center gap-2 flex-wrap">
                  <h3 class="text-base font-semibold">
                    {{ selectedProject.name }}
                  </h3>
                  <ProjectStatusBadge :status="selectedProject.status" />
                </div>
                <p class="text-xs text-muted-foreground font-mono">
                  {{ selectedProject.runId }}
                </p>
                <button
                  v-if="selectedProject.roomId"
                  type="button"
                  title="打开该项目的协作空间会话"
                  class="text-xs text-muted-foreground flex items-center gap-1 hover:text-foreground transition-colors"
                  @click="openChatRoom(selectedProject.roomId)"
                >
                  <MessageSquare class="h-3 w-3" aria-hidden="true" />
                  <span
                    class="font-mono underline decoration-dotted underline-offset-2"
                  >
                    {{ selectedProject.roomId }}
                  </span>
                </button>
              </div>
              <div>
                <p class="text-xs font-semibold text-muted-foreground mb-2">
                  执行计划
                </p>
                <ProjectPlanPreview :project="selectedProject" />
              </div>
              <ProjectDagView
                :project="selectedProject"
                :tasks="tasksForProject(selectedProject.runId)"
              />
              <WorkflowDetail
                v-if="selectedProject.source === 'api'"
                :project-id="selectedProject.runId"
                :team-id="selectedProject.teamId"
              />
              <div v-else>
                <p class="text-xs font-semibold text-muted-foreground mb-2">
                  该项目的任务 ({{
                    tasksForProject(selectedProject.runId).length
                  }})
                </p>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <TaskCard
                    v-for="t in tasksForProject(selectedProject.runId)"
                    :key="t.runId"
                    :task="t"
                  />
                </div>
              </div>
            </CardContent>
          </div>
        </Card>
        <Card v-else class="glass-card">
          <CardContent class="p-8 text-center">
            <Sparkles
              class="w-10 h-10 text-muted-foreground mx-auto mb-3"
              aria-hidden="true"
            />
            <p class="text-sm text-muted-foreground">
              从左侧选择一个项目查看详情
            </p>
          </CardContent>
        </Card>
      </div>
    </div>

    <!-- Not-logged-in fallback -->
    <Card v-if="!matrixLoggedIn" class="glass-card">
      <CardContent class="p-12 text-center">
        <ListTodo
          class="w-12 h-12 text-muted-foreground mx-auto mb-4"
          aria-hidden="true"
        />
        <p class="text-sm font-medium">尚未登录 Matrix</p>
        <p class="text-xs text-muted-foreground mt-1">
          登录后可看到 Manager / Worker 实时工作汇报
        </p>
        <Button
          variant="default"
          size="sm"
          class="mt-4"
          @click="setActiveSection('chat')"
        >
          <MessageSquare class="h-3.5 w-3.5 mr-1" aria-hidden="true" />
          前往聊天登录
        </Button>
      </CardContent>
    </Card>

    <div :data-reload-key="reloadKey" hidden></div>
  </div>
</template>

<style scoped>
.tasks-section-card-enter-active,
.tasks-section-card-leave-active {
  transition:
    opacity 0.15s ease-out,
    transform 0.15s ease-out;
}

.tasks-section-card-enter-from {
  opacity: 0;
  transform: translateY(6px);
}

.tasks-section-card-leave-to {
  opacity: 0;
  transform: scale(0.95);
}
</style>
