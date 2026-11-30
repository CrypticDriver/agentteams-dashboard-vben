<script setup lang="ts">
import type {
  CreateWorkerRequest,
  UpdateWorkerRequest,
  WorkerResponse,
} from '@/lib/agentteams-api';

import type { SyncingSkillsState } from './workers-section';
import type { BulkAction } from './workers/worker-bulk-bar';
import type { AgentSpecTemplateOption } from './workers/worker-create-dialog';
import type { WorkerEditForm } from './workers/worker-edit-dialog';
import type { SortKey } from './workers/worker-types';
import type { WorkerUploadResult } from './workers/worker-upload-dialog';

import { computed, onBeforeUnmount, ref, watch } from 'vue';

import ApiErrorState from '@/components/dashboard/api-error-state.vue';
import ConfirmDeleteDialog from '@/components/dashboard/confirm-delete-dialog.vue';
import ResourceListMenu from '@/components/dashboard/resource-list-menu.vue';
import SectionHeader from '@/components/dashboard/section-header.vue';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/core/toast';
import {
  useCreateWorker,
  useDeleteWorker,
  useEnsureReadyWorker,
  useSleepWorker,
  useUpdateWorker,
  useWakeWorker,
} from '@/hooks/use-agentteams-mutations';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useModelSelection } from '@/hooks/use-model-selection';
import { agentteamsApi } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { describeWorkerDeleteError, formatErrorMessage } from '@/lib/api-error';
import {
  buildModelBindings,
  hasUnavailableModelAliases,
} from '@/lib/model-bindings';
import { openChatRoom } from '@/lib/open-chat-room';
import { isLegacyCopaw, rejectCopawCreate } from '@/lib/runtime-options';
import { useSearch } from '@/lib/search-context';
import { useViewMode } from '@/lib/use-view-mode';
import {
  AlertCircle,
  ArrowUpDown,
  CheckCircle,
  CheckSquare,
  LayoutGrid,
  List,
  Loader2,
  Plus,
  Rows3,
  Square,
  X,
  XCircle,
} from '@lucide/vue';

import {
  arraysEqual,
  DELETE_REFRESH_INTERVAL_MS,
  DELETE_REFRESH_TIMEOUT_MS,
  mcpServersEqual,
  runtimeModelUpdateMessage,
  skillChipClass,
} from './workers-section';
import EmptyState from './workers-section-empty-state.vue';
import WorkersSkeleton from './workers-section-skeleton.vue';
import WorkerBulkConfirm from './workers/worker-bulk-bar-confirm.vue';
import WorkerBulkBar from './workers/worker-bulk-bar.vue';
import WorkerCard from './workers/worker-card.vue';
import WorkerConfigDialog from './workers/worker-config-dialog.vue';
import WorkerCreateDialog from './workers/worker-create-dialog.vue';
import WorkerDetailDialog from './workers/worker-detail-dialog.vue';
import WorkerDrawer from './workers/worker-drawer.vue';
import WorkerEditDialog from './workers/worker-edit-dialog.vue';
import WorkerPagination from './workers/worker-pagination.vue';
import {
  filterWorkers,
  groupWorkersByTeam,
  paginateWorkers,
  sortWorkers,
} from './workers/worker-selectors';
import WorkerTable from './workers/worker-table.vue';
import { ITEMS_PER_PAGE, SORT_OPTIONS } from './workers/worker-types';
import WorkerUploadDialog from './workers/worker-upload-dialog.vue';

const VIEW_MODES = [
  { value: 'card', label: '卡片', icon: LayoutGrid },
  { value: 'table', label: '表格', icon: List },
  { value: 'compact', label: '紧凑', icon: Rows3 },
] as const;

