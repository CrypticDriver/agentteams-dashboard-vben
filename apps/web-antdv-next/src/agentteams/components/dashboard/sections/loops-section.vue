<script setup lang="ts">
import type { LoopDefinition, LoopEdge, LoopNode } from '@/lib/loop-definition';

// 循环（PRD F5）：模板库 / 我的循环（本地草稿）/ 运行实例 + 画布编排、预演、
// 存草稿、发布（写绑定空间的状态事件）、回滚、导入导出 JSON。
import type { StoredLoopDraft } from './loops-section';

import {
  computed,
  defineAsyncComponent,
  h,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue';

import SectionHeader from '@/components/dashboard/section-header.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { currentHashParams, onHashChange } from '@/core/router-bridge';
import { toast } from '@/core/toast';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import {
  getProjectWorkflow,
  listProjects,
} from '@/lib/agentteams-projects-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { capabilityNote, useCapabilityStore } from '@/lib/capability-probe';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import {
  canPublish,
  canRollback,
  isValidLoopDefinition,
  LOOP_STATE_EVENT,
  LOOP_TEMPLATES,
  templateToDraft,
} from '@/lib/loop-definition';
import { useMatrixStore } from '@/lib/matrix-store';
import { matrixProxyFetch } from '@/lib/matrix-write';
import { useSectionStore } from '@/lib/section-store';
import {
  CircleAlert,
  Download,
  Library,
  ListChecks,
  Play,
  RotateCcw,
  Save,
  Send,
  Upload,
} from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';

import { readDrafts, writeDrafts } from './loops-section';
import LoopDryRunDialog from './loops/loop-dry-run-dialog.vue';

// 画布按需分包（§8.4）：主 bundle 零画布字节（原版 lazy + Suspense fallback）。
const LoopCanvas = defineAsyncComponent({
  loader: () => import('./loops/loop-canvas.vue'),
  loadingComponent: {
    render: () =>
      h(
        'div',
        {
          class:
            'h-[480px] flex items-center justify-center text-sm text-muted-foreground',
        },
        '加载画布…',
      ),
  },
  delay: 0,
  suspensible: false,
});

/** 向房间写循环定义（复用 state-event BFF；管理员）。 */
async function publishLoopToRoom(
  roomId: string,
  def: LoopDefinition,
): Promise<void> {
  // state-event BFF 只接受 com.agentteams.* 前缀 —— 循环定义直接复用。
  const res = await matrixProxyFetch(
    `/api/matrix/rooms/${encodeURIComponent(roomId)}/state-event`,
    {
      method: 'POST',
      body: JSON.stringify({
        eventType: LOOP_STATE_EVENT,
        stateKey: `loop:${def.id}:v${def.version}`,
        content: def,
      }),
    },
  );
  if (!res.ok) {
    const detail = (await res.json().catch(() => null)) as null | {
      error?: string;
    };
    throw new Error(detail?.error ?? `发布失败（${res.status}）`);
  }
}

const userLevel = useAgentTeamsStore((s) => s.userLevel);
const currentUserId = useMatrixStore((s) => s.userId);
const roomMeta = useRoomMetaStore((s) => s.meta);
const loopsWrite = useCapabilityStore((s) => s.loopsWrite);

const drafts = shallowRef<StoredLoopDraft[]>([]);
const selectedId = ref<null | string>(null);
const editing = shallowRef<LoopDefinition | null>(null);
const bindRoomId = ref('');
const dryRunOpen = ref(false);

// 命令面板深链（`#workbench/loop?loop=<id>`）：草案从 localStorage 载入后才能
// 对得上目标；已在循环页里再次搜索时靠（虚拟）hashchange 重跑一遍。
function applyDeepLink() {
  const target = currentHashParams()?.get('loop');
  if (!target) return;
  if (drafts.value.some((d) => d.id === target)) selectedId.value = target;
}

let offHashChange: (() => void) | null = null;

