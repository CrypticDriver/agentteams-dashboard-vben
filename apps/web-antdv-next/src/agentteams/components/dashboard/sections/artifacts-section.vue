<script setup lang="ts">
import type {
  ProjectListResponse,
  ProjectSummary,
  WorkflowTaskDetail,
} from '@/lib/agentteams-projects-api';

// 产物（9/14 装验反馈：「在左边加个产物的 tab，照搬插件的产物功能」——方向：
// 插件 Artifacts.tsx → dashboard 侧边栏 section）。
//
// 功能对齐插件 Artifacts tab（v0.4.98 再版 9 形态）：
//   · 正源：Controller 项目产物（#1169 端点，dashboard 走 /api/agentteams/
//     projects 代理）——项目 → 任务 → 产物文件树，左右分栏
//   · 排序（时间新→旧/旧→新/名称）+ 团队筛选（纯前端）
//   · 文件按扩展名分类型（图片/文档/数据/代码/其他）+ 图标
//   · 预览（md 走 MarkdownMessage、图片 <img>、文本 <pre>）+ 下载
//     （fetch→blob，代理透传 controller JSON 错误体→显示真实原因）
//   · 降级横幅：api-not-deployed（404 未升级）/ controller-error（5xx）
//
// 9/14 UX 对齐插件（装验反馈五件，插件 Artifacts.tsx 逐项对照落码）：
//   ① 排序空转修复——上游列表端点 v1.2.3 无 created_at/updated_at（插件注释
//     实锤），pluginTs 多源兜底同款：真实字段 → project_id 内嵌日期
//     （YYYYMMDD 段近似）；树节点第二行显 团队·时间，排序结果可感知
//   ② 点文件 = 直接开预览（插件文件名列即 openPreview 链接）——此前点行只
//     选中（列表缩成单条，"像打开文件夹要再开一次"）
//   ③ 面包屑回上级——右栏顶部 全部产物 › 项目 › 任务，段段可点
//   ④ 预览框加宽——672px（max-w-2xl）→ 1024px（max-w-5xl）+ 内容 70vh
//   ⑤ 类型分类——左树加 图片/文档/数据/代码/其他 五分类节点（带计数），
//     选中即按 kind 过滤（插件房间附件按 kind 分组的同款语义）
//
// dashboard 版差异（如实记录，非照搬项）：
//   · 无「房间附件扫描」fallback——插件该 fallback 扫 Matrix 房间 m.file，
//     dashboard 聊天区有独立的文件浏览，不在此 section 重复；
//   · 无树宽拖拽（侧边栏空间有限，固定 280px）；
//   · 插件 projectActivityTs 的第三源（项目房间 last_ts）依赖 Matrix 房间
//     缓存，dashboard 本 section 不持有 → 仅取 字段 + id 内嵌日期两源。
//
// 数据契约（agentteams-projects-api.ts，与 project_handler.go 对齐）：
//   listProjects()            → { projects, degraded, degradedReason, error }
//   getProjectWorkflow(id, { includeTasks: true, teamId })
//                             → tasks_detail[]（deliverables[] + result_path）
//   getTaskArtifactUrl(id, taskId, path?)  → 下载/预览 URL（白名单在 controller）
import type {
  ArtifactKind,
  FileEntry,
  PreviewState,
  Selection,
  SortMode,
} from './artifacts-section';

import { computed, onMounted, ref, shallowRef, watch } from 'vue';

import HtmlPreview from '@/components/dashboard/html-preview.vue';
import SectionHeader from '@/components/dashboard/section-header.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { atFetch, resolveApiUrl } from '@/core/request';
import { agentteamsApi } from '@/lib/agentteams-api';
import {
  getProjectWorkflow,
  getTaskArtifactUrl,
  listProjects,
} from '@/lib/agentteams-projects-api';
import { previewMaxBytesLabel } from '@/lib/preview-limit';
import { projectTs } from '@/lib/project-time';
import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Eye,
  FolderOpen,
  Loader2,
  SearchX,
} from '@lucide/vue';

