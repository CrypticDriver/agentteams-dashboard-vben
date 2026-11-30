<script setup lang="ts">
import type { ClassProp } from '@/components/ui/_shared/types';
import type { ManagerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

import type { ManagerDocKind } from './manager-doc-dialog';
import type { ManagerConfigDraft } from './manager-drawer-logic';

import { computed, ref, watch } from 'vue';

import CopyButton from '@/components/dashboard/copy-button.vue';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { setHash } from '@/core/router-bridge';
import { toast } from '@/core/toast';
import { useUpdateManager } from '@/hooks/use-agentteams-mutations';
import { useSkills } from '@/hooks/use-skill-center';
import { agentteamsApi } from '@/lib/agentteams-api';
import { formatErrorMessage } from '@/lib/api-error';
import {
  fetchManagerFull,
  invalidateManagerDetail,
} from '@/lib/manager-detail';
import { hashForSection, roomHash } from '@/lib/nav-hash';
import {
  Brain,
  Code2,
  Cpu,
  Crown,
  Loader2,
  MessageSquare,
  Moon,
  Package,
  Pencil,
  Plug,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Tags,
} from '@lucide/vue';

import ConfigCard from './manager-detail-panel-config-card.vue';
import Row from './manager-detail-panel-row.vue';
import { MANAGER_DOC_META } from './manager-doc-dialog';
import ManagerDocDialog from './manager-doc-dialog.vue';
import {
  configDraftFrom,
  dmTargetFor,
  isManagerAsleep,
  managerActionErrorText,
  managerConfigApplied,
  managerConfigDirty,
  managerConfigPayload,
  managerDocSaveBlocked,
  managerEnvApplied,
  managerSpecReadable,
} from './manager-drawer-logic';
import ManagerEnvDialog from './manager-env-dialog.vue';
import ManagerLogsCard from './manager-logs-card.vue';
import ManagerMcpDialog from './manager-mcp-dialog.vue';
import ManagerModelDialog from './manager-model-dialog.vue';
import ManagerSkillsDialog from './manager-skills-dialog.vue';

const props = defineProps<{
  /** 根节点附加 class（内联页面用 min-h-0 flex-1 参与父级 flex 布局）。 */
  class?: ClassProp;
  manager: ManagerResponse;
  modelOptions: ModelSelectionOption[];
  /** 私聊跳转；缺省 = 有房间就跳私聊房，无房间跳协作空间。 */
  onDm?: (_mxid: string, _roomId?: string) => void;
  /** 编辑入口（沿用列表页的 ManagerEditDialog：模型 / 运行时 / 镜像）。 */
  onEdit?: (_manager: ManagerResponse) => void;
  sessionIssue?: null | string;
  /** Dashboard 会话等级：3 = 管理员（插件侧 L1）才能编辑。 */
  userLevel: number;
}>();

const emit = defineEmits<{
  changed: [];
}>();

const managerName = computed(() => props.manager.name);
const canWrite = computed(() => props.userLevel >= 3);
const updateManager = useUpdateManager();
const { data: skillCatalog } = useSkills(undefined, undefined, 1, 10_000);

const detail = ref<ManagerResponse | null>(props.manager);
const detailError = ref<null | string>(null);
const actionError = ref<null | string>(null);
const acting = ref<'restart' | 'sleep' | 'wake' | null>(null);
const saving = ref<
  'config' | 'doc' | 'env' | 'mcp' | 'model' | 'skills' | null
>(null);
const notice = ref<null | string>(null);
const restartOpen = ref(false);
const modelOpen = ref(false);
const docKind = ref<ManagerDocKind | null>(null);
const skillsOpen = ref(false);
const mcpOpen = ref(false);
const envOpen = ref(false);
const cfg = ref<ManagerConfigDraft>(configDraftFrom(props.manager.config));

const view = computed(() =>
  detail.value?.name === managerName.value ? detail.value : props.manager,
);
const specReadable = computed(() => managerSpecReadable(detail.value));
const asleep = computed(() => isManagerAsleep(view.value.state));
const dm = computed(() => dmTargetFor(view.value));

async function refresh(name: string) {
  invalidateManagerDetail(name);
  try {
    const next = await fetchManagerFull(name, { force: true });
    detail.value = next;
    detailError.value = null;
    cfg.value = configDraftFrom(next.config);
    return next;
  } catch (error) {
    detailError.value = formatErrorMessage(error);
    return null;
  }
}

watch(
  managerName,
  (name, _previous, onCleanup) => {
    let alive = true;
    invalidateManagerDetail(name);
    fetchManagerFull(name, { force: true })
      .then((next) => {
        if (!alive) return;
        detail.value = next;
        cfg.value = configDraftFrom(next.config);
      })
      .catch((error: unknown) => {
        if (alive) detailError.value = formatErrorMessage(error);
      });
    onCleanup(() => {
      alive = false;
    });
  },
  { immediate: true },
);

function finishSave(name: string) {
  invalidateManagerDetail(name);
  emit('changed');
}

// ── 状态操作 ─────────────────────────────────────────────────────────
async function handleState(target: 'Running' | 'Sleeping') {
  const name = managerName.value;
  acting.value = target === 'Running' ? 'wake' : 'sleep';
  actionError.value = null;
  try {
    await updateManager.mutateAsync({ name, data: { state: target } });
    finishSave(name);
    void refresh(name);
  } catch (error) {
    actionError.value = managerActionErrorText(error);
  } finally {
    acting.value = null;
  }
}

async function handleRestart() {
  const name = managerName.value;
  restartOpen.value = false;
  acting.value = 'restart';
  actionError.value = null;
  try {
    await agentteamsApi.restartManager(name);
    toast.success('已发送重启');
    finishSave(name);
    void refresh(name);
  } catch (error) {
    actionError.value = managerActionErrorText(error);
  } finally {
    acting.value = null;
  }
}

// ── 模型 ─────────────────────────────────────────────────────────────
async function handleModelSave(model: string, provider: string) {
  const name = managerName.value;
  saving.value = 'model';
  actionError.value = null;
  try {
    await agentteamsApi.updateManagerModel(name, model, provider || undefined);
    toast.success('已保存');
    modelOpen.value = false;
    finishSave(name);
    void refresh(name);
  } catch (error) {
    actionError.value = managerActionErrorText(error);
  } finally {
    saving.value = null;
  }
}

// ── 文档 ─────────────────────────────────────────────────────────────
async function handleDocSave(draft: string) {
  const kind = docKind.value;
  if (!kind) return;
  const name = managerName.value;
  const base =
    kind === 'soul' ? (detail.value?.soul ?? '') : (detail.value?.agents ?? '');
  if (managerDocSaveBlocked(draft, base)) return;
  saving.value = 'doc';
  actionError.value = null;
  try {
    await updateManager.mutateAsync({
      name,
      data: kind === 'soul' ? { soul: draft } : { agents: draft },
    });
    docKind.value = null;
    finishSave(name);
    const next = await refresh(name);
    if (next && next[kind] === undefined) {
      notice.value = `${MANAGER_DOC_META[kind].file} 已提交，但 Controller 未回显该字段，无法确认已生效`;
    }
  } catch (error) {
    actionError.value = managerActionErrorText(error);
  } finally {
    saving.value = null;
  }
}

// ── Skills ───────────────────────────────────────────────────────────
async function handleSkillsSave(nextSkills: string[]) {
  const name = managerName.value;
  saving.value = 'skills';
  actionError.value = null;
  try {
    await updateManager.mutateAsync({ name, data: { skills: nextSkills } });
    skillsOpen.value = false;
    finishSave(name);
    void refresh(name);
  } catch (error) {
    actionError.value = managerActionErrorText(error);
  } finally {
    saving.value = null;
  }
}

// ── MCP ──────────────────────────────────────────────────────────────
async function handleMcpSave(
  nextServers: NonNullable<ManagerResponse['mcpServers']>,
) {
  const name = managerName.value;
  saving.value = 'mcp';
  actionError.value = null;
  try {
    await updateManager.mutateAsync({
      name,
      data: { mcpServers: nextServers },
    });
    mcpOpen.value = false;
    finishSave(name);
    void refresh(name);
  } catch (error) {
    actionError.value = managerActionErrorText(error);
  } finally {
    saving.value = null;
  }
}

// ── Env（Controller 当前契约无该字段 → 回读判定后明示未生效）──────────
async function handleEnvSave(nextEnv: Record<string, string>) {
  const name = managerName.value;
  saving.value = 'env';
  actionError.value = null;
  try {
    await updateManager.mutateAsync({ name, data: { env: nextEnv } });
    envOpen.value = false;
    finishSave(name);
    const next = await refresh(name);
    if (next && !managerEnvApplied(nextEnv, next.env)) {
      notice.value = 'Env 未生效：Controller 的 Manager 更新接口尚无 env 字段';
    }
  } catch (error) {
    actionError.value = managerActionErrorText(error);
  } finally {
    saving.value = null;
  }
}

// ── Manager 独有 Config（整对象替换）──────────────────────────────────
async function handleConfigSave() {
  const name = managerName.value;
  const payload = managerConfigPayload(cfg.value);
  saving.value = 'config';
  actionError.value = null;
  try {
    await updateManager.mutateAsync({ name, data: { config: payload } });
    finishSave(name);
    const next = await refresh(name);
    notice.value =
      next && !managerConfigApplied(payload, next.config)
        ? '配置未回读确认：Controller 详情响应未回显 config'
        : null;
  } catch (error) {
    actionError.value = managerActionErrorText(error);
  } finally {
    saving.value = null;
  }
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

const skills = computed(() => detail.value?.skills ?? view.value.skills ?? []);
const mcpServers = computed(() => detail.value?.mcpServers ?? []);
const env = computed(() => detail.value?.env ?? {});
const envKeys = computed(() => Object.keys(env.value));
const loadingText = '加载中…';
const emptyText = computed(() =>
  specReadable.value ? '未配置' : 'Controller 未回显',
);
const fallbackText = computed(() =>
  detail.value ? emptyText.value : loadingText,
);
const cfgDirty = computed(() =>
  managerConfigDirty(cfg.value, detail.value?.config),
);

const modelSummary = computed(
  () =>
    `${view.value.model || '未配置'}${view.value.modelProvider ? ` · ${view.value.modelProvider}` : ''}`,
);
const soulSummary = computed(() =>
  detail.value?.soul === undefined
    ? fallbackText.value
    : `${detail.value.soul.length} 字符`,
);
const agentsSummary = computed(() =>
  detail.value?.agents === undefined
    ? fallbackText.value
    : `${detail.value.agents.length} 字符`,
);
const skillsSummary = computed(() => {
  const list = skills.value;
  return list.length > 0
    ? `${list.slice(0, 4).join('、')}${list.length > 4 ? ` +${list.length - 4}` : ''}`
    : fallbackText.value;
});
const mcpSummary = computed(() =>
  mcpServers.value.length > 0
    ? mcpServers.value.map((server) => server.name).join('、')
    : fallbackText.value,
);
const envSummary = computed(() =>
  envKeys.value.length > 0 ? `${envKeys.value.length} 项` : fallbackText.value,
);
const skillSuggestions = computed(() =>
  (skillCatalog.value?.skills ?? []).map((skill) => skill.name),
);
</script>

<template>
  <div class="flex min-w-0 flex-col" :class="[props.class]">
    <div class="shrink-0 border-b px-3 py-3">
      <div class="flex min-w-0 items-center gap-2">
        <Crown class="size-4 shrink-0 text-violet-500" aria-hidden="true" />
        <h2 class="min-w-0 truncate text-base font-semibold">
          {{ view.name }}
        </h2>
        <Badge variant="outline" class="shrink-0 text-xs">Manager</Badge>
        <PhaseBadge kind="manager" :phase="view.phase" class="shrink-0" />
      </div>
      <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <StatusDot :phase="view.phase" />
        <span>{{ view.state || '—' }}</span>
        <span aria-hidden="true">·</span>
        <RuntimeBadge :runtime="view.runtime || ''" />
        <span class="truncate font-mono">
          {{ view.model || '未设置模型' }}
        </span>
      </div>
    </div>

    <div
      class="min-h-0 flex-1 space-y-2.5 overflow-x-hidden overflow-y-auto px-3 py-3"
    >
      <div class="flex flex-wrap items-center gap-2">
        <Button
          v-if="canWrite"
          size="sm"
          variant="outline"
          class="h-9 text-xs"
          :disabled="acting != null"
          @click="handleState(asleep ? 'Running' : 'Sleeping')"
        >
          <Loader2
            v-if="acting === 'wake' || acting === 'sleep'"
            class="mr-1 size-3.5 animate-spin"
            aria-hidden="true"
          />
          <Sun v-else-if="asleep" class="mr-1 size-3.5" aria-hidden="true" />
          <Moon v-else class="mr-1 size-3.5" aria-hidden="true" />
          {{ asleep ? '唤醒' : '休眠' }}
        </Button>
        <Button
          v-if="canWrite"
          size="sm"
          variant="outline"
          class="h-9 text-xs"
          :disabled="acting != null"
          @click="restartOpen = true"
        >
          <RefreshCw
            :class="`mr-1 size-3.5 ${acting === 'restart' ? 'animate-spin' : ''}`"
            aria-hidden="true"
          />
          重启
        </Button>
        <Button
          v-if="props.onEdit"
          size="sm"
          variant="outline"
          class="h-9 text-xs"
          @click="props.onEdit?.(view)"
        >
          <Pencil class="mr-1 size-3.5" aria-hidden="true" />
          编辑
        </Button>
        <Button
          v-if="dm"
          size="sm"
          variant="outline"
          class="h-9 text-xs"
          @click="openDm"
        >
          <MessageSquare class="mr-1 size-3.5" aria-hidden="true" />
          私聊
        </Button>
      </div>

      <p
        v-if="!canWrite"
        class="rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5 text-xs text-amber-700 dark:text-amber-400"
      >
        只读：编辑 Manager 配置需要 L1 管理员权限（Controller 管理员 token）。
        当前会话仅可查看状态与摘要。
      </p>

      <p
        v-if="notice"
        role="status"
        class="rounded-lg border border-dashed p-2.5 text-xs text-muted-foreground"
      >
        {{ notice }}
      </p>

      <p
        v-if="actionError"
        role="alert"
        class="rounded-lg border border-destructive/40 bg-destructive/5 p-2.5 text-xs text-destructive"
      >
        {{ actionError }}
      </p>

      <p
        v-if="detailError"
        role="alert"
        class="rounded-lg border border-destructive/40 p-2.5 text-xs text-destructive"
      >
        读取 Manager 详情失败：{{ detailError }}
      </p>

      <section class="space-y-1.5 rounded-lg border p-2.5" aria-label="状态">
        <Row label="Phase">
          <PhaseBadge kind="manager" :phase="view.phase" />
        </Row>
        <Row label="State">{{ view.state || '—' }}</Row>
        <Row label="Runtime">{{ view.runtime || 'qwenpaw' }}</Row>
        <Row label="镜像">
          <code class="break-all font-mono text-xs">
            {{ view.image || '—' }}
          </code>
        </Row>
        <Row label="Matrix">
          <span
            v-if="view.matrixUserID"
            class="flex min-w-0 items-center gap-1"
          >
            <code class="truncate font-mono text-xs">
              {{ view.matrixUserID }}
            </code>
            <CopyButton :text="view.matrixUserID" />
          </span>
          <template v-else>—</template>
        </Row>
        <Row label="个人房间">
          <span v-if="view.roomID" class="flex min-w-0 items-center gap-1">
            <code class="truncate font-mono text-xs">{{ view.roomID }}</code>
            <CopyButton :text="view.roomID" />
          </span>
          <template v-else>—</template>
        </Row>
        <Row label="版本">{{ view.version || '—' }}</Row>
        <Row label="欢迎消息">
          {{ view.welcomeSent ? '已发送' : '未发送' }}
        </Row>
        <Row label="最近消息">{{ view.message || '—' }}</Row>
      </section>

      <ManagerLogsCard :manager-name="managerName" :enabled="canWrite" />

      <ConfigCard
        :icon="Cpu"
        title="模型配置"
        :summary="modelSummary"
        :disabled="!canWrite"
        @click="modelOpen = true"
      />

      <ConfigCard
        :icon="Brain"
        title="SOUL.md"
        :summary="soulSummary"
        :disabled="!canWrite"
        @click="docKind = 'soul'"
      />
      <ConfigCard
        :icon="Code2"
        title="AGENTS.md"
        :summary="agentsSummary"
        :disabled="!canWrite"
        @click="docKind = 'agents'"
      />

      <ConfigCard
        :icon="Tags"
        title="Skills"
        :summary="skillsSummary"
        :disabled="!canWrite"
        @click="skillsOpen = true"
      />
      <ConfigCard
        :icon="Plug"
        title="MCP Servers"
        :summary="mcpSummary"
        :disabled="!canWrite"
        @click="mcpOpen = true"
      />
      <ConfigCard
        :icon="Package"
        title="Env"
        :summary="envSummary"
        :disabled="!canWrite"
        @click="envOpen = true"
      />

      <section
        class="space-y-2.5 rounded-lg border p-2.5"
        aria-label="Manager 配置"
      >
        <div class="flex items-center gap-2">
          <SlidersHorizontal
            class="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span class="text-xs font-semibold">Manager 配置</span>
        </div>
        <div class="grid gap-3 sm:grid-cols-3">
          <div class="min-w-0 space-y-1">
            <Label for="manager-config-heartbeat" class="text-xs">
              心跳间隔
            </Label>
            <Input
              id="manager-config-heartbeat"
              class="font-mono"
              placeholder="15m"
              :value="cfg.heartbeatInterval"
              :disabled="!canWrite || saving === 'config'"
              @update:value="
                (v: string) => (cfg = { ...cfg, heartbeatInterval: v })
              "
            />
            <p class="text-xs text-muted-foreground">留空 = 默认 15m</p>
          </div>
          <div class="min-w-0 space-y-1">
            <Label for="manager-config-idle" class="text-xs">
              Worker 空闲超时
            </Label>
            <Input
              id="manager-config-idle"
              class="font-mono"
              placeholder="720m"
              :value="cfg.workerIdleTimeout"
              :disabled="!canWrite || saving === 'config'"
              @update:value="
                (v: string) => (cfg = { ...cfg, workerIdleTimeout: v })
              "
            />
            <p class="text-xs text-muted-foreground">留空 = 默认 720m</p>
          </div>
          <div class="min-w-0 space-y-1">
            <Label for="manager-config-channel" class="text-xs">
              通知频道
            </Label>
            <Input
              id="manager-config-channel"
              class="font-mono"
              placeholder="admin-dm"
              :value="cfg.notifyChannel"
              :disabled="!canWrite || saving === 'config'"
              @update:value="
                (v: string) => (cfg = { ...cfg, notifyChannel: v })
              "
            />
            <p class="text-xs text-muted-foreground">留空 = 默认 admin-dm</p>
          </div>
        </div>
        <Button
          v-if="canWrite"
          size="sm"
          class="h-9 text-xs"
          :disabled="!cfgDirty || saving === 'config'"
          @click="handleConfigSave()"
        >
          {{ saving === 'config' ? '保存中…' : '保存配置' }}
        </Button>
      </section>
    </div>

    <AlertDialog
      :open="restartOpen"
      @update:open="(next: boolean) => (restartOpen = next)"
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>重启 Manager {{ managerName }}？</AlertDialogTitle>
          <AlertDialogDescription>
            停止并重新启动容器：运行中的进程重新读配置；进行中的任务会被中断。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="acting === 'restart'">
            取消
          </AlertDialogCancel>
          <AlertDialogAction
            :disabled="acting === 'restart'"
            @click="handleRestart()"
          >
            重启
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <ManagerModelDialog
      :open="modelOpen"
      :manager-name="managerName"
      :model="view.model ?? ''"
      :model-provider="view.modelProvider"
      :model-options="props.modelOptions"
      :session-issue="props.sessionIssue"
      :saving="saving === 'model'"
      @cancel="modelOpen = false"
      @submit="handleModelSave"
    />

    <ManagerDocDialog
      v-if="docKind"
      open
      :kind="docKind"
      :initial="(docKind === 'soul' ? detail?.soul : detail?.agents) ?? ''"
      :saving="saving === 'doc'"
      @cancel="docKind = null"
      @submit="handleDocSave"
    />

    <ManagerSkillsDialog
      :open="skillsOpen"
      :manager-name="managerName"
      :value="skills"
      :suggestions="skillSuggestions"
      :saving="saving === 'skills'"
      @cancel="skillsOpen = false"
      @submit="handleSkillsSave"
    />

    <ManagerMcpDialog
      :open="mcpOpen"
      :manager-name="managerName"
      :value="mcpServers"
      :saving="saving === 'mcp'"
      @cancel="mcpOpen = false"
      @submit="handleMcpSave"
    />

    <ManagerEnvDialog
      :open="envOpen"
      :manager-name="managerName"
      :value="env"
      :saving="saving === 'env'"
      @cancel="envOpen = false"
      @submit="handleEnvSave"
    />
  </div>
</template>
