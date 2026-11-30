<script setup lang="ts">
// 知识库 v3（9/17 装验定案「照插件做」三件：3D / 预览与图谱分离 /
// 团队聚合图谱 + v4 2D 簇块布局——workbench 插件 KnowledgeBase.tsx 同款结构）。
//   · 数据面（v2 不变）：/api/agentteams/workers/[name]/workspace-files/{tree|file-metadata|file-content}
//     后端=Controller Docker 代理 tarball 只读（route.ts 内注释）——
//     404=真实故障（容器/工作区缺失），直接显示服务端错误。
//   · 布局（插件同构）：左=KB 文件树（四分类）；右=**图谱卡常驻** +
//     **预览卡独立下置**——点节点/文件只更新预览卡，图谱永不消失
//     （修「点开预览再点回退退到空白」：单格视图互斥 → 双视图并存）。
//   · 图谱：2D 簇块布局（v4）+ 3D 双引擎（3D=knowledge-graph3d.vue 插件
//     Graph3D 移植，3d-force-graph+three；**默认 3D**、偏好持久化；引擎经
//     defineAsyncComponent 按需分包——主 bundle 零 three 字节，切 3D 才拉
//     chunk；WebGL 不可用/初始化失败→降级提示 + 一键回 2D，图谱不炸 tab）。
//   · 团队聚合图谱（插件 fetchKbGraphMerged 的客户端等价物——dashboard
//     无插件同款服务端合并端点，改客户端按团队拉各 Worker md 合并建图）：
//     节点按 Worker 着色（AGENT_PALETTE 插件同值）、id=`worker::path`、
//     边保留各 Worker 内部；点聚合节点开**目标 Worker** 文件，不切换
//     当前 Worker（插件 agentOverride 同语义）。
//   · 选择记忆（插件 kbState 同款）：worker / graphMode / team / 3D-2D
//     localStorage 持久化，失效值回退默认。
//   · 预览：file-content 分块读（offset/eof 循环；v2 后端单块 ≤1MB 即 eof）
//
// A5 拆分（2026-09-28，纯重构）：本文件保留主 section 组件与模块入口；
// 实现按职责拆到 ./knowledge/ 子目录——types（类型）、shared（常量与
// 小工具）、api（数据面抓取）、graph（assembleGraph 纯函数）、view2d
// （2D 簇块布局纯函数族）、graph-2d（2D 图谱组件）、tree-rows（文件树行）。
import type { G3DNodeInput } from '@/components/dashboard/knowledge-graph3d';
import type { WorkerResponse } from '@/lib/agentteams-api';

import type { GEdge, GNode, GraphData, TreeEntry } from './knowledge/types';

import { computed, defineAsyncComponent, h, ref, shallowRef, watch } from 'vue';

import SectionHeader from '@/components/dashboard/section-header.vue';
import MarkdownMessage from '@/components/dashboard/sections/chat/markdown-message.vue';
import { Button } from '@/components/ui/button';
import { atFetch } from '@/core/request';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import {
  AlertCircle,
  CircleAlert,
  Download,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  Network,
  RefreshCw,
  Users,
} from '@lucide/vue';

import { buildAgentGraph, fetchFullContent, fetchTree } from './knowledge/api';
import KnowledgeGraph from './knowledge/graph-2d.vue';
import {
  AGENT_PALETTE,
  base,
  basename,
  CHUNK,
  MAX_CHUNKS,
  MAX_GRAPH_FILES,
  MAX_MERGED_FILES,
  readMem,
  writeMem,
} from './knowledge/shared';
import DirRowReadOnly from './knowledge/tree-rows-dir-row-read-only.vue';
import FileRow from './knowledge/tree-rows-file-row.vue';
import GroupLabel from './knowledge/tree-rows-group-label.vue';
import TreeRow from './knowledge/tree-rows-tree-row.vue';
import { clusterGridLayout } from './knowledge/view2d';

// 3D 引擎按需分包（评审体积顾虑的解法）：type-only import 编译期擦除零运行时；
// three 只在按需 chunk 里，主 bundle 体积不变。
const KnowledgeGraph3D = defineAsyncComponent({
  loader: () => import('@/components/dashboard/knowledge-graph3d.vue'),
  loadingComponent: {
    render: () =>
      h(
        'div',
        {
          class:
            'flex h-[480px] items-center justify-center text-xs text-muted-foreground',
        },
        '3D 图谱引擎加载中…',
      ),
  },
  delay: 0,
  suspensible: false,
});