import {
  errorDetailOf,
  extOf,
  formatTime,
  KIND_META,
  KIND_ORDER,
  kindOf,
  PREVIEW_MAX_BYTES,
} from './artifacts-section';
import ArtifactDownloadButton from './artifacts-section-download-button.vue';
import TreeRow from './artifacts-section-tree-row.vue';
import MarkdownMessage from './chat/markdown-message.vue';

const data = shallowRef<null | ProjectListResponse>(null);
const loading = ref(false);
const loadError = ref<null | string>(null);
const tasksByProject = shallowRef<Record<string, WorkflowTaskDetail[]>>({});
const tasksLoading = shallowRef<Record<string, boolean>>({});
const tasksError = shallowRef<Record<string, string>>({});
const expanded = shallowRef<Record<string, boolean>>({});
const projectsGroupOpen = ref(true);
const selected = shallowRef<Selection>({ kind: 'root' });
const sort = ref<SortMode>('time_desc');
const teamFilter = ref('all');
const teamNames = ref<string[]>([]);
const preview = shallowRef<null | PreviewState>(null);

// 已自动加载过 tasks_detail 的项目 id（防重复拉取；手动刷新时清空重拉）。
const loaded = new Set<string>();

async function refresh() {
  loading.value = true;
  loadError.value = null;
  try {
    const list = await listProjects();
    data.value = list;
    // 手动刷新 = 全量重拉（分类计数跟着刷新，不残留旧项目的 tasks_detail）。
    loaded.clear();
  } catch (error) {
    loadError.value =
      error instanceof Error ? error.message : '项目列表加载失败';
  } finally {
    loading.value = false;
  }
}

function handleRefresh() {
  void refresh();
}

onMounted(() => {
  void refresh();
  // 团队筛选选项（失败不阻塞主流程）。
  agentteamsApi
    .listTeams()
    .then((teams) => {
      teamNames.value = teams.map((t) => t.name);
    })
    .catch(() => {
      teamNames.value = [];
    });
});

const projects = computed(() => data.value?.projects ?? []);

const sortedProjects = computed(() => {
  const list = projects.value.filter(
    (p) => teamFilter.value === 'all' || p.team_id === teamFilter.value,
  );
  return list.toSorted((a, b) => {
    if (sort.value === 'name')
      return (a.title || a.project_id).localeCompare(b.title || b.project_id);
    const ta = projectTs(a);
    const tb = projectTs(b);
    // 无时间戳的条目垫底
    if (ta === 0 && tb === 0) return a.title.localeCompare(b.title);
    if (ta === 0) return 1;
    if (tb === 0) return -1;
    return sort.value === 'time_desc' ? tb - ta : ta - tb;
  });
});

/** 展开项目时懒加载 tasks_detail（对齐插件：树节点按需拉取）。 */
async function loadTasks(project: ProjectSummary) {
  tasksLoading.value = { ...tasksLoading.value, [project.project_id]: true };
  // 原版：`const next = { ...prev }; delete next[id]`（去掉该项目的旧错误）。
  tasksError.value = Object.fromEntries(
    Object.entries(tasksError.value).filter(
      ([id]) => id !== project.project_id,
    ),
  );
  try {
    const wf = await getProjectWorkflow(project.project_id, {
      includeTasks: true,
      teamId: project.team_id,
    });
    tasksByProject.value = {
      ...tasksByProject.value,
      [project.project_id]: wf.tasks_detail ?? [],
    };
  } catch (error) {
    tasksError.value = {
      ...tasksError.value,
      [project.project_id]:
        error instanceof Error ? error.message : '任务加载失败',
    };
  } finally {
    tasksLoading.value = {
      ...tasksLoading.value,
      [project.project_id]: false,
    };
  }
}