const {
  data: workers,
  isLoading,
  isError,
  refetch,
  isRefetching,
} = useWorkers();
const isConnected = useAgentTeamsStore((s) => s.isConnected);
const userLevel = useAgentTeamsStore((s) => s.userLevel);
const { searchQuery } = useSearch();
const createWorker = useCreateWorker();
const deleteWorker = useDeleteWorker();
const wakeWorker = useWakeWorker();
const sleepWorker = useSleepWorker();
const ensureReadyWorker = useEnsureReadyWorker();
const updateWorker = useUpdateWorker();
const { isPending: createPending } = createWorker;
const { isPending: deletePending } = deleteWorker;
const { isPending: wakePending } = wakeWorker;
const { isPending: sleepPending } = sleepWorker;
const { isPending: ensureReadyPending } = ensureReadyWorker;
const { isPending: updatePending } = updateWorker;
const isActionPending = computed(
  () => wakePending.value || sleepPending.value || ensureReadyPending.value,
);
// Soft model alias validation (embedded mode): warn but allow submit.
const {
  options: modelOptions,
  providers,
  aiRoutes,
  sessionIssue,
} = useModelSelection();

const createOpen = ref(false);
const deleteTarget = ref<null | string>(null);
const detailWorker = ref<null | WorkerResponse>(null);
const drawerWorker = ref<null | WorkerResponse>(null);
const restartingWorker = ref<null | string>(null);
const editWorker = ref<null | WorkerResponse>(null);
const loadingWorker = ref<null | string>(null);
let detailRequest = 0;
onBeforeUnmount(() => {
  detailRequest++;
});
const uploadOpen = ref(false);
const configOpen = ref(false);
const uploading = ref(false);
const uploadResult = ref<null | WorkerUploadResult>(null);
const syncingSkills = ref<null | SyncingSkillsState>(null);
const configText = ref('');
const configError = ref<null | string>(null);

const { viewMode, handleViewModeChange } = useViewMode(
  'card',
  'agentteams:workers-view-mode',
);
const sortKey = ref<SortKey>('name');
const currentPage = ref(1);

const selectedWorkers = ref<Set<string>>(new Set());
const bulkAction = ref<BulkAction | null>(null);
const deletingWorkerNames = ref<Set<string>>(new Set());
const deleteError = ref<null | { message: string; worker: string }>(null);
// 标题与原因之间不能有空白，标题拼成一个值、原因放进 <template>，
// 这样格式化工具折行时不会在两者之间插入空格。
const deleteErrorTitle = computed(() =>
  deleteError.value ? `Worker "${deleteError.value.worker}" 删除失败：` : '',
);

const newWorker = ref<CreateWorkerRequest>({ name: '', runtime: 'openclaw' });
const editForm = ref<WorkerEditForm>({});
const upgradeTarget = ref<null | WorkerResponse>(null);
const agentSpecs = ref<AgentSpecTemplateOption[]>([]);
// modelOptions 来自 useModelSelection（上方）——同源单一实现。

const filtered = computed(() =>
  filterWorkers(workers.value, searchQuery.value),
);
const sorted = computed(() => sortWorkers(filtered.value, sortKey.value));
const page = computed(() =>
  paginateWorkers(sorted.value, currentPage.value, ITEMS_PER_PAGE),
);
const cardGroups = computed(() => groupWorkersByTeam(sorted.value));

// Reset to first page when filters change
watch(
  [searchQuery, sortKey],
  () => {
    currentPage.value = 1;
  },
  { flush: 'sync' },
);

function toggleSelect(name: string) {
  const next = new Set(selectedWorkers.value);
  if (next.has(name)) next.delete(name);
  else next.add(name);
  selectedWorkers.value = next;
}

function selectAll() {
  const availableNames = filtered.value
    .filter((worker) => !deletingWorkerNames.value.has(worker.name))
    .map((worker) => worker.name);
  selectedWorkers.value = new Set(availableNames);
}

function deselectAll() {
  selectedWorkers.value = new Set();
}

function markWorkersDeleting(names: string[]) {
  deletingWorkerNames.value = new Set([...deletingWorkerNames.value, ...names]);
  selectedWorkers.value = new Set(
    [...selectedWorkers.value].filter((name) => !names.includes(name)),
  );
}

function clearWorkerDeleting(name: string) {
  if (!deletingWorkerNames.value.has(name)) return;
  const next = new Set(deletingWorkerNames.value);
  next.delete(name);
  deletingWorkerNames.value = next;
}