// ── 主 section ─────────────────────────────────────────────────────────────
const { data: workers } = useWorkers();
const worker = ref('');
// KB 数据面（workspace-files/{tree,file-metadata,file-content}）是
// QwenPaw 专属能力（端点布局按 QwenPaw workspace_files.py 实锤形状定案，
// 其他 runtime 404 或非约定形状 → 降级横幅/空树）。下拉只列 qwenpaw
// Worker，聚合图谱同源收窄（FUNC-10，2026-09-20 用户确认口径）。
const kbWorkers = computed(() =>
  (workers.value ?? []).filter((wd) => wd.runtime === 'qwenpaw'),
);
// 默认 worker 漂移修复（9/16 真机 E2E 实锤）：Controller /api/v1/workers
// 列表顺序不稳定（k8s list 序），未手动选择时每轮轮询跟 workers[0] 走会
// 让整个视图静默重置换人（已展开的目录被清掉）。按任务看板同款「推导
// 选中、不同步状态」惯例（tasks-section effectiveProjectId）：对列表做
// 确定序（按名）推导默认，跨轮询稳定；用户手动选择后以选择为准。
const sortedWorkers = computed(() =>
  [...kbWorkers.value].toSorted((a, b) => a.name.localeCompare(b.name, 'en')),
);
const effectiveWorker = computed(
  () => worker.value || sortedWorkers.value[0]?.name || '',
);

// 选择记忆（插件 kbState 同款）：worker 列表落地后校验有效性再恢复
// （失效值回退默认推导，不闪错人）。
watch(
  [worker, sortedWorkers],
  (_value, _prev, onCleanup) => {
    if (worker.value || sortedWorkers.value.length === 0) return;
    const saved = readMem('worker');
    if (saved && sortedWorkers.value.some((w) => w.name === saved)) {
      const t = setTimeout(() => {
        worker.value = saved;
      }, 0);
      onCleanup(() => clearTimeout(t));
    }
  },
  { immediate: true },
);
watch(worker, (value) => writeMem('worker', value), { immediate: true });

// 图谱模式 / 聚合团队 / 3D-2D 偏好（持久化）
const graphMode = ref<'merged' | 'worker'>(
  readMem('graph-mode') === 'merged' ? 'merged' : 'worker',
);
const kbTeam = ref(readMem('team')); // ''=全部团队（记忆恢复：团队选择也持久化）
const viewMode = ref<'2d' | '3d'>(readMem('view-mode') === '2d' ? '2d' : '3d');
const graphVisible = ref(true);
const selectedId3d = ref('');
watch(
  graphMode,
  (value) => writeMem('graph-mode', value === 'worker' ? '' : 'merged'),
  { immediate: true },
);
watch(viewMode, (value) => writeMem('view-mode', value === '3d' ? '' : '2d'), {
  immediate: true,
});

const topEntries = shallowRef<null | TreeEntry[]>(null);
const loadError = ref('');
const loading = ref(false);
const graphLoading = ref(false);
const graph = shallowRef<GraphData | null>(null);
const mergedGraph = shallowRef<GraphData | null>(null);
const mergedLoading = ref(false);
// 预览（v3：独立卡状态——{path, worker}，worker 可≠当前 Worker=聚合跨 Worker 打开）
const preview = shallowRef<null | { path: string; worker: string }>(null);
const previewText = ref('');
const previewLoading = ref(false);
const previewError = ref('');
const expanded = shallowRef<Record<string, TreeEntry[]>>({});
const treeDirsLoading = shallowRef<Record<string, boolean>>({});
let genCounter = 0;
let mergedGenCounter = 0;

// 团队透传：worker 选择器按 team 分组（optgroup），负责人标记
// （loadMerged 聚合范围依赖此表，须先定义）。源=kbWorkers（qwenpaw 过滤，
// 见上），聚合图谱的范围随之收窄。
const teamGroups = computed(() => {
  const list: WorkerResponse[] = kbWorkers.value;
  const map = new Map<string, WorkerResponse[]>();
  for (const wd of list) {
    const team = wd.team || '';
    if (!map.has(team)) map.set(team, []);
    map.get(team)!.push(wd);
  }
  return [...map.entries()]
    .toSorted(([a], [b]) =>
      a === b ? 0 : a === '' ? 1 : b === '' ? -1 : a.localeCompare(b),
    )
    .map(([team, members]) => ({
      team,
      workers: [...members].toSorted((x, y) => x.name.localeCompare(y.name)),
    }));
});