// 分类自动加载（9/16 装验反馈：分类计数需展开具体项目后才出现）：项目列表
// 就绪后自动拉全部项目的 tasks_detail（并发 3），类型分类计数/全部产物
// 立即可用，不再依赖手动展开。
watch(
  projects,
  (list) => {
    const pending = list.filter((p) => !loaded.has(p.project_id));
    if (pending.length === 0) return;
    let i = 0;
    const worker = async () => {
      while (i < pending.length) {
        const p = pending[i++] as ProjectSummary;
        loaded.add(p.project_id);
        await loadTasks(p);
      }
    };
    void Promise.all(
      Array.from({ length: Math.min(3, pending.length) }, () => worker()),
    );
  },
  { immediate: true },
);

function toggleProject(project: ProjectSummary) {
  const next = {
    ...expanded.value,
    [project.project_id]: !expanded.value[project.project_id],
  };
  if (next[project.project_id] && !tasksByProject.value[project.project_id]) {
    void loadTasks(project);
  }
  expanded.value = next;
}

/** 全部产物文件条目（仅已展开/已加载的项目——对齐插件按需语义）。 */
const allFiles = computed<FileEntry[]>(() => {
  const out: FileEntry[] = [];
  for (const project of projects.value) {
    const tasks = tasksByProject.value[project.project_id];
    if (!tasks) continue;
    const title = project.title || project.project_id;
    for (const task of tasks) {
      const taskLabel = task.assigned_to
        ? `${task.task_id} · ${task.assigned_to}`
        : task.task_id;
      if (task.result_path) {
        out.push({
          key: `${project.project_id}/${task.task_id}/result`,
          name: task.result_path.split('/').pop() || '结果文件',
          kind: kindOf(task.result_path.split('/').pop() || 'result'),
          source: title,
          taskLabel,
          projectId: project.project_id,
          teamId: project.team_id,
          taskId: task.task_id,
        });
      }
      for (const d of Array.isArray(task.deliverables)
        ? task.deliverables.filter((x): x is string => typeof x === 'string')
        : []) {
        const name = d.split('/').pop() || d;
        out.push({
          key: `${project.project_id}/${task.task_id}/${d}`,
          name,
          kind: kindOf(name),
          source: title,
          taskLabel,
          projectId: project.project_id,
          teamId: project.team_id,
          taskId: task.task_id,
          path: d,
        });
      }
    }
  }
  return out;
});

/** 各类型计数（分类节点角标）。 */
const kindCounts = computed(() => {
  const counts: Record<ArtifactKind, number> = {
    image: 0,
    document: 0,
    data: 0,
    code: 0,
    other: 0,
  };
  for (const f of allFiles.value) counts[f.kind] += 1;
  return counts;
});

const visibleFiles = computed<FileEntry[]>(() => {
  const sel = selected.value;
  switch (sel.kind) {
    case 'project': {
      return allFiles.value.filter((f) => f.projectId === sel.projectId);
    }
    case 'root': {
      return allFiles.value;
    }
    case 'task': {
      return allFiles.value.filter(
        (f) => f.projectId === sel.projectId && f.taskId === sel.taskId,
      );
    }
    case 'type': {
      return allFiles.value.filter((f) => f.kind === sel.artifactKind);
    }
  }
  return [];
});

function artifactUrl(entry: FileEntry): string {
  return getTaskArtifactUrl(entry.projectId, entry.taskId, entry.path);
}

function openPreview(entry: FileEntry) {
  const url = artifactUrl(entry);
  preview.value = { entry, status: 'loading' };
  void (async () => {
    try {
      const res = await atFetch(url, { cache: 'no-store' });
      if (!res.ok) {
        preview.value = {
          entry,
          status: 'error',
          error: await errorDetailOf(res),
        };
        return;
      }
      const type = res.headers.get('content-type') ?? '';
      if (entry.kind === 'image' || type.startsWith('image/')) {
        // 图片：<img> 走代理直链（同域，携带会话 cookie）
        preview.value = { entry, status: 'ready' };
        return;
      }
      const blob = await res.blob();
      if (blob.size > PREVIEW_MAX_BYTES) {
        preview.value = { entry, status: 'binary' };
        return;
      }
      const text = await blob.text();
      // 文本嗅探：含 NUL 字节视为二进制
      if (text.includes('\u0000')) {
        preview.value = { entry, status: 'binary' };
        return;
      }
      preview.value = { entry, status: 'ready', text };
    } catch (error) {
      preview.value = {
        entry,
        status: 'error',
        error: error instanceof Error ? error.message : '预览失败',
      };
    }
  })();
}

