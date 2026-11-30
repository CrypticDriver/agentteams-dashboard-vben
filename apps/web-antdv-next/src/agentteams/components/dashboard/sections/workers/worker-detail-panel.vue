<script setup lang="ts">
// Worker 详情面板（F7 唯一实现）：WorkerDrawer 与「团队与Agent」页内联详情
// 共用本组件。对齐工作台插件 WorkerDetailPane：
// - 状态叙述 + 心跳/最近活动/在跑任务/上次运行/上次完成/loop 预算（D2）；
// - 模型卡 + 资源卡入口（点击开大弹窗，内容懒挂载，D7）；
// - 「会话」卡（D6）：WorkerChatsPanel showKindTabs —— 会话/子代理会话双 tab；
// - 生命周期动作：唤醒 / 休眠 / 重启 / Ensure Ready（仅 Pending/Stopped，
//   404 → 隐藏）/ Tracing（Langfuse 外链，仅 L1）/ 删除（仅 L1，D8 409
//   团队占用走友好文案）/ CoPaw 升级；
// - 头部「私聊」按钮（D1）：复用 dmTargetFor；onDm 缺省回落 hash 导航。
// 网关探测（WorkerEnvCard 内）、编辑弹窗等均为既有组件复用，不重复实现。

import type { ClassProp } from '@/components/ui/_shared/types';
import type { WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';
import type { CapabilityBucket } from '@/lib/runtime-section-model';

import { computed, ref, watch } from 'vue';

import RuntimeBadge from '@/components/dashboard/phase-badge-runtime.vue';
import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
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
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { atFetch } from '@/core/request';
import { setHash } from '@/core/router-bridge';
import { toast } from '@/core/toast';
import {
  useDeleteWorker,
  useEnsureReadyWorker,
  useSleepWorker,
  useUpdateWorker,
  useWakeWorker,
} from '@/hooks/use-agentteams-mutations';
import { useWorkerSkills } from '@/hooks/use-agentteams-worker-skills';
import { useNowTick } from '@/hooks/use-now-tick';
import { agentteamsApi } from '@/lib/agentteams-api';
import { formatErrorMessage } from '@/lib/api-error';
import { hashForSection, roomHash } from '@/lib/nav-hash';
import { runtimeLabel } from '@/lib/runtime-labels';
import { isLegacyCopaw } from '@/lib/runtime-options';
import { buildStatusNarrative, formatAgoZh } from '@/lib/worker-activity';
import { fetchWorkerDetail, invalidateWorkerDetail } from '@/lib/worker-detail';
import {
  Activity,
  Loader2,
  MessageCircle,
  Moon,
  RefreshCw,
  Rocket,
  Sun,
  Trash2,
  Upload,
} from '@lucide/vue';

import { dmTargetFor } from '../managers/manager-drawer-logic';
import QwenpawRuntimeConfigPanel from './qwenpaw-runtime-config-panel.vue';
import WorkerApprovalControl from './worker-approval-control.vue';
import WorkerChannelsPanel from './worker-channels-panel.vue';
import WorkerChatsPanel from './worker-chats-panel.vue';
import WorkerCheckpointsCard from './worker-checkpoints-card.vue';
import WorkerCodingCliPanel from './worker-coding-cli-panel.vue';
import ResourceCard from './worker-detail-panel-resource-card.vue';
import Row from './worker-detail-panel-row.vue';
import WorkerEnvCard from './worker-env-card.vue';
import WorkerLlmTuningPanel from './worker-llm-tuning-panel.vue';
import WorkerMcpPanel from './worker-mcp-panel.vue';
import WorkerModelDialog from './worker-model-dialog.vue';
import WorkerPluginsCard from './worker-plugins-card.vue';
import WorkerRuntimeConfigSurface from './worker-runtime-config-surface.vue';
import WorkerSkillAssign from './worker-skill-assign.vue';
import WorkerSkillUploadDialog from './worker-skill-upload-dialog.vue';
import WorkerToolsPanel from './worker-tools-panel.vue';
import WorkerWorkspaceFilesPanel from './worker-workspace-files-panel.vue';

interface ResourceCardSpec {
  desc: string;
  id: string;
  title: string;
}

const props = defineProps<{
  /** 根节点附加 class（内联页面用 min-h-0 flex-1 参与父级 flex 布局）。 */
  class?: ClassProp;
  modelOptions: ModelSelectionOption[];
  /** 提供后头部显示「关闭」按钮（抽屉场景）；内联页面不传。 */
  onClose?: () => void;
  /** 私聊跳转；缺省时回落 hash 导航（roomHash / chat 首页）。 */
  onDm?: (_mxid: string, _roomId?: string) => void;
  sessionIssue?: null | string;
  userLevel: number;
  worker: WorkerResponse;
}>();

const emit = defineEmits<{
  changed: [];
  deleted: [];
}>();

const ROLE_LABEL: Record<string, string> = {
  team_leader: '团队负责人',
  leader: '团队负责人',
  worker: '成员',
  member: '成员',
  critic: '评审',
};

const SURFACE_BUCKETS: readonly CapabilityBucket[] = [
  'mcp',
  'tools',
  'skills',
  'channels',
  'approval',
];

function roleLabel(role: string | undefined): string {
  if (!role) return '成员';
  return ROLE_LABEL[role] ?? role;
}

const workerName = computed(() => props.worker.name);
const detail = ref<null | WorkerResponse>(props.worker);
const openCard = ref<null | string>(null);
const modelOpen = ref(false);
const uploadOpen = ref(false);
const deleteOpen = ref(false);
const upgradeOpen = ref(false);
const restarting = ref(false);
const ensureReadyUnsupported = ref(false);
const tracingUrl = ref<null | string>(null);
const loopStatus = ref<null | { modeName?: string; state: string }>(null);
const now = useNowTick(30_000);

const wakeWorker = useWakeWorker();
const sleepWorker = useSleepWorker();
const ensureReadyWorker = useEnsureReadyWorker();
const updateWorker = useUpdateWorker();
const deleteWorker = useDeleteWorker();
const { data: workerSkills } = useWorkerSkills(workerName);
const existingSkills = computed(() => workerSkills.value ?? []);

const view = computed(() =>
  detail.value?.name === workerName.value ? detail.value : props.worker,
);
const dm = computed(() => dmTargetFor(view.value));

async function refreshDetail(force = false) {
  const name = workerName.value;
  if (!name) return;
  try {
    detail.value = await fetchWorkerDetail(name, { force });
  } catch {
    // 读取失败时保留卡片快照，不阻塞抽屉
  }
}

watch(
  workerName,
  (name, _prev, onCleanup) => {
    // 只按名字重挂载：worker prop 每次轮询都换引用，若进依赖会触发
    // 反复 fetch。挂载初始值由 ref(props.worker) 提供；换名后 detail 还
    // 是旧名 → view 回退到 worker prop，数据一致，无需 detail = worker。
    let alive = true;
    openCard.value = null;
    ensureReadyUnsupported.value = false;
    loopStatus.value = null;
    void (async () => {
      try {
        const next = await fetchWorkerDetail(name);
        if (alive) detail.value = next;
      } catch {
        // 读取失败时保留卡片快照
      }
    })();
    onCleanup(() => {
      alive = false;
    });
  },
  { immediate: true },
);

// loop 预算：按 1:1 Worker 房间 session 查激活 loop；404/失败 → 整行不显。
watch(
  [workerName, () => view.value.roomID],
  ([name, roomID], _prev, onCleanup) => {
    if (!roomID) return;
    let alive = true;
    void (async () => {
      try {
        const res = await atFetch(
          `/api/agentteams/workers/${encodeURIComponent(name)}/loops/status?session_id=${encodeURIComponent(`matrix:${roomID}`)}`,
          { cache: 'no-store' },
        );
        if (!res.ok) return;
        const data = (await res.json()) as null | {
          mode?: { name?: string };
          state?: string;
        };
        if (alive && data?.state) {
          loopStatus.value = { state: data.state, modeName: data.mode?.name };
        }
      } catch {
        if (alive) loopStatus.value = null;
      }
    })();
    onCleanup(() => {
      alive = false;
    });
  },
  { immediate: true },
);

// Tracing 跳转目标：可观测配置里的浏览器访问地址（publicUrl > langfuseUrl）。
watch(
  () => props.userLevel,
  (userLevel, _prev, onCleanup) => {
    if (userLevel < 3) {
      tracingUrl.value = null;
      return;
    }
    let alive = true;
    void (async () => {
      try {
        const res = await atFetch('/api/agentteams/observability', {
          cache: 'no-store',
        });
        const config = res.ok
          ? ((await res.json()) as null | {
              enabled?: boolean;
              langfuseUrl?: string;
              publicUrl?: string;
            })
          : null;
        if (!alive) return;
        const url = config?.enabled
          ? config.publicUrl || config.langfuseUrl || null
          : null;
        tracingUrl.value = url ? url.replace(/\/+$/, '') : null;
      } catch {
        if (alive) tracingUrl.value = null;
      }
    })();
    onCleanup(() => {
      alive = false;
    });
  },
  { immediate: true },
);

const providerName = computed(() =>
  view.value.model
    ? (props.modelOptions.find((option) => option.alias === view.value.model)
        ?.binding?.providerName ?? '')
    : '',
);

function onPanelChanged() {
  invalidateWorkerDetail(view.value.name);
  void refreshDetail(true);
  emit('changed');
}

async function handleRestart() {
  const name = workerName.value;
  if (!name || restarting.value) return;
  restarting.value = true;
  try {
    await agentteamsApi.restartWorker(name);
    invalidateWorkerDetail(name);
    toast.success(`Worker "${name}" 重启中`);
    void refreshDetail(true);
    emit('changed');
  } catch (error) {
    toast.error(formatErrorMessage(error));
  } finally {
    restarting.value = false;
  }
}

function handleDelete() {
  const name = workerName.value;
  if (!name) return;
  deleteWorker.mutate(name, {
    onSuccess: () => {
      invalidateWorkerDetail(name);
      deleteOpen.value = false;
      props.onClose?.();
      emit('deleted');
    },
  });
}

function handleUpgrade() {
  const name = workerName.value;
  if (!name) return;
  updateWorker.mutate(
    { name, data: { runtime: 'qwenpaw' } },
    {
      onSuccess: () => {
        upgradeOpen.value = false;
        invalidateWorkerDetail(name);
        void refreshDetail(true);
        emit('changed');
      },
    },
  );
}

function handleEnsureReady() {
  ensureReadyWorker.mutate(view.value.name, {
    onError: (error) => {
      if ((error as null | { status?: number })?.status === 404) {
        ensureReadyUnsupported.value = true;
      }
    },
  });
}

function toggleSleep() {
  if (sleeping.value) wakeWorker.mutate(view.value.name);
  else sleepWorker.mutate(view.value.name);
}

function openDm() {
  const target = dm.value;
  if (!target) return;
  if (props.onDm) {
    props.onDm(target.mxid, target.roomId);
    return;
  }
  setHash(target.roomId ? roomHash(target.roomId) : hashForSection('chat'));
}

const sleeping = computed(
  () => view.value.phase === 'Sleeping' || view.value.phase === 'Stopped',
);
const showEnsureReady = computed(
  () => view.value.phase === 'Pending' || view.value.phase === 'Stopped',
);
const actionPending = computed(
  () =>
    wakeWorker.isPending.value ||
    sleepWorker.isPending.value ||
    ensureReadyWorker.isPending.value,
);

// Non-QwenPaw runtimes expose their native config through the controller's
// member-config surface; capability cards reuse that surface (bucket filter)
// instead of calling QwenPaw-only worker endpoints that answer 400.
//
// QwenPaw is the exception: the controller registers no member-config
// surface adapter for it (only openclaw + hermes), so the legacy
// `runtime-config` end is the only real config plane. An empty runtime is
// treated as non-QwenPaw (surface), never as a fake QwenPaw form.
const nonQwenpaw = computed(
  () => Boolean(view.value.runtime) && view.value.runtime !== 'qwenpaw',
);
const isQwenpaw = computed(() => view.value.runtime === 'qwenpaw');
const runtimeName = computed(() => runtimeLabel(view.value.runtime));
const envCount = computed(() => Object.keys(view.value.env ?? {}).length);
const canWrite = computed(() => props.userLevel >= 3);

const resourceCards = computed<ResourceCardSpec[]>(() => {
  const surfaceDesc = `${runtimeName.value} 配置面（surface 驱动）`;
  const cards: ResourceCardSpec[] = [
    {
      id: 'runtime',
      title: '运行配置',
      desc: isQwenpaw.value
        ? `${runtimeName.value} · 全部配置分区 / 循环 / 重启生效`
        : `${runtimeName.value} · 分组 / 搜索 / 已改计数 / 回滚`,
    },
    {
      id: 'mcp',
      title: 'MCP',
      desc: nonQwenpaw.value
        ? surfaceDesc
        : `${view.value.mcpServers?.length ?? 0} 个声明 server · 声明 + 自注册合并`,
    },
    {
      id: 'tools',
      title: '工具',
      desc: nonQwenpaw.value ? surfaceDesc : '内置工具启用列表',
    },
    {
      id: 'skills',
      title: '技能',
      desc: nonQwenpaw.value
        ? surfaceDesc
        : `${view.value.skills?.length ?? 0} 项 · 目录 / 分配矩阵`,
    },
    {
      id: 'channels',
      title: '频道',
      desc: nonQwenpaw.value ? surfaceDesc : '频道配置 + 二维码授权 + 重启',
    },
    {
      id: 'approval',
      title: '审批模式',
      desc: nonQwenpaw.value ? surfaceDesc : '审批三档 + 保存',
    },
    {
      id: 'coding-cli',
      title: 'Coding CLI',
      desc: '安装 / 升级 / 配置（含 QwenCode 桥）',
    },
    {
      id: 'workspace-files',
      title: '工作区文件',
      desc: 'MEMORY / memory / digest · 文本可编辑',
    },
    {
      id: 'env',
      title: '环境变量与网关',
      desc: `${envCount.value} 个变量 · 模型 / MCP 网关探测`,
    },
    { id: 'llm', title: 'LLM 调优', desc: '重试 / 限流 + 流式超时' },
    {
      id: 'plugins',
      title: 'Worker 插件',
      desc: 'id / 名称 / 版本 / 启用（只读）',
    },
    { id: 'chats', title: '会话', desc: '会话列表 / 子代理会话（只读）' },
  ];
  if (isLegacyCopaw(view.value.runtime)) {
    cards.push({
      id: 'upgrade',
      title: '运行时升级',
      desc: 'CoPaw → QwenPaw（二次确认）',
    });
  }
  cards.push({ id: 'checkpoints', title: '检查点', desc: '回迁 / 恢复' });
  return cards;
});

const activeCard = computed(() =>
  openCard.value
    ? (resourceCards.value.find((card) => card.id === openCard.value) ?? null)
    : null,
);

const activeSurfaceBucket = computed<CapabilityBucket | null>(() => {
  const id = activeCard.value?.id;
  if (id === 'runtime') return isQwenpaw.value ? null : 'config';
  if (!nonQwenpaw.value) return null;
  return SURFACE_BUCKETS.find((bucket) => bucket === id) ?? null;
});

const narrative = computed(() => buildStatusNarrative(view.value, now.value));

function agoOrNone(iso: string | undefined): string {
  return iso ? (formatAgoZh(iso, now.value) ?? '-') : '暂无';
}

const runningTaskText = computed(() => {
  const count = view.value.runningTaskCount;
  return count === null || count === undefined ? '暂无' : `${count} 个`;
});

function onCardOpenChange(next: boolean) {
  if (!next) openCard.value = null;
}

function openUpgradeConfirm() {
  openCard.value = null;
  upgradeOpen.value = true;
}
</script>

<template>
  <div class="flex min-w-0 flex-col" :class="[props.class]">
    <div class="sticky top-0 z-10 shrink-0 border-b bg-background px-4 py-3">
      <div class="flex items-start gap-3">
        <Avatar class="size-9 shrink-0">
          <AvatarFallback class="text-sm">
            {{ view.name.slice(0, 1).toUpperCase() }}
          </AvatarFallback>
        </Avatar>
        <div class="min-w-0 flex-1">
          <h2 class="flex flex-wrap items-center gap-2 text-base font-semibold">
            <span class="truncate">{{ view.name }}</span>
            <Badge variant="outline" class="text-xs">
              {{ roleLabel(view.role) }}
            </Badge>
          </h2>
          <div class="mt-1 flex flex-wrap items-center gap-2 text-xs">
            <StatusDot :phase="view.phase" />
            <PhaseBadge kind="worker" :phase="view.phase" />
            <RuntimeBadge :runtime="view.runtime" />
            <span class="truncate font-mono text-muted-foreground">
              {{ view.model || '未设置模型' }}
            </span>
          </div>
        </div>
        <button
          v-if="props.onClose"
          type="button"
          class="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded px-3 text-xs text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          aria-label="关闭详情面板"
          @click="props.onClose()"
        >
          关闭
        </button>
      </div>

      <div class="mt-2 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          class="text-xs"
          :disabled="actionPending"
          @click="toggleSleep"
        >
          <Sun v-if="sleeping" class="mr-1 h-3 w-3" aria-hidden="true" />
          <Moon v-else class="mr-1 h-3 w-3" aria-hidden="true" />
          {{ sleeping ? '唤醒' : '休眠' }}
        </Button>
        <Button
          size="sm"
          variant="outline"
          class="text-xs"
          :disabled="restarting"
          @click="handleRestart()"
        >
          <RefreshCw
            :class="`mr-1 h-3 w-3 ${restarting ? 'animate-spin' : ''}`"
            aria-hidden="true"
          />
          重启
        </Button>
        <Button
          v-if="showEnsureReady && !ensureReadyUnsupported"
          size="sm"
          variant="outline"
          class="text-xs"
          :disabled="actionPending"
          @click="handleEnsureReady"
        >
          <Rocket class="mr-1 h-3 w-3" aria-hidden="true" />
          Ensure Ready
        </Button>
        <Button
          v-if="tracingUrl"
          as="a"
          size="sm"
          variant="outline"
          class="text-xs"
          :href="tracingUrl"
          target="_blank"
          rel="noopener noreferrer"
        >
          <Activity class="mr-1 h-3 w-3" aria-hidden="true" />
          Tracing
        </Button>
        <Button
          v-if="dm"
          size="sm"
          variant="outline"
          class="text-xs"
          @click="openDm"
        >
          <MessageCircle class="mr-1 h-3 w-3" aria-hidden="true" />
          私聊
        </Button>
        <Button
          v-if="props.userLevel >= 3"
          size="sm"
          variant="ghost"
          class="text-xs text-destructive hover:text-destructive"
          @click="deleteOpen = true"
        >
          <Trash2 class="mr-1 h-3 w-3" aria-hidden="true" />
          删除
        </Button>
      </div>
    </div>

    <div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
      <!-- 状态区 -->
      <section class="space-y-1.5 rounded-lg border p-2.5" aria-label="状态">
        <p class="text-xs text-foreground/80" :title="narrative">
          {{ narrative }}
        </p>
        <Row label="心跳" :value="view.agentStatus || '未上报'" />
        <Row label="最近活动" :value="agoOrNone(view.lastActivityAt)" />
        <Row label="在跑任务" :value="runningTaskText" />
        <Row label="上次运行" :value="agoOrNone(view.lastRunAt)" />
        <Row label="上次完成" :value="agoOrNone(view.lastFinishAt)" />
        <Row
          v-if="loopStatus"
          label="loop 预算"
          :value="`${loopStatus.state}${loopStatus.modeName ? ` · ${loopStatus.modeName}` : ''}`"
        />
      </section>

      <!-- 模型卡 -->
      <section
        class="flex items-center gap-2 rounded-lg border p-2.5"
        aria-label="模型"
      >
        <div class="min-w-0 flex-1">
          <p class="text-xs text-muted-foreground">模型</p>
          <p class="truncate font-mono text-xs">
            {{ view.model || '未设置' }}
          </p>
          <p class="truncate text-xs text-muted-foreground">
            provider: {{ view.modelProvider || providerName || '-' }}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          class="text-xs"
          @click="modelOpen = true"
        >
          编辑模型
        </Button>
      </section>

      <!-- 资源卡 = 入口：点击打开大弹窗（面板只在弹窗打开时挂载） -->
      <div class="space-y-2">
        <ResourceCard
          v-for="card in resourceCards"
          :key="card.id"
          :title="card.title"
          :desc="card.desc"
          @open="openCard = card.id"
        />
      </div>

      <p
        v-if="actionPending"
        class="flex items-center gap-2 text-xs text-muted-foreground"
      >
        <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        正在下发操作…
      </p>
    </div>

    <!-- 卡片弹窗：桌面 960×86vh，移动全屏；Esc/遮罩/关闭按钮都能关 -->
    <Dialog :open="activeCard !== null" @update:open="onCardOpenChange">
      <DialogContent
        class="flex h-[86vh] w-[min(96vw,960px)] max-w-none flex-col gap-0 overflow-hidden rounded-lg p-0 max-sm:h-[100dvh] max-sm:w-full max-sm:max-w-none max-sm:rounded-none"
        :show-close-button="false"
      >
        <DialogHeader
          class="flex shrink-0 flex-row items-start gap-2 border-b px-5 py-3 text-left"
        >
          <div class="min-w-0 flex-1">
            <DialogTitle class="text-base">
              {{ activeCard?.title ?? '' }}
            </DialogTitle>
            <DialogDescription class="text-xs">
              {{ activeCard?.desc ?? '' }}
            </DialogDescription>
          </div>
          <Button
            variant="ghost"
            class="h-11 w-11 shrink-0 p-0 text-lg"
            aria-label="关闭弹窗"
            @click="openCard = null"
          >
            ×
          </Button>
        </DialogHeader>
        <div class="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <template v-if="activeCard">
            <WorkerRuntimeConfigSurface
              v-if="activeSurfaceBucket"
              :key="`surface-${activeSurfaceBucket}-${view.name}`"
              :worker-name="view.name"
              :runtime="view.runtime"
              :bucket="activeSurfaceBucket"
              :can-write="canWrite"
              @changed="onPanelChanged"
            />
            <QwenpawRuntimeConfigPanel
              v-else-if="activeCard.id === 'runtime'"
              :key="`qwenpaw-runtime-${view.name}`"
              :worker-name="view.name"
              :can-write="canWrite"
              @changed="onPanelChanged"
            />
            <WorkerMcpPanel
              v-else-if="activeCard.id === 'mcp'"
              :key="`mcp-${view.name}`"
              :worker="view"
              :worker-name="view.name"
              :worker-team="view.team || undefined"
              :can-edit="props.userLevel >= 2"
              @changed="onPanelChanged"
            />
            <WorkerToolsPanel
              v-else-if="activeCard.id === 'tools'"
              :key="`tools-${view.name}`"
              :worker-name="view.name"
              :runtime="view.runtime"
            />
            <div v-else-if="activeCard.id === 'skills'" class="space-y-2">
              <WorkerSkillAssign
                :key="`skills-${view.name}`"
                :worker="view"
                @saved="onPanelChanged"
              />
              <Button
                size="sm"
                variant="outline"
                class="h-11 text-sm sm:h-9"
                @click="uploadOpen = true"
              >
                <Upload class="mr-1 h-4 w-4" aria-hidden="true" />
                上传技能包
              </Button>
            </div>
            <WorkerChannelsPanel
              v-else-if="activeCard.id === 'channels'"
              :key="`channels-${view.name}`"
              :worker-name="view.name"
            />
            <WorkerApprovalControl
              v-else-if="activeCard.id === 'approval'"
              :key="`approval-${view.name}`"
              :worker-name="view.name"
            />
            <WorkerCodingCliPanel
              v-else-if="activeCard.id === 'coding-cli'"
              :key="`coding-cli-${view.name}`"
              :worker-name="view.name"
              :runtime="view.runtime"
              :model-aliases="props.modelOptions.map((option) => option.alias)"
              @changed="emit('changed')"
            />
            <WorkerWorkspaceFilesPanel
              v-else-if="activeCard.id === 'workspace-files'"
              :key="`ws-${view.name}`"
              :worker-name="view.name"
            />
            <WorkerEnvCard
              v-else-if="activeCard.id === 'env'"
              :key="`env-${view.name}`"
              :worker="view"
              @saved="onPanelChanged"
            />
            <WorkerLlmTuningPanel
              v-else-if="activeCard.id === 'llm'"
              :key="`llm-${view.name}`"
              :worker-name="view.name"
            />
            <WorkerPluginsCard
              v-else-if="activeCard.id === 'plugins'"
              :key="`plugins-${view.name}`"
              :worker-name="view.name"
            />
            <WorkerChatsPanel
              v-else-if="activeCard.id === 'chats'"
              :key="`chats-${view.name}`"
              :worker-name="view.name"
              show-kind-tabs
            />
            <div
              v-else-if="activeCard.id === 'upgrade'"
              class="space-y-3 text-sm"
            >
              <p class="text-muted-foreground">
                将运行时从 CoPaw 升级到
                QwenPaw。升级前请备份持久化数据，并避免在任务执行中切换。
              </p>
              <Button
                variant="outline"
                class="h-11 text-sm"
                @click="openUpgradeConfirm"
              >
                升级到 QwenPaw
              </Button>
            </div>
            <WorkerCheckpointsCard
              v-else-if="activeCard.id === 'checkpoints'"
              :key="`checkpoints-${view.name}`"
              :worker-name="view.name"
            />
          </template>
        </div>
      </DialogContent>
    </Dialog>

    <WorkerModelDialog
      :open="modelOpen"
      :worker-name="view.name"
      :model="view.model || ''"
      :model-provider="view.modelProvider"
      :provider-hint="providerName"
      :model-options="props.modelOptions"
      :session-issue="props.sessionIssue"
      @update:open="(next: boolean) => (modelOpen = next)"
      @saved="onPanelChanged"
    />

    <WorkerSkillUploadDialog
      :open="uploadOpen"
      :worker-name="view.name"
      :existing-skills="existingSkills"
      @update:open="(next: boolean) => (uploadOpen = next)"
      @uploaded="onPanelChanged"
    />

    <AlertDialog
      :open="deleteOpen"
      @update:open="(next: boolean) => (deleteOpen = next)"
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除 Worker {{ view.name }}</AlertDialogTitle>
          <AlertDialogDescription>
            删除 Worker CR 及其容器。若该 Worker 属于某团队，Controller
            会拒绝删除（请先从团队移除）。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="deleteWorker.isPending.value">
            取消
          </AlertDialogCancel>
          <AlertDialogAction
            :disabled="deleteWorker.isPending.value"
            @click="handleDelete"
          >
            {{ deleteWorker.isPending.value ? '删除中...' : '确认删除' }}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog
      :open="upgradeOpen"
      @update:open="(next: boolean) => (upgradeOpen = next)"
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>升级到 QwenPaw</AlertDialogTitle>
          <AlertDialogDescription>
            将 Worker "{{ view.name }}" 的运行时从 CoPaw 改为
            QwenPaw。工作区、会话、记忆和凭据会按 Controller 迁移链路保留。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="updateWorker.isPending.value">
            取消
          </AlertDialogCancel>
          <AlertDialogAction
            :disabled="updateWorker.isPending.value"
            @click="handleUpgrade"
          >
            {{ updateWorker.isPending.value ? '升级中...' : '确认升级' }}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