// 聚合团队有效值（派生——团队消失时回退全部团队，不同步状态）。
const effectiveKbTeam = computed(() =>
  kbTeam.value && teamGroups.value.some((g) => g.team === kbTeam.value)
    ? kbTeam.value
    : '',
);
// workers 列表落地前不写——首帧 teamGroups 为空，派生值必为 ''，
// 若此时写会覆盖掉刚恢复的合法记忆值（G5 记忆竞态）。
watch(
  [workers, effectiveKbTeam],
  () => {
    if (workers.value === null || workers.value === undefined) return;
    writeMem('team', effectiveKbTeam.value);
  },
  { immediate: true },
);

async function loadGraph(w: string) {
  const gen = ++genCounter;
  graphLoading.value = true;
  graph.value = null;
  try {
    const ag = await buildAgentGraph(w, MAX_GRAPH_FILES);
    if (gen !== genCounter) return;
    const pairs = ag.edges.map(
      (e) => [ag.nodes[e.s]!.id, ag.nodes[e.t]!.id] as [string, string],
    );
    const { pos, size, blocks, view, sectorOf, hubs } = clusterGridLayout(
      ag.nodes as GNode[],
      pairs,
    );
    graph.value = {
      nodes: ag.nodes as GNode[],
      edges: ag.edges,
      pos,
      size,
      blocks,
      view,
      sectorOf,
      hubs,
    };
  } catch (error) {
    if (gen === genCounter)
      loadError.value = error instanceof Error ? error.message : '加载失败';
  } finally {
    if (gen === genCounter) graphLoading.value = false;
  }
}

function mergedScope(): string[] {
  return effectiveKbTeam.value
    ? (teamGroups.value
        .find((g) => g.team === effectiveKbTeam.value)
        ?.workers.map((wd) => wd.name) ?? [])
    : sortedWorkers.value.map((wd) => wd.name);
}

// 团队聚合建图（客户端合并——插件 fetchKbGraphMerged 的等价物）：
// 范围=effectiveKbTeam 团队成员（''=全部 Worker）；总预算 240 文件、单 Worker 60；
// 节点 id 前缀 `worker::`，边保留各 Worker 内部（跨 Worker 无边=插件同款）。
async function loadMerged() {
  const gen = ++mergedGenCounter;
  mergedLoading.value = true;
  mergedGraph.value = null;
  try {
    const scope = mergedScope();
    // 单 Worker 份额=总预算均分（封顶 150、保底 30）——首 Worker 大 KB 不再
    // 吃掉全员份额（旧版顺序扣减 60/Worker 的升级：4 Worker 仍各 60，
    // 2 Worker 各 120，1 Worker 150）。
    const perWorker = Math.min(
      MAX_GRAPH_FILES,
      Math.max(30, Math.floor(MAX_MERGED_FILES / Math.max(1, scope.length))),
    );
    const nodes: GNode[] = [];
    const edges: GEdge[] = [];
    let budget = MAX_MERGED_FILES;
    for (const w of scope) {
      if (budget <= 0) break;
      const ag = await buildAgentGraph(w, Math.min(perWorker, budget));
      budget -= ag.nodes.length;
      const offset = nodes.length;
      for (const n of ag.nodes)
        nodes.push({ ...n, id: `${w}::${n.id}`, agent: w });
      for (const e of ag.edges)
        edges.push({ s: e.s + offset, t: e.t + offset });
    }
    if (gen !== mergedGenCounter) return;
    const pairs = edges.map(
      (e) => [nodes[e.s]!.id, nodes[e.t]!.id] as [string, string],
    );
    const { pos, size, blocks, view, sectorOf, hubs } = clusterGridLayout(
      nodes,
      pairs,
      scope,
    );
    mergedGraph.value = {
      nodes,
      edges,
      pos,
      size,
      blocks,
      view,
      sectorOf,
      hubs,
    };
  } catch {
    if (gen === mergedGenCounter) mergedGraph.value = null;
  } finally {
    if (gen === mergedGenCounter) mergedLoading.value = false;
  }
}