function onPreviewOpenChange(open: boolean) {
  if (!open) preview.value = null;
}

const degraded = computed(() => (data.value?.degraded ? data.value : null));

/** 面包屑（回到上一级）：全部产物 › 项目 › 任务，段段可点。 */
const breadcrumb = computed(() => {
  const sel = selected.value;
  const segs: { active: boolean; label: string; onSelect: () => void }[] = [
    {
      label: '全部产物',
      onSelect: () => {
        selected.value = { kind: 'root' };
      },
      active: sel.kind === 'root',
    },
  ];
  const reselect = () => {
    selected.value = sel;
  };
  if (sel.kind === 'type') {
    segs.push({
      label: KIND_META[sel.artifactKind].label,
      onSelect: reselect,
      active: true,
    });
  }
  if (sel.kind === 'task') {
    const proj = projects.value.find((p) => p.project_id === sel.projectId);
    segs.push(
      {
        label: proj?.title || proj?.project_id || sel.projectId,
        onSelect: () => {
          selected.value = { kind: 'project', projectId: sel.projectId };
        },
        active: false,
      },
      { label: sel.taskId, onSelect: reselect, active: true },
    );
  }
  if (sel.kind === 'project') {
    const proj = projects.value.find((p) => p.project_id === sel.projectId);
    segs.push({
      label: proj?.title || proj?.project_id || sel.projectId,
      onSelect: reselect,
      active: true,
    });
  }
  return segs;
});

// ── 模板辅助（原版写在 JSX 里的内联表达式）──────────────────────────────

/** 左树项目行的展示数据（原版在 map 回调里现算 tasks / ts / title）。 */
const projectRows = computed(() =>
  sortedProjects.value.map((project) => {
    const ts = projectTs(project);
    return {
      project,
      id: project.project_id,
      ts,
      title: project.title || project.project_id,
      // 第二行：团队 · 时间
      subline: `${project.team_id || ''}${project.team_id && ts > 0 ? ' · ' : ''}${
        ts > 0 ? formatTime(ts) : ''
      }`,
    };
  }),
);

function isTypeSelected(kind: ArtifactKind): boolean {
  const sel = selected.value;
  return sel.kind === 'type' && sel.artifactKind === kind;
}

function isProjectSelected(projectId: string): boolean {
  const sel = selected.value;
  return sel.kind === 'project' && sel.projectId === projectId;
}

function isTaskSelected(projectId: string, taskId: string): boolean {
  const sel = selected.value;
  return (
    sel.kind === 'task' && sel.projectId === projectId && sel.taskId === taskId
  );
}

function selectRoot() {
  selected.value = { kind: 'root' };
}

function selectProject(project: ProjectSummary) {
  selected.value = { kind: 'project', projectId: project.project_id };
  if (!expanded.value[project.project_id]) void loadTasks(project);
}

function taskFileCount(projectId: string, taskId: string): number {
  return allFiles.value.filter(
    (f) => f.projectId === projectId && f.taskId === taskId,
  ).length;
}

function isMarkdown(name: string): boolean {
  return ['markdown', 'md'].includes(extOf(name));
}

function isHtml(name: string): boolean {
  return ['htm', 'html'].includes(extOf(name));
}
</script>