async function waitForWorkersToDisappear(names: string[]) {
  let remaining = names;
  const deadline = Date.now() + DELETE_REFRESH_TIMEOUT_MS;

  while (remaining.length > 0 && Date.now() < deadline) {
    const result = await refetch();
    const listedNames = new Set(
      (result.data ?? []).map((worker) => worker.name),
    );
    const removed = remaining.filter((name) => !listedNames.has(name));
    removed.forEach((name) => clearWorkerDeleting(name));
    remaining = remaining.filter((name) => listedNames.has(name));

    if (remaining.length > 0) {
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, DELETE_REFRESH_INTERVAL_MS);
      });
    }
  }

  remaining.forEach((name) => clearWorkerDeleting(name));
  return remaining;
}

function handleBulkAction() {
  const action = bulkAction.value;
  if (!action || selectedWorkers.value.size === 0) return;
  const names = [...selectedWorkers.value].filter(
    (name) => !deletingWorkerNames.value.has(name),
  );
  if (names.length === 0) return;
  switch (action) {
    case 'delete': {
      markWorkersDeleting(names);
      let settled = 0;
      let failed = 0;
      const accepted: string[] = [];
      names.forEach((name) =>
        deleteWorker.mutate(name, {
          onSuccess: () => {
            accepted.push(name);
            deleteError.value = null;
          },
          onError: (err) => {
            failed += 1;
            clearWorkerDeleting(name);
            deleteError.value = {
              worker: name,
              message: describeWorkerDeleteError(err, name),
            };
          },
          onSettled: () => {
            settled += 1;
            if (settled === names.length) {
              if (accepted.length === 0) {
                toast.error(`删除失败 ${failed} 个 Worker`);
                return;
              }
              void waitForWorkersToDisappear(accepted).then((remaining) => {
                const removed = accepted.length - remaining.length;
                if (remaining.length === 0) {
                  toast.success(`已删除 ${removed} 个 Worker`);
                } else {
                  toast.warning(
                    `${removed} 个 Worker 已移除，${remaining.length} 个仍在等待 Controller 完成删除`,
                  );
                }
                if (failed > 0) toast.error(`删除失败 ${failed} 个 Worker`);
              });
            }
          },
        }),
      );
      break;
    }
    case 'sleep': {
      names.forEach((name) => sleepWorker.mutate(name));
      toast.success(`已发送 ${names.length} 个休眠指令`);
      break;
    }
    case 'wake': {
      names.forEach((name) => wakeWorker.mutate(name));
      toast.success(`已发送 ${names.length} 个唤醒指令`);
      break;
    }
  }
  selectedWorkers.value = new Set();
  bulkAction.value = null;
}