onMounted(() => {
  // F5.6：进入循环域即探测 loops 写能力（404=未接通 → 降级徽标）。
  void useCapabilityStore.getState().probeLoops();
  drafts.value = readDrafts();
  offHashChange = onHashChange(applyDeepLink);
});

onBeforeUnmount(() => {
  offHashChange?.();
  offHashChange = null;
});

watch(drafts, applyDeepLink, { immediate: true });

const roomOptions = computed(() =>
  Object.entries(roomMeta.value)
    .filter(([, meta]) => Boolean(meta.roomName))
    .map(([id, meta]) => ({ id, name: meta.roomName as string })),
);

const selected = computed(
  () => drafts.value.find((d) => d.id === selectedId.value) ?? null,
);

watch(selected, (next) => {
  editing.value = next?.definition ?? null;
});

function persistDrafts(next: StoredLoopDraft[]) {
  drafts.value = next;
  writeDrafts(next);
}

function instantiateTemplate(tpl: (typeof LOOP_TEMPLATES)[number]) {
  const def = templateToDraft(tpl, currentUserId.value ?? 'unknown');
  const stored: StoredLoopDraft = {
    id: `${def.id}-${Date.now().toString(36)}`,
    name: def.name,
    definition: def,
  };
  persistDrafts([stored, ...drafts.value]);
  selectedId.value = stored.id;
  toast.success(`已从模板创建草稿：${def.name}`);
}

function saveDraft() {
  const current = editing.value;
  const sel = selected.value;
  if (!current || !sel) return;
  const next = drafts.value.map((d) =>
    d.id === sel.id
      ? {
          ...d,
          name: current.name,
          definition: { ...current, status: 'draft' as const },
        }
      : d,
  );
  persistDrafts(next);
  toast.success('草稿已保存');
}

async function publish() {
  const current = editing.value;
  const sel = selected.value;
  if (!current || !sel) return;
  if (userLevel.value < 3) {
    toast.error('发布/回滚仅管理员可操作（PRD §7.2）');
    return;
  }
  const check = canPublish(current);
  if (!check.ok) {
    toast.error(check.reason ?? '无法发布');
    return;
  }
  if (!bindRoomId.value) {
    toast.error('请先选择绑定空间（发布以房间状态事件存储）');
    return;
  }
  const version: LoopDefinition = {
    ...current,
    status: 'published',
    publishedBy: currentUserId.value ?? 'unknown',
    publishedAt: Date.now(),
  };
  // 与原版一致：回写用的是发起发布那一刻的草稿列表。
  const snapshot = drafts.value;
  try {
    await publishLoopToRoom(bindRoomId.value, version);
    const next = snapshot.map((d) =>
      d.id === sel.id ? { ...d, definition: version } : d,
    );
    persistDrafts(next);
    toast.success(`已发布 v${version.version} 到绑定空间`);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '发布失败');
  }
}

function rollback() {
  const current = editing.value;
  const sel = selected.value;
  if (!current || !sel) return;
  if (userLevel.value < 3) {
    toast.error('发布/回滚仅管理员可操作（PRD §7.2）');
    return;
  }
  const check = canRollback(current);
  if (!check.ok) {
    toast.error(check.reason ?? '无法回滚');
    return;
  }
  const nextVersion = current.version + 1;
  const rolledBackDef: LoopDefinition = {
    ...current,
    version: nextVersion,
    status: 'rolled_back',
    updatedAt: Date.now(),
    updatedBy: currentUserId.value ?? 'unknown',
  };
  const next = drafts.value.map((d) =>
    d.id === sel.id
      ? { ...d, name: rolledBackDef.name, definition: rolledBackDef }
      : d,
  );
  persistDrafts(next);
  editing.value = rolledBackDef;
  toast.success(`已回滚至版本 v${nextVersion}（状态已标记为已回滚）`);
}