// 聚合范围签名（团队+成员名单）：真正变化才重拉。
// workers 每 ~15s 轮询换新数组（teamGroups/sortedWorkers 身份随之变），
// 旧版 effect 依赖身份 → 图谱周期自拉+重排（9/17 装验 G1「过一段时间
// 就重新加载」根因）。签名不变=跳过；手动「刷新」按钮直调 loadMerged
// 不经此门，不受影响。
const mergedScopeKey = computed(
  () => `${effectiveKbTeam.value || '*'}::${mergedScope().join(',')}`,
);
let lastMergedKey = '';
// 聚合模式：切模式/切团队/范围真变 → 重拉（loadMerged 入口自带清旧图）
watch(
  [graphMode, mergedScopeKey],
  (_value, _prev, onCleanup) => {
    if (graphMode.value !== 'merged') return;
    if (mergedScopeKey.value === lastMergedKey) return;
    lastMergedKey = mergedScopeKey.value;
    const t = setTimeout(() => {
      void loadMerged();
    }, 0);
    onCleanup(() => clearTimeout(t));
  },
  { immediate: true },
);

// 顶层文件树（四分类分组来源）+ 图谱，随 Worker 切换/刷新重载
async function reload(w: string) {
  loadError.value = '';
  topEntries.value = null;
  loading.value = true;
  try {
    topEntries.value = await fetchTree(w, '');
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '文件树加载失败';
  } finally {
    loading.value = false;
  }
  void loadGraph(w);
}

// 延迟一个宏任务（与原版一致：切 Worker 后下一拍才清视图并重载）
watch(
  effectiveWorker,
  (w, _prev, onCleanup) => {
    if (!w) return;
    const t = setTimeout(() => {
      graph.value = null;
      expanded.value = {};
      preview.value = null;
      void reload(w);
    }, 0);
    onCleanup(() => clearTimeout(t));
  },
  { immediate: true },
);

async function loadDir(dir: string) {
  treeDirsLoading.value = { ...treeDirsLoading.value, [dir]: true };
  try {
    const entries = await fetchTree(effectiveWorker.value, dir);
    expanded.value = { ...expanded.value, [dir]: entries };
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '目录加载失败';
  } finally {
    treeDirsLoading.value = { ...treeDirsLoading.value, [dir]: false };
  }
}