<template>
  <div class="space-y-4">
    <SectionHeader
      title="产物"
      description="项目任务产物（Controller 项目端点）：全部 / 类型 / 项目→任务，点文件名直接预览与下载"
      is-live
      :on-refresh="handleRefresh"
      :is-refreshing="loading"
    >
      <template #actions>
        <div class="flex items-center gap-2">
          <Select
            :value="sort"
            @update:value="(v: string) => (sort = v as SortMode)"
          >
            <SelectTrigger class="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="time_desc">时间 新→旧</SelectItem>
              <SelectItem value="time_asc">时间 旧→新</SelectItem>
              <SelectItem value="name">名称 A→Z</SelectItem>
            </SelectContent>
          </Select>
          <Select
            :value="teamFilter"
            @update:value="(v: string) => (teamFilter = v)"
          >
            <SelectTrigger class="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部团队</SelectItem>
              <SelectItem v-for="name in teamNames" :key="name" :value="name">
                {{ name }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </template>
    </SectionHeader>

    <div
      v-if="loadError"
      class="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
    >
      <CircleAlert class="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
      <span>项目列表加载失败：{{ loadError }}</span>
    </div>

    <div
      v-if="degraded"
      class="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <CircleAlert class="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
      <div>
        <p class="font-medium">
          {{
            degraded.degradedReason === 'api-not-deployed'
              ? 'Controller 未升级到含项目产物列表的版本（404）'
              : 'Controller 项目列表请求失败'
          }}
        </p>
        <p v-if="degraded.error" class="mt-1 break-all text-muted-foreground">
          {{ degraded.error.slice(0, 220) }}
        </p>
        <p class="mt-1 text-muted-foreground">
          产物功能依赖 Controller 项目端点（#1169）——升级 Controller
          后刷新即可。
        </p>
      </div>
    </div>

    <div
      class="flex flex-col lg:flex-row items-stretch overflow-hidden rounded-lg border bg-background/40"
      style="min-height: 420px"
    >
      <!-- 左栏：产物树（全部 / 类型分类 / 项目→任务）；小屏改横排整宽，详情在下 -->
      <div
        class="w-full lg:w-[280px] shrink-0 overflow-y-auto border-b lg:border-b-0 lg:border-r bg-muted/20 p-2 lg:max-h-[calc(100vh-320px)]"
        style="min-height: 420px"
      >
        <TreeRow
          label="全部产物"
          :icon="FolderOpen"
          :selected="selected.kind === 'root'"
          :trailing="allFiles.length > 0 ? String(allFiles.length) : undefined"
          @click="selectRoot"
        />
        <TreeRow
          v-for="k in KIND_ORDER"
          :key="k"
          :label="KIND_META[k].label"
          :icon="KIND_META[k].icon"
          :depth="1"
          :selected="isTypeSelected(k)"
          :trailing="kindCounts[k] > 0 ? String(kindCounts[k]) : undefined"
          @click="selected = { kind: 'type', artifactKind: k }"
        />
        <button
          type="button"
          class="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-xs cursor-pointer hover:bg-muted"
          @click="projectsGroupOpen = !projectsGroupOpen"
        >
          <ChevronDown
            v-if="projectsGroupOpen"
            class="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <ChevronRight
            v-else
            class="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <FolderOpen
            class="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span class="truncate">项目产物</span>
          <span class="ml-auto text-xs text-muted-foreground">
            {{ sortedProjects.length > 0 ? String(sortedProjects.length) : '' }}
          </span>
        </button>
        <template v-if="projectsGroupOpen">
          <p
            v-if="sortedProjects.length === 0 && !loading && !degraded"
            class="px-2 py-3 text-xs text-muted-foreground"
          >
            暂无项目
          </p>
          <div v-for="row in projectRows" :key="row.id">
            <div
              :class="`flex items-center gap-1 rounded-md px-1.5 py-1 text-xs cursor-pointer hover:bg-muted ${
                isProjectSelected(row.id) ? 'bg-muted font-medium' : ''
              }`"
              @click="selectProject(row.project)"
            >
              <button
                type="button"
                class="shrink-0 rounded p-0.5 hover:bg-muted-foreground/10"
                :aria-label="expanded[row.id] ? '折叠' : '展开'"
                @click.stop="toggleProject(row.project)"
              >
                <Loader2
                  v-if="tasksLoading[row.id]"
                  class="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
                <ChevronDown
                  v-else-if="expanded[row.id]"
                  class="h-3.5 w-3.5"
                  aria-hidden="true"
                />
                <ChevronRight v-else class="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1">
                  <span class="truncate" :title="row.title">
                    {{ row.title }}
                  </span>
                  <Badge
                    v-if="row.project.status && row.project.status !== 'active'"
                    variant="secondary"
                    class="ml-auto h-4 px-1 text-xs shrink-0"
                  >
                    {{ row.project.status }}
                  </Badge>
                </div>
                <p
                  v-if="row.project.team_id || row.ts > 0"
                  class="truncate text-xs text-muted-foreground"
                >
                  {{ row.subline }}
                </p>
              </div>
            </div>
            <div v-if="expanded[row.id]" class="ml-4 border-l pl-1">
              <p
                v-if="tasksError[row.id]"
                class="px-1.5 py-1 text-xs text-red-600 dark:text-red-400"
              >
                {{ tasksError[row.id]?.slice(0, 120) }}
              </p>
              <p
                v-if="tasksByProject[row.id]?.length === 0"
                class="px-1.5 py-1 text-xs text-muted-foreground"
              >
                无任务
              </p>
              <div
                v-for="task in tasksByProject[row.id]"
                :key="task.task_id"
                :class="`flex items-center gap-1 rounded-md px-1.5 py-1 text-xs cursor-pointer hover:bg-muted ${
                  isTaskSelected(row.id, task.task_id)
                    ? 'bg-muted font-medium'
                    : ''
                }`"
                @click="
                  selected = {
                    kind: 'task',
                    projectId: row.id,
                    taskId: task.task_id,
                  }
                "
              >
                <span
                  class="truncate font-mono text-xs text-muted-foreground"
                  :title="task.task_id"
                >
                  {{ task.task_id }}
                </span>
                <span
                  v-if="task.assigned_to"
                  class="truncate text-xs text-muted-foreground"
                >
                  · {{ task.assigned_to }}
                </span>
                <span class="ml-auto text-xs text-muted-foreground shrink-0">
                  {{
                    taskFileCount(row.id, task.task_id) > 0
                      ? `${taskFileCount(row.id, task.task_id)} 文件`
                      : ''
                  }}
                </span>
              </div>
            </div>
          </div>
        </template>
      </div>

      <!-- 右栏：面包屑（回上级）+ 文件列表 -->
      <div
        class="flex-1 overflow-y-auto p-3"
        style="min-height: 420px; max-height: calc(100vh - 320px)"
      >
        <nav
          class="mb-2 flex items-center gap-1 text-xs text-muted-foreground"
          aria-label="当前层级"
        >
          <span
            v-for="(seg, i) in breadcrumb"
            :key="i"
            class="flex items-center gap-1 min-w-0"
          >
            <ChevronRight
              v-if="i > 0"
              class="h-3 w-3 shrink-0 text-muted-foreground/60"
              aria-hidden="true"
            />
            <button
              type="button"
              :class="`truncate max-w-[220px] hover:text-foreground hover:underline ${
                seg.active ? 'font-medium text-foreground cursor-default' : ''
              }`"
              :disabled="seg.active"
              @click="!seg.active && seg.onSelect()"
            >
              {{ seg.label }}
            </button>
          </span>
        </nav>
        <div
          v-if="visibleFiles.length === 0"
          class="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground"
        >
          <SearchX class="h-8 w-8" aria-hidden="true" />
          <p class="text-xs">
            {{
              selected.kind === 'root' && sortedProjects.length > 0
                ? '暂无已加载的产物——展开左侧项目加载任务产物'
                : '该分类下还没有文件'
            }}
          </p>
        </div>
        <div v-else class="space-y-1">
          <div
            v-for="entry in visibleFiles"
            :key="entry.key"
            class="flex items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-xs cursor-pointer hover:border-border hover:bg-muted/50"
            title="点击预览"
            @click="openPreview(entry)"
          >
            <component
              :is="KIND_META[entry.kind].icon"
              :class="`h-4 w-4 shrink-0 ${KIND_META[entry.kind].className}`"
              aria-hidden="true"
            />
            <div class="min-w-0 flex-1">
              <p class="truncate font-medium" :title="entry.name">
                {{ entry.name }}
              </p>
              <p class="truncate text-xs text-muted-foreground">
                {{ entry.source }}{{ entry.path ? '' : ' · 结果文件' }}
              </p>
            </div>
            <Badge variant="secondary" class="h-4 px-1 text-xs shrink-0">
              {{ KIND_META[entry.kind].label }}
            </Badge>
            <span
              class="hidden text-xs text-muted-foreground sm:inline shrink-0"
            >
              {{ entry.taskLabel }}
            </span>
            <div class="flex items-center gap-1 shrink-0" @click.stop>
              <Button
                variant="ghost"
                size="icon"
                class="h-7 w-7"
                title="预览"
                @click="openPreview(entry)"
              >
                <Eye class="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <ArtifactDownloadButton
                :href="artifactUrl(entry)"
                :filename="entry.name"
              />
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 预览对话框（9/14 加宽：max-w-2xl→max-w-5xl，内容 70vh） -->
    <Dialog :open="!!preview" @update:open="onPreviewOpenChange">
      <DialogContent class="sm:max-w-5xl max-w-[95vw]">
        <DialogHeader>
          <DialogTitle class="truncate">
            {{ preview ? `${preview.entry.name} — 预览` : '' }}
          </DialogTitle>
          <DialogDescription class="truncate">
            {{
              preview
                ? `${preview.entry.source} · ${preview.entry.taskLabel}`
                : ''
            }}
          </DialogDescription>
        </DialogHeader>
        <div
          v-if="preview"
          class="max-h-[70vh] overflow-y-auto rounded-md border bg-muted/20 p-3"
        >
          <div
            v-if="preview.status === 'loading'"
            class="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground"
          >
            <Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
            加载中…
          </div>
          <p
            v-if="preview.status === 'error'"
            class="flex items-center gap-2 text-xs text-red-600 dark:text-red-400"
          >
            <CircleAlert class="h-4 w-4 shrink-0" aria-hidden="true" />
            预览失败：{{ preview.error }}
          </p>
          <p
            v-if="preview.status === 'binary'"
            class="flex items-center gap-2 text-xs text-muted-foreground"
          >
            <CircleAlert class="h-4 w-4 shrink-0" aria-hidden="true" />
            {{
              `二进制或超过 ${previewMaxBytesLabel()} 的文件不支持内联预览，请直接用「下载」。`
            }}
          </p>
          <template v-if="preview.status === 'ready'">
            <!-- 非 fetch 场景（<img src> / <base href>）：基址用 resolveApiUrl 补。 -->
            <img
              v-if="preview.entry.kind === 'image'"
              :src="resolveApiUrl(artifactUrl(preview.entry))"
              :alt="preview.entry.name"
              class="max-w-full rounded-md"
            />
            <MarkdownMessage
              v-else-if="isMarkdown(preview.entry.name)"
              :content="preview.text ?? ''"
            />
            <div v-else-if="isHtml(preview.entry.name)" class="space-y-2">
              <div class="flex justify-end">
                <ArtifactDownloadButton
                  :href="artifactUrl(preview.entry)"
                  :filename="preview.entry.name"
                  with-label
                />
              </div>
              <HtmlPreview
                :html="preview.text ?? ''"
                :title="`${preview.entry.name} 预览`"
                :base-href="resolveApiUrl(artifactUrl(preview.entry))"
              />
            </div>
            <pre
              v-else
              class="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed"
              v-text="preview.text"
            ></pre>
          </template>
        </div>
      </DialogContent>
    </Dialog>
  </div>
</template>