function exportJson() {
  const current = editing.value;
  if (!current) return;
  const blob = new Blob([JSON.stringify(current, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${current.id}-v${current.version}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importJson(file: File) {
  // 与原版一致：回调里用的是发起导入那一刻的草稿列表。
  const snapshot = drafts.value;
  void file.text().then((text) => {
    try {
      const parsed = JSON.parse(text) as LoopDefinition;
      if (!isValidLoopDefinition(parsed)) throw new Error('结构校验失败');
      const stored: StoredLoopDraft = {
        id: `${parsed.id}-import-${Date.now().toString(36)}`,
        name: parsed.name,
        definition: { ...parsed, status: 'draft', version: 1 },
      };
      persistDrafts([stored, ...snapshot]);
      selectedId.value = stored.id;
      toast.success(`已导入：${parsed.name}（导入为 v1 草稿）`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '导入失败');
    }
  });
}

function onImportChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) importJson(file);
  input.value = '';
}

const rooms = computed(() =>
  roomOptions.value.length > 0
    ? roomOptions.value
    : Object.keys(roomMeta.value).map((id) => ({ id, name: id })),
);

// ── F5.4 运行实例：项目列表 + 从历史运行另存为循环（F5.5 复用）──
const showRuns = ref(false);
const projectsQuery = useQuery({
  queryKey: ['loops-run-instances'],
  queryFn: () => listProjects(),
  enabled: showRuns,
  refetchInterval: 15_000,
  staleTime: 5000,
});
const runsLoading = projectsQuery.isLoading;
const runProjects = computed(() => projectsQuery.data.value?.projects);

async function saveRunAsLoop(runId: string, teamId?: string) {
  // 与原版一致：回调里用的是点击那一刻的草稿列表。
  const snapshot = drafts.value;
  try {
    const wf = await getProjectWorkflow(runId, { includeTasks: true, teamId });
    const nodesById = new Map(wf.nodes.map((n) => [n.id, n]));
    const loopNodes: LoopNode[] = wf.nodes.map((n) => ({
      id: n.id,
      type: n.id === 'start' ? 'start' : n.id === 'end' ? 'end' : 'agent',
      label: n.name || n.id,
      ...(n.assignee ? { assignee: n.assignee } : {}),
    }));
    const loopEdges: LoopEdge[] = wf.edges.map((e, i) => ({
      id: `e${i}`,
      source: e.source,
      target: e.target,
      ...(e.conditional === true ? { conditional: true } : {}),
    }));
    if (!nodesById.has('start')) {
      loopNodes.unshift({ id: 'start', type: 'start', label: '开始' });
    }
    if (!nodesById.has('end')) {
      loopNodes.push({ id: 'end', type: 'end', label: '结束' });
    }
    const def: LoopDefinition = {
      id: `loop-${runId}`,
      name: `${wf.title || runId}（来自运行）`,
      description: '从历史项目运行另存的循环草稿（F5.5）',
      version: 1,
      status: 'draft',
      nodes: loopNodes,
      edges: loopEdges,
      updatedAt: Date.now(),
      updatedBy: currentUserId.value ?? 'unknown',
    };
    if (!isValidLoopDefinition(def)) throw new Error('生成的循环结构不合法');
    const stored = { id: def.id, name: def.name, definition: def };
    persistDrafts([stored, ...snapshot]);
    selectedId.value = stored.id;
    showRuns.value = false;
    toast.success(`已另存为循环草稿：${def.name}`);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '另存失败');
  }
}

function openRunInTaskCenter(runId: string, teamId?: string) {
  useHitlInboxStore
    .getState()
    .setPendingProjectKey({ id: runId, ...(teamId ? { team: teamId } : {}) });
  useSectionStore.getState().setActiveSection('tasks');
}

function renameEditing(name: string) {
  if (!editing.value) return;
  editing.value = { ...editing.value, name };
}

function onCanvasChange(next: LoopDefinition) {
  editing.value = next;
}

function onBindRoomChange(event: Event) {
  bindRoomId.value = (event.target as HTMLSelectElement).value;
}

function editingStatusLabel(def: LoopDefinition): string {
  if (def.status === 'published') return '已发布';
  if (def.status === 'rolled_back') return '已回滚';
  return '草稿';
}
</script>

<template>
  <div class="space-y-4">
    <SectionHeader
      title="循环"
      description="流程画一次，复用无数次 —— 定义/发布/复用由 Dashboard 承载，执行由上游 Controller 运行"
    />

    <!-- F5.6 能力徽标（§7.4 降级可见）：loops 写接口未接通时常显 -->
    <div
      v-if="!loopsWrite"
      class="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400"
    >
      <CircleAlert class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{{ capabilityNote('loopsWrite') }}</span>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4">
      <!-- 左栏：模板库 + 我的循环 -->
      <div class="space-y-3">
        <Card class="py-3">
          <CardContent class="px-3 space-y-2">
            <p
              class="text-xs font-semibold text-muted-foreground flex items-center gap-1.5"
            >
              <Library class="h-3.5 w-3.5" aria-hidden="true" />
              模板库
            </p>
            <button
              v-for="tpl in LOOP_TEMPLATES"
              :key="tpl.id"
              type="button"
              class="w-full text-left rounded-md border border-border/60 hover:border-sky-500/40 hover:bg-accent/50 px-2.5 py-1.5 transition-colors"
              @click="instantiateTemplate(tpl)"
            >
              <span class="block text-xs font-medium">{{ tpl.name }}</span>
              <span class="block text-xs text-muted-foreground truncate">
                {{ tpl.description }}
              </span>
            </button>
          </CardContent>
        </Card>

        <Card class="py-3">
          <CardContent class="px-3 space-y-2">
            <div class="flex items-center justify-between">
              <p class="text-xs font-semibold text-muted-foreground">
                我的循环（{{ drafts.length }}）
              </p>
              <label
                class="cursor-pointer text-xs text-muted-foreground hover:text-foreground flex items-center gap-1"
              >
                <Upload class="h-3 w-3" aria-hidden="true" />
                导入
                <input
                  type="file"
                  accept="application/json"
                  class="hidden"
                  @change="onImportChange"
                />
              </label>
            </div>
            <button
              v-for="d in drafts"
              :key="d.id"
              type="button"
              :class="`w-full text-left rounded-md border px-2.5 py-1.5 transition-colors ${
                selectedId === d.id
                  ? 'border-sky-500/60 bg-sky-500/10'
                  : 'border-border/60 hover:bg-accent/50'
              }`"
              @click="selectedId = d.id"
            >
              <span class="flex items-center justify-between gap-2">
                <span class="text-xs font-medium truncate">{{ d.name }}</span>
                <Badge variant="outline" class="text-xs shrink-0">
                  v{{ d.definition.version }} ·
                  {{ d.definition.status === 'published' ? '已发布' : '草稿' }}
                </Badge>
              </span>
            </button>
            <p v-if="drafts.length === 0" class="text-xs text-muted-foreground">
              从模板一键实例化，或导入 JSON 定义。
            </p>
          </CardContent>
        </Card>

        <!-- F5.4 运行实例（P0 只读子项）：项目列表 → 任务中心详情 / 另存为循环 -->
        <Card class="py-3">
          <CardContent class="px-3 space-y-2">
            <button
              type="button"
              class="w-full flex items-center justify-between text-xs font-semibold text-muted-foreground"
              @click="showRuns = !showRuns"
            >
              <span class="flex items-center gap-1.5">
                <ListChecks class="h-3.5 w-3.5" aria-hidden="true" />
                运行实例
              </span>
              <span class="text-xs">{{ showRuns ? '收起' : '展开' }}</span>
            </button>
            <div v-if="showRuns" class="space-y-1">
              <p v-if="runsLoading" class="text-xs text-muted-foreground">
                加载运行…
              </p>
              <div
                v-for="p in runProjects?.slice(0, 10)"
                :key="p.project_id"
                class="rounded-md border border-border/60 px-2 py-1.5"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs font-medium truncate">
                    {{ p.title }}
                  </span>
                  <Badge variant="outline" class="text-xs shrink-0">
                    {{ p.status }}
                  </Badge>
                </div>
                <div class="mt-1 flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    class="h-5 px-1.5 text-xs"
                    @click="openRunInTaskCenter(p.project_id, p.team_id)"
                  >
                    详情
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    class="h-5 px-1.5 text-xs"
                    @click="void saveRunAsLoop(p.project_id, p.team_id)"
                  >
                    另存为循环
                  </Button>
                </div>
              </div>
              <p
                v-if="runProjects?.length === 0"
                class="text-xs text-muted-foreground"
              >
                暂无运行中的项目。
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <!-- 右栏：画布 + 工具栏 -->
      <Card class="py-3">
        <CardContent class="px-3 space-y-3">
          <div
            v-if="!editing"
            class="flex h-[480px] items-center justify-center text-sm text-muted-foreground"
          >
            从左侧选择一个循环，或从模板库实例化开始编排。
          </div>
          <template v-else>
            <div class="flex items-center gap-2 flex-wrap">
              <Input
                :value="editing.name"
                class="h-8 w-56 text-sm"
                aria-label="循环名称"
                @update:value="renameEditing"
              />
              <Badge variant="outline" class="text-xs">
                v{{ editing.version }} · {{ editingStatusLabel(editing) }}
              </Badge>
              <span class="ml-auto flex items-center gap-1.5 flex-wrap">
                <Button
                  variant="outline"
                  size="sm"
                  class="h-7 gap-1 text-xs"
                  title="推演拓扑流转与步骤仿真"
                  @click="dryRunOpen = true"
                >
                  <Play class="h-3 w-3" aria-hidden="true" />
                  预演
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  class="h-7 gap-1 text-xs"
                  @click="saveDraft"
                >
                  <Save class="h-3 w-3" aria-hidden="true" />
                  存草稿
                </Button>
                <select
                  :value="bindRoomId"
                  class="h-7 rounded-md border border-border/60 bg-background/60 px-1.5 text-xs"
                  aria-label="绑定空间"
                  @change="onBindRoomChange"
                >
                  <option value="">绑定空间…</option>
                  <option v-for="r in rooms" :key="r.id" :value="r.id">
                    {{ r.name }}
                  </option>
                </select>
                <Button
                  variant="outline"
                  size="sm"
                  class="h-7 gap-1 text-xs"
                  :disabled="userLevel < 3"
                  :title="
                    userLevel < 3
                      ? '发布/回滚仅管理员（§7.2）'
                      : '发布为不可变版本（写入绑定空间状态事件）'
                  "
                  @click="void publish()"
                >
                  <Send class="h-3 w-3" aria-hidden="true" />
                  发布
                </Button>
                <Button
                  v-if="editing.status === 'published' && editing.version > 1"
                  variant="outline"
                  size="sm"
                  class="h-7 gap-1 text-xs border-amber-500/40 text-amber-600 dark:text-amber-400"
                  :disabled="userLevel < 3"
                  title="回滚到上一个稳定版本并生成新版本记号"
                  @click="rollback"
                >
                  <RotateCcw class="h-3 w-3" aria-hidden="true" />
                  回滚
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  class="h-7 gap-1 text-xs"
                  @click="exportJson"
                >
                  <Download class="h-3 w-3" aria-hidden="true" />
                  导出 JSON
                </Button>
              </span>
            </div>

            <LoopCanvas
              :definition="editing"
              :read-only="false"
              @change="onCanvasChange"
            />

            <p class="text-xs text-muted-foreground">
              节点：蓝色 A=Agent · 黄 人=人工 · 紫 审=审查 ·
              虚线动画连线=条件退回路由； 拖动节点微调布局（自动保存在
              definition.layout）。发布后版本不可变，修改请从模板重新实例化。
            </p>

            <LoopDryRunDialog
              :definition="editing"
              :open="dryRunOpen"
              @update:open="dryRunOpen = $event"
            />
          </template>
        </CardContent>
      </Card>
    </div>
  </div>
</template>