// 下载（对齐插件 KB 文件下载）：file-content?raw=1 原始字节 → blob → a[download]
async function downloadFile(w: string, path: string) {
  try {
    const qs = new URLSearchParams({ path, raw: '1' });
    const res = await atFetch(`${base(w)}/file-content?${qs.toString()}`, {
      cache: 'no-store',
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as null | {
        error?: string;
      };
      throw new Error(j?.error || `下载失败（${res.status}）`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = basename(path);
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (error) {
    previewError.value = error instanceof Error ? error.message : '下载失败';
  }
}

// 打开预览（v3：agentOverride=聚合模式跨 Worker 打开目标文件，
// **不切换当前 Worker**——插件 openFile(agentOverride) 同语义；
// 图谱卡保持不动，只更新预览卡）。
async function openPreview(path: string, agentOverride?: string) {
  const w = agentOverride || effectiveWorker.value;
  preview.value = { path, worker: w };
  previewText.value = '';
  previewError.value = '';
  previewLoading.value = true;
  try {
    previewText.value = await fetchFullContent(w, path);
  } catch (error) {
    previewError.value = error instanceof Error ? error.message : '读取失败';
  } finally {
    previewLoading.value = false;
  }
}

// 四分类分组（插件同款）：档案=顶层 md / 文件=其余顶层（只列不展开）/ 日记 memory / 知识库 digest
const groups = computed(() => {
  const top = topEntries.value;
  if (top === null) return null;
  const isMd = (e: TreeEntry) =>
    e.kind === 'file' && e.name.toLowerCase().endsWith('.md');
  return {
    archive: top.filter((e) => isMd(e)),
    files: top.filter((e) => e.kind === 'file' && !isMd(e)),
    topDirs: top.filter(
      (e) =>
        e.kind === 'directory' && e.path !== 'memory' && e.path !== 'digest',
    ),
    memory:
      top.find((e) => e.kind === 'directory' && e.path === 'memory') ?? null,
    digest:
      top.find((e) => e.kind === 'directory' && e.path === 'digest') ?? null,
  };
});

// memory / digest 两个可展开根（存在才列）。
const rootDirs = computed(() => {
  const g = groups.value;
  if (!g) return [];
  const out: Array<{
    entries: TreeEntry[] | undefined;
    label: string;
    open: boolean;
    root: TreeEntry;
  }> = [];
  for (const d of ['memory', 'digest'] as const) {
    const root = d === 'memory' ? g.memory : g.digest;
    if (!root) continue;
    const entries = expanded.value[root.path];
    out.push({
      root,
      entries,
      open: !!entries,
      label: d === 'memory' ? '日记 memory' : '知识库 digest',
    });
  }
  return out;
});

function toggleRoot(path: string, open: boolean) {
  if (open) expanded.value = { ...expanded.value, [path]: [] };
  else void loadDir(path);
}

// 当前生效图（单 Agent / 聚合）
const currentGraph = computed(() =>
  graphMode.value === 'merged' ? mergedGraph.value : graph.value,
);
const currentLoading = computed(() =>
  graphMode.value === 'merged' ? mergedLoading.value : graphLoading.value,
);
const mergedScopeCount = computed(() =>
  graphMode.value === 'merged'
    ? effectiveKbTeam.value
      ? (teamGroups.value.find((g) => g.team === effectiveKbTeam.value)?.workers
          .length ?? 0)
      : sortedWorkers.value.length
    : 0,
);

// 聚合图例（节点按 Worker 着色，插件 AGENT_PALETTE 顺序=首次出现序）
const agentLegend = computed(() => {
  const g = currentGraph.value;
  if (graphMode.value !== 'merged' || !g) return null;
  const order: string[] = [];
  for (const n of g.nodes) {
    if (n.agent && !order.includes(n.agent)) order.push(n.agent);
  }
  if (order.length === 0) return null;
  return order.map((name, i) => ({
    name,
    color: AGENT_PALETTE[i % AGENT_PALETTE.length]!,
  }));
});

// 3D 输入（插件 G3DNodeInput 同构：id/name/path/agent）
const g3dNodes = computed<G3DNodeInput[]>(() => {
  const g = currentGraph.value;
  if (!g) return [];
  return g.nodes.map((n) => ({
    id: n.id,
    name: n.label,
    path: n.path,
    agent: n.agent,
    virtual: n.virtual,
    resolved: n.resolved,
  }));
});
const g3dLinks = computed(() => {
  const g = currentGraph.value;
  if (!g) return [];
  return g.edges.map((e) => ({
    source: g.nodes[e.s]!.id,
    target: g.nodes[e.t]!.id,
  }));
});
function colorFor3d(n: G3DNodeInput): string {
  // 插件 nodeColor 同序：聚合 Worker 色优先 → 分类根 → 未解析灰点
  // → MEMORY.md 琥珀 → 普通文件靛蓝。
  if (agentLegend.value && n.agent) {
    return (
      agentLegend.value.find((l) => l.name === n.agent)?.color ?? '#8c8c8c'
    );
  }
  if (n.virtual) return '#ff7f16'; // 分类根（QwenPaw --graph-3d-root 同值）
  if (n.resolved === false) return '#9ca3af'; // 未解析引用灰点（不可点开）
  return n.path === 'MEMORY.md' ? '#f59e0b' : '#6366f1';
}
function isRoot3d(n: G3DNodeInput): boolean {
  return n.virtual === true;
}
function isDirect3d(): boolean {
  return false;
}

// 3D 选中条（节点名 + 出/入链计数——插件 {panel} 的轻量版）
const sel3d = computed(() => {
  const g = currentGraph.value;
  if (!selectedId3d.value || !g) return null;
  const i = g.nodes.findIndex((n) => n.id === selectedId3d.value);
  if (i === -1) return null;
  let out = 0;
  let inn = 0;
  for (const e of g.edges) {
    if (e.s === i) out += 1;
    if (e.t === i) inn += 1;
  }
  return { node: g.nodes[i]!, out, inn };
});

// 3D 节点点击 → 开预览（聚合：`worker::path` 解析；单 Agent：path）
function onOpenNode3d(n: G3DNodeInput) {
  if (n.resolved === false) return; // 未解析灰点不可点开（插件同款）
  const sep = n.id.indexOf('::');
  if (graphMode.value === 'merged' && sep > 0) {
    void openPreview(n.id.slice(sep + 2), n.id.slice(0, sep));
    return;
  }
  if (n.path) void openPreview(n.path);
}

function onSelect2d(p: string, agent?: string) {
  // 分类根/未解析灰点不可点开（与 3D 守卫同款）。
  if (p.startsWith('virtual:')) return;
  const nd = currentGraph.value?.nodes.find((x) => x.path === p);
  if (nd?.resolved === false) return;
  void openPreview(p, agent);
}

function onRefresh() {
  if (!effectiveWorker.value) return;
  void reload(effectiveWorker.value);
  if (graphMode.value === 'merged') void loadMerged();
}

function setGraphMode(mode: 'merged' | 'worker') {
  selectedId3d.value = '';
  graphMode.value = mode;
}
</script>

<template>
  <div class="space-y-4 p-4">
    <SectionHeader
      title="知识库"
      description="集群 Worker 记忆只读视图（workbench 插件同款数据面：Controller Docker 代理）：档案 / 文件 / 日记 memory/** / 知识库 digest/** + wikilink 图谱（2D/3D · 团队聚合）"
      :is-refreshing="loading || graphLoading"
    >
      <template #actions>
        <div class="flex items-center gap-2">
          <select
            class="h-8 max-w-[220px] rounded-md border bg-transparent px-2 text-xs"
            :value="effectiveWorker"
            aria-label="选择 Worker（按团队分组）"
            @change="worker = ($event.target as HTMLSelectElement).value"
          >
            <option v-if="teamGroups.length === 0" value="">
              （无 QwenPaw Worker）
            </option>
            <optgroup
              v-for="g in teamGroups"
              :key="g.team || 'ungrouped'"
              :label="g.team || '未分组'"
            >
              <option v-for="wd in g.workers" :key="wd.name" :value="wd.name">
                {{ wd.name
                }}{{ /leader/i.test(wd.role || '') ? ' · 负责人' : '' }}
              </option>
            </optgroup>
          </select>
          <Button
            variant="ghost"
            size="sm"
            class="h-8 px-2 text-xs"
            :disabled="loading || graphLoading || mergedLoading"
            @click="onRefresh"
          >
            <RefreshCw
              :class="`mr-1 h-3.5 w-3.5 ${loading || graphLoading ? 'animate-spin' : ''}`"
              aria-hidden="true"
            />
            刷新
          </Button>
        </div>
      </template>
    </SectionHeader>

    <div
      v-if="workers && workers.length > 0 && kbWorkers.length === 0"
      class="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-400 flex items-start gap-2"
    >
      <CircleAlert class="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
      <div>
        <p class="font-medium">知识库当前仅支持 QwenPaw 运行时的 Worker</p>
        <p class="text-xs opacity-80 mt-0.5">
          数据面（workspace-files）按 QwenPaw 工作区布局实现；检测到
          {{ workers.length }} 个其他运行时 Worker（openclaw / hermes / copaw /
          openhuman / deepseek-harness）不在列表中。
        </p>
      </div>
    </div>

    <div
      v-if="loadError"
      class="flex items-center gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
    >
      <AlertCircle class="h-4 w-4 shrink-0" aria-hidden="true" />
      {{ loadError }}
    </div>
    <template v-else>
      <!-- 图谱模式行（插件同款：当前 Agent 图谱 | 团队聚合图谱 + 聚合团队选择） -->
      <div class="flex flex-wrap items-center gap-2">
        <div
          class="flex gap-0.5 rounded-md border border-border/60 bg-transparent p-0.5"
        >
          <Button
            :variant="graphMode === 'worker' ? 'secondary' : 'ghost'"
            size="sm"
            class="h-7 px-2 text-xs"
            @click="setGraphMode('worker')"
          >
            当前 Worker 图谱
          </Button>
          <Button
            :variant="graphMode === 'merged' ? 'secondary' : 'ghost'"
            size="sm"
            class="h-7 px-2 text-xs"
            @click="setGraphMode('merged')"
          >
            <Users class="mr-1 h-3 w-3" aria-hidden="true" />
            团队聚合图谱
          </Button>
        </div>
        <select
          v-if="graphMode === 'merged' && teamGroups.length > 0"
          class="h-8 rounded-md border bg-transparent px-2 text-xs"
          :value="effectiveKbTeam"
          aria-label="聚合团队"
          @change="kbTeam = ($event.target as HTMLSelectElement).value"
        >
          <option value="">
            {{ `全部团队（${sortedWorkers.length} Workers）` }}
          </option>
          <option v-for="g in teamGroups" :key="g.team" :value="g.team">
            {{ `${g.team}（${g.workers.length}）` }}
          </option>
        </select>
        <span class="ml-auto text-xs text-muted-foreground">
          {{
            graphMode === 'merged'
              ? `聚合 ${mergedScopeCount} 个 Worker`
              : effectiveWorker || '—'
          }}
        </span>
      </div>

      <div class="grid gap-4 lg:grid-cols-[280px_1fr]">
        <!-- 左：KB 文件树（四分类，常驻——图谱不再占用此格） -->
        <div class="rounded-md border border-border/60 p-2">
          <div class="mb-2 flex items-center gap-2">
            <FileText
              class="h-3.5 w-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <span class="text-xs font-medium">知识文件</span>
            <span class="ml-auto truncate text-xs text-muted-foreground">
              {{ effectiveWorker || '—' }}
            </span>
          </div>
          <div class="space-y-0.5">
            <div
              v-if="groups === null"
              class="flex items-center gap-2 px-1.5 py-1 text-xs text-muted-foreground"
            >
              <Loader2 class="h-3 w-3 animate-spin" aria-hidden="true" />
              加载文件树…
            </div>
            <template v-else>
              <GroupLabel text="档案" />
              <FileRow
                v-for="e in groups.archive"
                :key="e.path"
                :entry="e"
                @file="(p: string) => openPreview(p)"
              />
              <p
                v-if="groups.archive.length === 0"
                class="px-4 py-0.5 text-xs text-muted-foreground/70"
              >
                （无顶层 md）
              </p>
              <GroupLabel text="文件" />
              <FileRow
                v-for="e in groups.files"
                :key="e.path"
                :entry="e"
                @file="(p: string) => openPreview(p)"
              />
              <DirRowReadOnly
                v-for="e in groups.topDirs"
                :key="e.path"
                :entry="e"
              />
              <p
                v-if="groups.files.length === 0 && groups.topDirs.length === 0"
                class="px-4 py-0.5 text-xs text-muted-foreground/70"
              >
                （无）
              </p>
              <div v-for="r in rootDirs" :key="r.root.path">
                <GroupLabel :text="r.label" />
                <button
                  type="button"
                  class="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-xs hover:bg-accent"
                  @click="toggleRoot(r.root.path, r.open)"
                >
                  <FolderOpen
                    v-if="r.open"
                    class="h-3.5 w-3.5"
                    aria-hidden="true"
                  />
                  <Folder v-else class="h-3.5 w-3.5" aria-hidden="true" />
                  <span class="truncate font-medium">{{ r.root.name }}/</span>
                  <Loader2
                    v-if="treeDirsLoading[r.root.path]"
                    class="ml-auto h-3 w-3 animate-spin"
                    aria-hidden="true"
                  />
                </button>
                <template v-if="r.open">
                  <TreeRow
                    v-for="e in r.entries ?? []"
                    :key="e.path"
                    v-model:expanded-map="expanded"
                    :entry="e"
                    :depth="1"
                    :loading="treeDirsLoading"
                    @file="(p: string) => openPreview(p)"
                    @dir="(dir: string) => loadDir(dir)"
                  />
                </template>
              </div>
            </template>
          </div>
        </div>

        <!-- 右：图谱卡（常驻）+ 预览卡（独立下置） -->
        <div class="min-w-0 space-y-4">
          <!-- 图谱卡 -->
          <div class="rounded-md border border-border/60">
            <div
              class="flex flex-wrap items-center gap-2 border-b border-border/60 px-3 py-2"
            >
              <Network
                class="h-3.5 w-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <span class="text-xs font-medium">
                知识图谱（wikilink 引用网络）
              </span>
              <span v-if="currentGraph" class="text-xs text-muted-foreground">
                {{ currentGraph.nodes.length }} 节点 ·
                {{ currentGraph.edges.length }} 边
              </span>
              <span v-if="agentLegend" class="flex items-center gap-2">
                <span
                  v-for="l in agentLegend"
                  :key="l.name"
                  class="inline-flex items-center gap-1 text-xs text-muted-foreground"
                >
                  <span
                    class="inline-block h-2 w-2 rounded-full"
                    :style="{ background: l.color }"
                  ></span>
                  {{ l.name }}
                </span>
              </span>
              <span v-else class="text-xs text-muted-foreground">
                → 引用方向
              </span>
              <div class="ml-auto flex items-center gap-1">
                <div
                  class="flex gap-0.5 rounded-md border border-border/60 p-0.5"
                >
                  <Button
                    :variant="viewMode === '3d' ? 'secondary' : 'ghost'"
                    size="sm"
                    class="h-6 px-2 text-xs"
                    @click="viewMode = '3d'"
                  >
                    3D
                  </Button>
                  <Button
                    :variant="viewMode === '2d' ? 'secondary' : 'ghost'"
                    size="sm"
                    class="h-6 px-2 text-xs"
                    @click="viewMode = '2d'"
                  >
                    2D
                  </Button>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  class="h-7 px-2 text-xs"
                  @click="graphVisible = !graphVisible"
                >
                  {{ graphVisible ? '收起' : '展开' }}
                </Button>
              </div>
            </div>
            <div v-if="graphVisible" class="p-3">
              <div
                v-if="currentLoading"
                class="flex h-[280px] items-center justify-center gap-2 text-xs text-muted-foreground"
              >
                <Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
                {{
                  graphMode === 'merged'
                    ? `构建团队聚合图谱（${mergedScopeCount} 个 Worker，抓取 ≤${MAX_MERGED_FILES} 个 md 文件）…`
                    : `构建 wikilink 图谱（抓取 ≤${MAX_GRAPH_FILES} 个 md 文件）…`
                }}
              </div>
              <div
                v-else-if="!currentGraph || currentGraph.nodes.length === 0"
                class="flex h-[280px] items-center justify-center text-xs text-muted-foreground"
              >
                {{
                  graphMode === 'merged'
                    ? '团队内暂无知识库文件'
                    : '点「刷新」加载图谱'
                }}
              </div>
              <template v-else-if="viewMode === '3d'">
                <KnowledgeGraph3D
                  :nodes="g3dNodes"
                  :links="g3dLinks"
                  :color-for="colorFor3d"
                  :is-root="isRoot3d"
                  :is-direct="isDirect3d"
                  :height="480"
                  @open-node="onOpenNode3d"
                  @select="(id: string) => (selectedId3d = id)"
                  @exit3d="viewMode = '2d'"
                />
                <div
                  v-if="sel3d"
                  class="mt-1 px-1 text-xs text-muted-foreground"
                >
                  选中：<span class="font-medium text-foreground">{{
                    sel3d.node.label
                  }}</span>
                  <span v-if="sel3d.node.agent" class="ml-1 font-mono text-xs">
                    {{ sel3d.node.agent }}
                  </span>
                  <span class="ml-2">
                    出链 {{ sel3d.out }} · 入链 {{ sel3d.inn }}
                  </span>
                  <span class="ml-2">点节点打开预览 · 点空白取消选中</span>
                </div>
              </template>
              <div v-else class="h-[420px]">
                <KnowledgeGraph
                  :nodes="currentGraph.nodes"
                  :edges="currentGraph.edges"
                  :pos="currentGraph.pos"
                  :size="currentGraph.size"
                  :blocks="currentGraph.blocks"
                  :view="currentGraph.view"
                  :sector-of="currentGraph.sectorOf"
                  :hubs="currentGraph.hubs"
                  :agent-palette="agentLegend ?? undefined"
                  @select="onSelect2d"
                />
              </div>
            </div>
          </div>

          <!-- 预览卡（独立——图谱卡永不消失；点节点/文件只更新此卡） -->
          <div
            class="flex min-h-[140px] flex-col rounded-md border border-border/60"
          >
            <div
              class="flex items-center gap-2 border-b border-border/60 px-3 py-2"
            >
              <FileText
                class="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span class="truncate text-xs font-medium">
                {{ preview ? preview.path : '预览' }}
              </span>
              <span
                v-if="preview && preview.worker !== effectiveWorker"
                class="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground"
              >
                {{ preview.worker }}
              </span>
              <Button
                v-if="
                  preview && !previewLoading && !previewError && previewText
                "
                variant="ghost"
                size="sm"
                class="ml-auto h-6 px-1.5 text-xs"
                @click="downloadFile(preview.worker, preview.path)"
              >
                <Download class="mr-1 h-3 w-3" aria-hidden="true" />
                下载
              </Button>
            </div>
            <div class="max-h-[560px] flex-1 overflow-auto p-4">
              <p
                v-if="!preview"
                class="py-6 text-center text-xs text-muted-foreground"
              >
                点击左侧文件查看内容，或点图谱节点直接打开（预览与图谱相互独立）
              </p>
              <div
                v-else-if="previewLoading"
                class="flex items-center gap-2 text-xs text-muted-foreground"
              >
                <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                读取中（分块 ≤{{ (MAX_CHUNKS * CHUNK) / 1024 }}KB）…
              </div>
              <p v-else-if="previewError" class="text-xs text-red-600">
                {{ previewError }}
              </p>
              <template v-else-if="previewText">
                <MarkdownMessage
                  v-if="preview.path.toLowerCase().endsWith('.md')"
                  :content="previewText"
                />
                <pre v-else class="whitespace-pre-wrap text-xs">{{
                  previewText
                }}</pre>
              </template>
              <p v-else class="py-4 text-center text-xs text-muted-foreground">
                （空文件）
              </p>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