async function handleExport() {
  try {
    // Export is an explicit bulk-detail operation, not the polling snapshot.
    const data = JSON.stringify(await agentteamsApi.listWorkers(), null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agentteams-workers-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Workers 数据已导出');
  } catch {
    toast.error('Workers 数据导出失败，请重试');
  }
}

// Soft model alias validation (embedded mode): warn but allow submit.
// If the requested alias cannot be resolved through any configured AiRoute,
// surface a toast.warning so the user knows the worker may fail to call LLMs,
// but still let the mutation go through.
function warnIfModelAliasUnbound(model: string | undefined) {
  // F9②：会话不可用时数据未加载 ≠ 未配置——不误报"无可解析绑定"。
  if (!model || sessionIssue.value || !aiRoutes.value || !providers.value)
    return;
  const bindings = buildModelBindings([model], aiRoutes.value, providers.value);
  if (hasUnavailableModelAliases([model], bindings)) {
    toast.warning(
      `请求模型别名 "${model}" 在当前 AI 路由中无可解析绑定，Worker 调用 LLM 可能失败。请在「AI 网关」中配置对应路由。`,
    );
  }
}

function patchSyncingSkills(
  patch: (prev: SyncingSkillsState) => SyncingSkillsState,
) {
  if (syncingSkills.value) syncingSkills.value = patch(syncingSkills.value);
}

async function syncWorkerSkills(workerName: string, skillNames: string[]) {
  if (skillNames.length === 0) return;

  let existing: string[] = [];
  try {
    const res = await agentteamsApi.listWorkerSkills(workerName);
    existing = res.skills || [];
  } catch {
    // if we can't fetch, sync all to be safe
  }

  const newSkills = skillNames.filter((s) => !existing.includes(s));
  if (newSkills.length === 0) return;

  syncingSkills.value = {
    workerName,
    skills: newSkills,
    done: [],
    failed: [],
    specFailed: [],
  };

  const targetWorker = workers.value?.find((w) => w.name === workerName);
  const uploadedSkillNames: string[] = [];

  // Phase 1: upload all skills without restarting. A failed upload must
  // not leak into spec.skills.
  for (const skillName of newSkills) {
    try {
      let file: File;
      try {
        file = await agentteamsApi.downloadSkill(skillName);
      } catch {
        file = await agentteamsApi.downloadNacosSkill(skillName);
      }
      const res = await agentteamsApi.uploadWorkerSkill(
        workerName,
        file,
        targetWorker?.runtime,
        { restart: false },
      );
      patchSyncingSkills((prev) => ({
        ...prev,
        done: [...prev.done, skillName],
      }));
      uploadedSkillNames.push(res.skillName);
    } catch {
      patchSyncingSkills((prev) => ({
        ...prev,
        failed: [...prev.failed, skillName],
      }));
      toast.warning(`技能 "${skillName}" 安装失败，已跳过`);
    }
  }

  if (uploadedSkillNames.length === 0) {
    syncingSkills.value = null;
    return;
  }

  // Phase 2: update spec.skills, idempotently and against the freshest
  // controller snapshot. Failures here are surfaced as a partial failure
  // banner instead of being silently swallowed.
  let specUpdated = false;
  let specError: string | undefined;
  try {
    const latest = await agentteamsApi.getWorker(workerName);
    const existingSpecSkills = Array.isArray(latest.skills)
      ? latest.skills
      : [];
    const onlyMissing = uploadedSkillNames.filter(
      (s) => !existingSpecSkills.includes(s),
    );
    if (onlyMissing.length > 0) {
      const merged = [...existingSpecSkills, ...onlyMissing];
      await agentteamsApi.updateWorker(workerName, { skills: merged });
    }
    specUpdated = true;
  } catch (error) {
    specError = error instanceof Error ? error.message : 'spec.skills 更新失败';
  }

  if (!specUpdated) {
    patchSyncingSkills((prev) => ({
      ...prev,
      specFailed: [...(prev.specFailed ?? []), ...uploadedSkillNames],
      specError,
    }));
    toast.warning(
      `技能文件已写入，但 spec.skills 更新失败: ${specError ?? 'unknown'}`,
    );
    return;
  }

  // Phase 3: single restart
  try {
    await agentteamsApi.restartWorker(workerName);
  } catch {
    // restart failed but skills are on disk
  }

  patchSyncingSkills((prev) => ({ ...prev, restarted: true }));
  toast.success(
    `已为 Worker "${workerName}" 安装 ${uploadedSkillNames.length} 个技能`,
  );
  setTimeout(() => {
    syncingSkills.value = null;
  }, 3000);
}

function handleCreate() {
  const request = newWorker.value;
  const blocked = rejectCopawCreate(request.runtime);
  if (blocked) {
    toast.error(blocked);
    return;
  }
  warnIfModelAliasUnbound(request.model);
  createWorker.mutate(request, {
    onSuccess: (worker) => {
      createOpen.value = false;
      newWorker.value = { name: '', runtime: 'openclaw' };
      const skills = request.skills;
      if (skills?.length && worker) {
        void syncWorkerSkills(worker.name, skills);
      }
    },
  });
}

watch(createOpen, (open) => {
  if (!open) return;
  agentteamsApi
    .listAgentSpecs()
    .then((data) => {
      if (data.items?.length) {
        agentSpecs.value = data.items.map((it) => ({
          name: it.name,
          description: it.description,
          version: it.version,
        }));
      }
    })
    .catch(() => {});
});

function handleDelete() {
  if (!deleteTarget.value) return;
  const workerName = deleteTarget.value;
  markWorkersDeleting([workerName]);
  deleteTarget.value = null;
  deleteWorker.mutate(workerName, {
    onSuccess: () => {
      deleteError.value = null;
      void waitForWorkersToDisappear([workerName]).then((remaining) => {
        if (remaining.length === 0) {
          toast.success(`Worker "${workerName}" 已删除`);
        } else {
          toast.warning(`Worker "${workerName}" 仍在等待 Controller 完成删除`);
        }
      });
    },
    onError: (err) => {
      clearWorkerDeleting(workerName);
      deleteError.value = {
        worker: workerName,
        message: describeWorkerDeleteError(err, workerName),
      };
    },
  });
}

async function handleUpload(file: File | null) {
  if (!file) return;
  uploadResult.value = null;
  uploading.value = true;
  try {
    const result = await agentteamsApi.uploadPackage(file);
    uploadResult.value = {
      skillName: result.skillName,
      description: result.description,
      filesCount: result.filesCount,
      note: result.note,
    };
  } catch {
    // error is handled by the API layer
  } finally {
    uploading.value = false;
  }
}

async function loadWorker(row: WorkerResponse, mode: 'edit' | 'view') {
  const request = ++detailRequest;
  detailWorker.value = null;
  editWorker.value = null;
  editForm.value = {};
  loadingWorker.value = row.name;
  try {
    const worker = await agentteamsApi.getWorker(row.name);
    if (request !== detailRequest) return;
    if (mode === 'view') {
      detailWorker.value = worker;
    } else {
      editWorker.value = worker;
      editForm.value = {
        name: worker.name,
        env: worker.envEditable ? worker.env || {} : undefined,
        model: worker.model || '',
        runtime: worker.runtime,
        image: worker.image || '',
        skills: worker.skills || [],
        agents: worker.agents,
        mcpServers: worker.mcpServers,
      };
    }
  } catch {
    if (request === detailRequest)
      toast.error(`读取 Worker "${row.name}" 详情失败，请重试`);
  } finally {
    if (request === detailRequest) loadingWorker.value = null;
  }
}

function openEdit(worker: WorkerResponse) {
  void loadWorker(worker, 'edit');
}

function openDetail(worker: WorkerResponse) {
  void loadWorker(worker, 'view');
}

function cancelLoadWorker() {
  detailRequest++;
  loadingWorker.value = null;
}

async function handleCardRestart(workerName: string) {
  if (restartingWorker.value) return;
  restartingWorker.value = workerName;
  try {
    await agentteamsApi.restartWorker(workerName);
    toast.success(`Worker "${workerName}" 重启中`);
    await refetch();
  } catch (error) {
    toast.error(formatErrorMessage(error));
  } finally {
    restartingWorker.value = null;
  }
}

function closeEdit() {
  editWorker.value = null;
  editForm.value = {};
}

function handleUpdate() {
  const target = editWorker.value;
  if (!target) return;
  const form = editForm.value;

  const envChanged =
    JSON.stringify(form.env) !==
    JSON.stringify(target.envEditable ? target.env || {} : undefined);
  const hasChanges =
    envChanged ||
    form.model !== (target.model || '') ||
    form.modelProvider !== undefined ||
    form.runtime !== target.runtime ||
    form.image !== (target.image || '') ||
    form.agents !== (target.agents || '') ||
    !arraysEqual(form.skills || [], target.skills || []) ||
    !mcpServersEqual(form.mcpServers || [], target.mcpServers || []);

  if (!hasChanges) {
    closeEdit();
    return;
  }

  const { name: _ignored, ...data }: WorkerEditForm = form;
  if (isLegacyCopaw(data.runtime) && data.runtime !== target.runtime) {
    toast.error('CoPaw 已停止新建。请将运行时改为 QwenPaw 后再保存。');
    return;
  }
  if (!envChanged) delete data.env;
  warnIfModelAliasUnbound(form.model);
  updateWorker.mutate(
    { name: target.name, data: data as UpdateWorkerRequest },
    {
      onSuccess: () => {
        closeEdit();
        if (envChanged)
          toast.info(
            '环境变量已保存；托管容器将重建，非托管 Worker 需手动更新进程环境。',
          );
        if (form.model?.trim() && form.model !== target.model) {
          toast.info(runtimeModelUpdateMessage(form.runtime ?? target.runtime));
        }
        const skills = form.skills;
        if (skills?.length) {
          void syncWorkerSkills(target.name, skills);
        }
      },
    },
  );
}

function handleUpgradeToQwenPaw() {
  const target = upgradeTarget.value;
  if (!target) return;
  updateWorker.mutate(
    { name: target.name, data: { runtime: 'qwenpaw' } },
    {
      onSuccess: () => {
        upgradeTarget.value = null;
        toast.success(
          `已将 Worker "${target.name}" 的运行时改为 QwenPaw，Controller 将协调升级。`,
        );
      },
    },
  );
}

function handleConfigApply() {
  configError.value = null;
  try {
    const parsed = JSON.parse(configText.value) as Partial<CreateWorkerRequest>;
    const runtime = parsed.runtime || 'openclaw';
    const blocked = rejectCopawCreate(runtime);
    if (blocked) {
      configError.value = blocked;
      return;
    }
    const createReq: CreateWorkerRequest = {
      name: parsed.name || '',
      runtime,
      model: parsed.model || undefined,
      image: parsed.image || undefined,
      soul: parsed.soul || undefined,
      skills: parsed.skills || undefined,
    };
    createWorker.mutate(createReq, {
      onSuccess: () => {
        configOpen.value = false;
        configText.value = '';
      },
    });
  } catch {
    configError.value = 'JSON 格式无效，请检查输入';
  }
}

function openWorkerChat(worker: WorkerResponse) {
  openChatRoom(worker.roomID);
}

function setUpgradeTarget(worker: WorkerResponse) {
  upgradeTarget.value = worker;
}

const syncingPartial = computed(
  () => !!syncingSkills.value?.specFailed?.length,
);
const syncingTone = computed(() => {
  if (syncingSkills.value?.restarted)
    return 'border-green-200 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-200';
  return syncingPartial.value
    ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200'
    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200';
});
const syncingTitle = computed(() => {
  const state = syncingSkills.value;
  if (!state) return '';
  if (state.restarted) return `Worker "${state.workerName}" 技能安装完成`;
  return syncingPartial.value
    ? `Worker "${state.workerName}" 技能文件已上传，但 spec.skills 更新失败`
    : `正在为 Worker "${state.workerName}" 安装技能...`;
});
const syncingChips = computed(() => {
  const state = syncingSkills.value;
  if (!state) return [];
  return state.skills.map((name) => {
    const done = state.done.includes(name);
    const failed = state.failed.includes(name);
    const specFailed = !!state.specFailed?.includes(name);
    return { name, done, failed, specFailed };
  });
});
</script>

<template>
  <ApiErrorState v-if="isError && !isConnected" />
  <div v-else class="space-y-6">
    <div
      v-if="loadingWorker"
      role="status"
      class="flex items-center gap-2 text-sm text-muted-foreground"
    >
      <Loader2 class="h-4 w-4 animate-spin" />正在读取
      {{ loadingWorker }} 的详情…
      <Button variant="ghost" size="sm" @click="cancelLoadWorker">取消</Button>
    </div>
    <div
      v-if="syncingSkills"
      :class="`rounded-md border p-3 text-sm ${syncingTone}`"
    >
      <div class="flex items-center gap-2">
        <CheckCircle v-if="syncingSkills.restarted" class="h-4 w-4 shrink-0" />
        <Loader2 v-else class="h-4 w-4 animate-spin shrink-0" />
        <span>{{ syncingTitle }}</span>
      </div>
      <p v-if="syncingPartial" class="mt-1 text-xs opacity-80">
        {{ syncingSkills.specError ?? '请稍后重试' }}
      </p>
      <div class="mt-2 flex flex-wrap gap-2 text-xs">
        <span
          v-for="chip in syncingChips"
          :key="chip.name"
          :class="`flex items-center gap-1 px-2 py-0.5 rounded ${skillChipClass(chip.done, chip.failed, chip.specFailed)}`"
        >
          <CheckCircle v-if="chip.done && !chip.specFailed" class="h-3 w-3" />
          <XCircle v-else-if="chip.failed" class="h-3 w-3" />
          <AlertCircle v-else-if="chip.specFailed" class="h-3 w-3" />
          <Loader2 v-else class="h-3 w-3 animate-spin" />
          {{ chip.name }}
        </span>
      </div>
    </div>

    <SectionHeader
      :title="`Agent${workers ? ` · ${workers.length}` : ''}`"
      description="管理 Agent 与运行状态"
      :is-live="isConnected"
      :on-refresh="() => refetch()"
      :is-refreshing="isRefetching"
    >
      <template #actions>
        <div class="flex gap-2 flex-wrap">
          <ResourceListMenu
            label="列表更多操作"
            :items="[
              {
                label: '导出 JSON',
                onSelect: handleExport,
                disabled: !workers || workers.length === 0,
              },
              { label: '上传包', onSelect: () => (uploadOpen = true) },
              { label: 'JSON 应用', onSelect: () => (configOpen = true) },
            ]"
          />
          <Button size="sm" @click="createOpen = true">
            <Plus class="w-4 h-4 mr-1" aria-hidden="true" />
            创建 Agent
          </Button>
        </div>
      </template>
    </SectionHeader>

    <WorkerBulkBar
      :count="selectedWorkers.size"
      @trigger="(action: BulkAction) => (bulkAction = action)"
      @clear="deselectAll"
    />
    <WorkerBulkConfirm
      :action="bulkAction"
      :count="selectedWorkers.size"
      @close="bulkAction = null"
      @confirm="handleBulkAction"
    />

    <div
      v-if="filtered.length > 0"
      class="flex items-center justify-between gap-3 flex-wrap"
    >
      <div class="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          class="h-7 text-xs"
          @click="selectAll"
        >
          <CheckSquare class="w-3 h-3 mr-1" aria-hidden="true" />
          全选
        </Button>
        <Button
          variant="ghost"
          size="sm"
          class="h-7 text-xs"
          @click="deselectAll"
        >
          <Square class="w-3 h-3 mr-1" aria-hidden="true" />
          取消全选
        </Button>
      </div>
      <div class="flex items-center gap-3">
        <div class="flex items-center gap-2">
          <ArrowUpDown
            class="w-4 h-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Select
            :value="sortKey"
            @update:value="(v: string) => (sortKey = v as SortKey)"
          >
            <SelectTrigger aria-label="排序方式" class="w-[140px] h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="opt in SORT_OPTIONS"
                :key="opt.value"
                :value="opt.value"
              >
                {{ opt.label }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <!-- View-mode switch: plain buttons + aria-pressed. (The old
             Radix Tabs emitted role="tab" with dangling aria-controls —
             no TabsContent exists for a view toggle; axe critical.) -->
        <div
          class="bg-muted text-muted-foreground inline-flex h-8 w-fit items-center justify-center rounded-lg p-[3px] gap-0.5"
          role="group"
          aria-label="视图模式"
        >
          <button
            v-for="mode in VIEW_MODES"
            :key="mode.value"
            type="button"
            :aria-pressed="viewMode === mode.value"
            :class="`inline-flex h-[calc(100%-2px)] items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap transition-colors ${
              viewMode === mode.value
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`"
            @click="handleViewModeChange(mode.value)"
          >
            <component :is="mode.icon" class="w-3.5 h-3.5" aria-hidden="true" />
            {{ mode.label }}
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="deleteError"
      role="alert"
      class="flex items-start justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
    >
      <p class="leading-relaxed break-all">
        <span class="font-medium">{{ deleteErrorTitle }}</span>
        <template v-if="deleteError">{{ deleteError.message }}</template>
      </p>
      <Button
        variant="ghost"
        size="sm"
        class="h-6 w-6 shrink-0 p-0"
        aria-label="关闭错误提示"
        @click="deleteError = null"
      >
        <X class="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>

    <WorkersSkeleton v-if="isLoading" :view-mode="viewMode" />
    <EmptyState
      v-else-if="filtered.length === 0"
      :has-query="!!searchQuery"
      @create="createOpen = true"
    />
    <template v-else>
      <div v-if="viewMode === 'card'" class="space-y-6">
        <section
          v-for="group in cardGroups"
          :key="group.team || '__ungrouped'"
          :aria-label="group.team || '未分组'"
        >
          <div class="mb-2 flex items-center gap-2">
            <h3 class="text-sm font-semibold">{{ group.team || '未分组' }}</h3>
            <Badge variant="secondary" class="text-xs">
              {{ group.workers.length }} 个 Worker
            </Badge>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <WorkerCard
              v-for="(worker, i) in group.workers"
              :key="worker.name"
              :worker="worker"
              :index="i"
              :is-selected="selectedWorkers.has(worker.name)"
              :is-action-pending="isActionPending"
              :is-restarting="restartingWorker === worker.name"
              :is-deleting="deletingWorkerNames.has(worker.name)"
              @toggle-select="toggleSelect(worker.name)"
              @view="openDetail(worker)"
              @open-drawer="drawerWorker = worker"
              @restart="handleCardRestart(worker.name)"
              @wake="wakeWorker.mutate(worker.name)"
              @sleep="sleepWorker.mutate(worker.name)"
            />
          </div>
        </section>
      </div>
      <WorkerTable
        v-else
        :workers="page.items"
        :selected-workers="selectedWorkers"
        :on-open-chat="openWorkerChat"
        :on-upgrade-to-qwen-paw="setUpgradeTarget"
        :is-action-pending="isActionPending"
        :deleting-worker-names="deletingWorkerNames"
        :compact="viewMode === 'compact'"
        @toggle-select="toggleSelect"
        @view="openDetail"
        @edit="openEdit"
        @wake="(name: string) => wakeWorker.mutate(name)"
        @sleep="(name: string) => sleepWorker.mutate(name)"
        @ensure-ready="(name: string) => ensureReadyWorker.mutate(name)"
        @delete="(name: string) => (deleteTarget = name)"
      />
      <WorkerPagination
        v-if="viewMode !== 'card'"
        :current-page="page.safePage"
        :total-pages="page.totalPages"
        :total-items="sorted.length"
        @change="(next: number) => (currentPage = next)"
      />
    </template>

    <WorkerCreateDialog
      v-model:open="createOpen"
      v-model:value="newWorker"
      :is-pending="createPending"
      :model-options="modelOptions"
      :session-issue="sessionIssue"
      :agent-specs="agentSpecs"
      @submit="handleCreate"
    />

    <WorkerEditDialog
      :key="editWorker?.name ?? 'closed'"
      v-model:value="editForm"
      :env-editable="editWorker?.envEditable === true"
      :open="!!editWorker"
      :worker-name="editWorker?.name ?? null"
      :is-pending="updatePending"
      :model-options="modelOptions"
      :model-provider="editWorker?.modelProvider"
      :session-issue="sessionIssue"
      @update:open="(open: boolean) => !open && closeEdit()"
      @submit="handleUpdate"
    />

    <WorkerDetailDialog
      :worker="detailWorker"
      @update:open="(open: boolean) => !open && (detailWorker = null)"
    />

    <WorkerDrawer
      :worker="drawerWorker"
      :model-options="modelOptions"
      :session-issue="sessionIssue"
      :user-level="userLevel"
      @update:open="(open: boolean) => !open && (drawerWorker = null)"
      @changed="refetch()"
      @deleted="
        () => {
          drawerWorker = null;
          void refetch();
        }
      "
    />

    <WorkerConfigDialog
      v-model:value="configText"
      :open="configOpen"
      :is-pending="createPending"
      :error="configError"
      @update:open="
        (open: boolean) => {
          configOpen = open;
          if (!open) configError = null;
        }
      "
      @apply="handleConfigApply"
    />

    <WorkerUploadDialog
      :open="uploadOpen"
      :is-uploading="uploading"
      :result="uploadResult"
      @update:open="
        (open: boolean) => {
          if (!open) uploadResult = null;
          uploadOpen = open;
        }
      "
      @file-change="handleUpload"
    />

    <ConfirmDeleteDialog
      :open="!!deleteTarget"
      resource-type="Worker"
      :item-name="deleteTarget ?? ''"
      :is-loading="deletePending"
      @update:open="(open: boolean) => !open && (deleteTarget = null)"
      @confirm="handleDelete"
    />

    <AlertDialog
      :open="!!upgradeTarget"
      @update:open="(open: boolean) => !open && (upgradeTarget = null)"
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>升级到 QwenPaw</AlertDialogTitle>
          <AlertDialogDescription>
            将 Worker "{{ upgradeTarget?.name }}" 的运行时从 CoPaw 改为
            QwenPaw。升级前请备份持久化数据，并避免在任务执行中切换。工作区、会话、记忆和凭据会按
            Controller 迁移链路保留。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="updatePending">取消</AlertDialogCancel>
          <AlertDialogAction
            :disabled="updatePending"
            @click="handleUpgradeToQwenPaw"
          >
            {{ updatePending ? '升级中...' : '确认升级' }}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
