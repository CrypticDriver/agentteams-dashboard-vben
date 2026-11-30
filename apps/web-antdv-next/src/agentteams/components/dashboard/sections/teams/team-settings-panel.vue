<script setup lang="ts">
import type { CreateTeamRequest, WorkerResponse } from '@/lib/agentteams-api';
import type { LlmTuningKey, LlmTuningRecord } from '@/lib/llm-tuning';

// 团队设置面板（无 Sheet / 无 Dialog 的 body）——「团队与Agent」页内联详情与
// TeamDrawer 共用的唯一实现（F7 单一数据源）。对齐工作台插件「配置团队」
// 四分区 + 千锻 + 加入未归属 Worker + 危险区。
//
// 保存边界（与插件一致）：
//   · 基本信息（含 心跳间隔 / 子代理默认模型）+ 团队 LLM 调优 = 同一次
//     PUT /teams（字段级 diff；心跳/子代理留空 = null 清空）；
//   · 团队成员 = PUT /teams（workerMembers 全量替换）+ 只对改动行
//     PUT /workers {model, modelProvider?}；
//   · 团队技能 / 分配矩阵 / MCP = 各自独立保存（PUT /workers）。
//
// 删除团队带 6 秒撤销（插件 doDeleteTeam 语义）：先快照（含
// workerMembers / heartbeatEvery / peerMentions / subagentModel），
// 删除成功后 toast.warning + 「撤销（按快照重建）」= createTeam。
//
// 面板根：标题栏（名称 + 阶段 + 保存）+ 可滚动分区体。
// 调用方必须按 team.name key 重挂载，保证「切队重建草稿、同队草稿不丢」。
//
// 权限（照原版，不加严不放宽）：只有危险区的「删除团队」按 userLevel >= 3
// 门控；保存 / 成员 / 技能 / 加入未归属 Worker 的按钮原版都没有按等级禁用，
// 只读账号点了由后端拒绝。原版危险区文案写「管理员（L1）」而判断用
// userLevel >= 3，文案与判断口径不一致，照留。
import type { TeamBasicDraft } from './team-drawer-logic';
import type { TeamSettingsPanelProps } from './team-settings-panel';

import { computed, ref } from 'vue';

import CopyButton from '@/components/dashboard/copy-button.vue';
import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import LlmTuningFields from '@/components/dashboard/sections/workers/llm-tuning-fields.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/core/toast';
import {
  useCreateTeam,
  useDeleteTeam,
  useUpdateTeam,
} from '@/hooks/use-agentteams-mutations';
import { formatErrorMessage } from '@/lib/api-error';
import { findLlmTuningError, pickLlmTuning } from '@/lib/llm-tuning';
import { computeTeamAnalytics } from '@/lib/team-analytics';
import {
  AlertTriangle,
  Check,
  Loader2,
  Puzzle,
  SlidersHorizontal,
  Trash2,
  UserCog,
  UserPlus,
  Users,
} from '@lucide/vue';

import {
  buildBasicDraft,
  buildBasicUpdate,
  standaloneWorkers,
} from './team-drawer-logic';
import TeamMembersPanel from './team-members-panel.vue';
import SettingsSection from './team-settings-panel-settings-section.vue';
import SummaryRow from './team-settings-panel-summary-row.vue';
import TeamSkillsPanel from './team-skills-panel.vue';

const props = defineProps<TeamSettingsPanelProps>();

const emit = defineEmits<{
  changed: [];
  /** 删除成功后（抽屉 = 关抽屉；内联页 = 清选中回落）。 */
  deleted: [];
}>();

const expanded = ref<Set<string>>(new Set(['basic', 'members']));
const basic = ref<TeamBasicDraft>(buildBasicDraft(props.team));
const llm = ref<LlmTuningRecord>(pickLlmTuning(props.team));
const saving = ref(false);
const error = ref<null | string>(null);
const notices = ref<string[]>([]);
const deleteOpen = ref(false);
const confirmName = ref('');
const deleting = ref(false);
const joining = ref<null | string>(null);

const updateTeam = useUpdateTeam();
const deleteTeam = useDeleteTeam();
const createTeam = useCreateTeam();

const analytics = computed(() =>
  computeTeamAnalytics(props.team, props.workers),
);
const standalone = computed(() =>
  standaloneWorkers(props.allTeams, props.workers),
);
const showPeerMentions = computed(
  () => typeof props.team.peerMentions === 'boolean',
);
const llmError = computed(() => findLlmTuningError(llm.value));

function toggle(id: string) {
  const next = new Set(expanded.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  expanded.value = next;
}

function patchBasic(next: Partial<TeamBasicDraft>) {
  basic.value = { ...basic.value, ...next };
}

function handleLlmChange(key: LlmTuningKey, value: string) {
  llm.value = { ...llm.value, [key]: value };
}

async function handleSaveBasic() {
  if (saving.value) return;
  if (llmError.value) {
    error.value = `${llmError.value.label}：${llmError.value.message}`;
    return;
  }
  const team = props.team;
  const data = buildBasicUpdate(team, basic.value, llm.value);
  if (Object.keys(data).length === 0) {
    toast.info('没有需要保存的改动');
    return;
  }
  saving.value = true;
  error.value = null;
  try {
    const updated = await updateTeam.mutateAsync({ name: team.name, data });
    // 上游 PUT 的静默忽略（空描述 / 未接收 workerIdleTimeout）如实提示。
    const nextNotices: string[] = [];
    if (
      data.description !== undefined &&
      (updated?.description ?? '') !== data.description
    ) {
      nextNotices.push('描述未生效：上游 PUT 忽略空描述（清空需另行处理）');
    }
    if (
      data.workerIdleTimeout !== undefined &&
      (updated?.workerIdleTimeout ?? '').trim() !==
        (data.workerIdleTimeout ?? '').trim()
    ) {
      nextNotices.push(
        '空闲超时未确认：后端未回显该字段（controller v1.2.x 的团队 PUT 尚未接收 workerIdleTimeout）',
      );
    }
    if (data.teamName && (updated?.teamName ?? '') !== data.teamName) {
      nextNotices.push('团队名称未生效：请检查后端返回');
    }
    notices.value = nextNotices;
    llm.value = pickLlmTuning(updated ?? team);
    emit('changed');
  } catch (error_) {
    error.value = formatErrorMessage(error_);
  } finally {
    saving.value = false;
  }
}

async function handleJoin(worker: WorkerResponse) {
  if (joining.value) return;
  const team = props.team;
  // 与插件 doAddWorker 同语义：已是现有成员 → info，不发起 PUT。
  if (
    team.leaderName === worker.name ||
    (team.workerNames ?? []).includes(worker.name)
  ) {
    toast.info('该 Worker 已是团队现有成员');
    return;
  }
  joining.value = worker.name;
  try {
    const workerNames = [
      ...new Set([...(team.workerNames ?? []), worker.name]),
    ];
    await updateTeam.mutateAsync({
      name: team.name,
      data: {
        workerNames,
        leader: team.leaderName ? { name: team.leaderName } : null,
      },
    });
    emit('changed');
  } catch (error_) {
    toast.error(formatErrorMessage(error_));
  } finally {
    joining.value = null;
  }
}

async function handleDelete() {
  const team = props.team;
  if (confirmName.value.trim() !== team.name || deleting.value) return;
  deleting.value = true;
  // 删除前快照（插件 doDeleteTeam）：撤销 = 按快照 createTeam 重建。
  // 原版 team.leaderName 为空时快照不带 leader（类型上 leader 必填），照留。
  const snapshot = {
    name: team.name,
    ...(team.teamName ? { teamName: team.teamName } : {}),
    ...(team.description ? { description: team.description } : {}),
    ...(team.leaderName ? { leader: { name: team.leaderName } } : {}),
    workerNames: (team.workerNames ?? []).filter(Boolean),
    ...(team.heartbeatEvery ? { heartbeatEvery: team.heartbeatEvery } : {}),
    ...(typeof team.peerMentions === 'boolean'
      ? { peerMentions: team.peerMentions }
      : {}),
    ...(team.subagentModel ? { subagentModel: team.subagentModel } : {}),
  } as CreateTeamRequest;
  try {
    await deleteTeam.mutateAsync(team.name);
    deleteOpen.value = false;
    emit('deleted');
    toast.warning(`团队 ${team.name} 已删除（房间历史与容器状态不随之恢复）`, {
      duration: 6000,
      action: {
        label: '撤销（按快照重建）',
        onClick: () => {
          createTeam.mutate(snapshot, {
            onSuccess: () => {
              toast.success(`团队 ${team.name} 已按快照重建`);
              emit('changed');
            },
            onError: (error_) => {
              toast.error(`重建失败：${formatErrorMessage(error_)}`);
            },
          });
        },
      },
    });
  } catch (error_) {
    toast.error(formatErrorMessage(error_));
  } finally {
    deleting.value = false;
  }
}

function openDelete() {
  confirmName.value = '';
  deleteOpen.value = true;
}

function handleDeleteOpenChange(open: boolean) {
  deleteOpen.value = open;
  if (!open) confirmName.value = '';
}
</script>

<template>
  <div
    data-slot="team-drawer-body"
    class="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden"
  >
    <!-- 标题栏：名称 + 阶段 + 保存（C2：保存随面板标题，对齐插件 PaneHeader） -->
    <div class="flex shrink-0 items-center gap-1.5 border-b px-3 py-2">
      <Users class="size-4 shrink-0 text-status-done" aria-hidden="true" />
      <span class="min-w-0 flex-1 truncate text-sm font-semibold">
        {{ props.team.name }}
      </span>
      <PhaseBadge kind="team" :phase="props.team.phase" class="shrink-0" />
      <Button
        size="sm"
        class="min-h-11 shrink-0 text-xs sm:min-h-9"
        data-testid="basic-save"
        :disabled="saving"
        @click="handleSaveBasic()"
      >
        <Loader2
          v-if="saving"
          class="size-3.5 animate-spin"
          aria-hidden="true"
        />
        <Check v-else class="size-3.5" aria-hidden="true" />
        保存
      </Button>
    </div>

    <div
      class="min-h-0 flex-1 space-y-2.5 overflow-x-hidden overflow-y-auto px-3 py-3"
    >
      <!-- 1. 基本信息 -->
      <SettingsSection
        title="基本信息"
        :icon="Users"
        :expanded="expanded.has('basic')"
        @toggle="toggle('basic')"
      >
        <div class="space-y-2">
          <div class="space-y-1 rounded-md bg-muted/20 p-2">
            <SummaryRow label="阶段">
              <span class="flex items-center gap-1.5">
                <StatusDot :phase="props.team.phase" />
                <PhaseBadge kind="team" :phase="props.team.phase" />
              </span>
            </SummaryRow>
            <SummaryRow label="Leader">
              <span class="font-mono">{{ props.team.leaderName || '-' }}</span>
            </SummaryRow>
            <SummaryRow label="Workers">
              <span>
                {{ props.team.readyWorkers }}/{{ props.team.totalWorkers }} 就绪
              </span>
            </SummaryRow>
            <SummaryRow label="团队房间">
              <span
                v-if="props.team.teamRoomID"
                class="flex min-w-0 items-center gap-1"
              >
                <span class="truncate font-mono">
                  {{ props.team.teamRoomID }}
                </span>
                <CopyButton :text="props.team.teamRoomID" />
              </span>
              <template v-else>-</template>
            </SummaryRow>
            <SummaryRow label="Leader DM">
              <span
                v-if="props.team.leaderDMRoomID"
                class="flex min-w-0 items-center gap-1"
              >
                <span class="truncate font-mono">
                  {{ props.team.leaderDMRoomID }}
                </span>
                <CopyButton :text="props.team.leaderDMRoomID" />
              </span>
              <template v-else>-</template>
            </SummaryRow>
            <SummaryRow label="健康度">
              <span class="flex flex-wrap items-center gap-1.5">
                <Badge
                  :variant="
                    analytics.trend === 'healthy' ? 'secondary' : 'outline'
                  "
                  class="text-xs"
                >
                  {{ analytics.label }}
                </Badge>
                <span class="text-muted-foreground">
                  就绪率 {{ analytics.readinessPct }}% · 成员健康
                  {{ analytics.healthScore }}
                </span>
              </span>
            </SummaryRow>
          </div>

          <div class="space-y-1">
            <Label for="team-drawer-team-name" class="text-xs">团队名称</Label>
            <Input
              id="team-drawer-team-name"
              class="min-h-11 text-xs sm:min-h-9"
              :value="basic.teamName"
              placeholder="显示名称"
              @update:value="(value: string) => patchBasic({ teamName: value })"
            />
          </div>
          <div class="space-y-1">
            <Label for="team-drawer-description" class="text-xs">描述</Label>
            <Textarea
              id="team-drawer-description"
              class="min-h-16 text-xs"
              :rows="2"
              :value="basic.description"
              placeholder="团队描述"
              @update:value="
                (value: string) => patchBasic({ description: value })
              "
            />
          </div>
          <div class="space-y-1">
            <Label for="team-drawer-idle-timeout" class="text-xs">
              空闲超时（workerIdleTimeout，如 720m）
            </Label>
            <Input
              id="team-drawer-idle-timeout"
              class="min-h-11 text-xs sm:min-h-9"
              :value="basic.workerIdleTimeout"
              placeholder="720m"
              @update:value="
                (value: string) => patchBasic({ workerIdleTimeout: value })
              "
            />
          </div>
          <div class="space-y-1">
            <Label for="team-drawer-heartbeat" class="text-xs">
              心跳间隔（heartbeatEvery，如 10m）
            </Label>
            <Input
              id="team-drawer-heartbeat"
              class="min-h-11 text-xs sm:min-h-9"
              :value="basic.heartbeatEvery"
              placeholder="如 10m（留空 = 清空）"
              @update:value="
                (value: string) => patchBasic({ heartbeatEvery: value })
              "
            />
          </div>
          <div class="space-y-1">
            <Label for="team-drawer-subagent-model" class="text-xs">
              子代理默认模型（subagentModel）
            </Label>
            <Input
              id="team-drawer-subagent-model"
              class="min-h-11 text-xs sm:min-h-9"
              :value="basic.subagentModel"
              placeholder="留空 = 继承各 Worker 主模型"
              @update:value="
                (value: string) => patchBasic({ subagentModel: value })
              "
            />
          </div>
          <div v-if="showPeerMentions" class="flex min-h-11 items-center gap-2">
            <Switch
              id="team-drawer-peer-mentions"
              :checked="basic.peerMentions ?? false"
              @update:checked="
                (checked: boolean) => patchBasic({ peerMentions: checked })
              "
            />
            <Label for="team-drawer-peer-mentions" class="text-xs">
              peerMentions（团队成员可互 @）
            </Label>
          </div>
          <div
            v-if="notices.length > 0"
            role="status"
            class="space-y-1 rounded-md border border-status-waiting/30 bg-status-waiting/10 p-2"
          >
            <p
              v-for="notice in notices"
              :key="notice"
              class="text-xs text-status-waiting"
            >
              {{ notice }}
            </p>
          </div>
          <p v-if="error" role="alert" class="text-xs text-destructive">
            {{ error }}
          </p>
        </div>
      </SettingsSection>

      <!-- 2. LLM 调优（团队级默认，随基本信息保存） -->
      <SettingsSection
        title="LLM 调优"
        :icon="SlidersHorizontal"
        :expanded="expanded.has('llm')"
        @toggle="toggle('llm')"
      >
        <div class="space-y-2">
          <p class="text-xs text-muted-foreground">
            团队级默认：成员 Worker 未单独设置时继承。留空 = 不设置；保存随团队
            PUT。
          </p>
          <LlmTuningFields
            :values="llm"
            :disabled="saving"
            id-prefix="team-drawer-llm"
            @change="handleLlmChange"
          />
          <p v-if="llmError" class="text-xs text-destructive">
            {{ llmError.label }}：{{ llmError.message }}
          </p>
        </div>
      </SettingsSection>

      <!-- 3. 团队成员 -->
      <SettingsSection
        title="团队成员"
        :icon="UserCog"
        :expanded="expanded.has('members')"
        @toggle="toggle('members')"
      >
        <TeamMembersPanel
          :team="props.team"
          :workers="props.workers"
          :model-options="props.modelOptions"
          :session-issue="props.sessionIssue"
          @changed="emit('changed')"
        />
      </SettingsSection>

      <!-- 4. 团队技能（默认收起） -->
      <SettingsSection
        title="团队技能"
        :icon="Puzzle"
        :expanded="expanded.has('skills')"
        @toggle="toggle('skills')"
      >
        <TeamSkillsPanel
          :team="props.team"
          :workers="props.workers"
          @changed="emit('changed')"
        />
      </SettingsSection>

      <!-- 5. 千锻入口只在「团队与Agent」拓扑头部（对齐插件 TeamSection）。 -->

      <!-- 6. 加入未归属 Worker -->
      <SettingsSection
        title="加入未归属 Worker"
        :icon="UserPlus"
        :expanded="expanded.has('standalone')"
        @toggle="toggle('standalone')"
      >
        <div class="space-y-2">
          <p
            v-if="standalone.length === 0"
            class="text-xs text-muted-foreground"
          >
            没有未归属任何团队的 Worker。
          </p>
          <div v-else class="space-y-1.5">
            <div
              v-for="worker in standalone"
              :key="worker.name"
              class="flex min-w-0 items-center gap-2 rounded-lg border p-2"
            >
              <StatusDot :phase="worker.phase" />
              <span class="min-w-0 flex-1 truncate font-mono text-xs">
                {{ worker.name }}
              </span>
              <Button
                variant="outline"
                size="sm"
                class="min-h-11 shrink-0 text-xs sm:min-h-9"
                :disabled="joining !== null"
                @click="handleJoin(worker)"
              >
                <Loader2
                  v-if="joining === worker.name"
                  class="size-3.5 animate-spin"
                  aria-hidden="true"
                />
                <UserPlus v-else class="size-3.5" aria-hidden="true" />
                加入本团队
              </Button>
            </div>
          </div>
          <p class="text-xs text-muted-foreground">
            一键加入 = PUT 合并进当前团队成员（保留原有成员，角色 = worker）。
          </p>
        </div>
      </SettingsSection>

      <!-- 7. 危险区 -->
      <SettingsSection
        title="危险区"
        :icon="AlertTriangle"
        :expanded="expanded.has('danger')"
        @toggle="toggle('danger')"
      >
        <div class="space-y-2">
          <template v-if="props.userLevel >= 3">
            <Button
              variant="destructive"
              class="min-h-11 text-xs"
              data-testid="danger-delete"
              @click="openDelete"
            >
              <Trash2 class="size-3.5" aria-hidden="true" />
              删除团队
            </Button>
            <p class="text-xs text-muted-foreground">
              成员 Worker 保留（变为未归属）；团队房间与团队配置删除后不可恢复。
            </p>
          </template>
          <p v-else class="text-xs text-muted-foreground">
            删除团队需要管理员（L1）权限。
          </p>
        </div>
      </SettingsSection>
    </div>

    <Dialog :open="deleteOpen" @update:open="handleDeleteOpenChange">
      <DialogContent class="max-w-[95vw] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>删除团队 {{ props.team.name }}</DialogTitle>
          <DialogDescription>
            团队房间与团队配置将删除；成员 Worker
            保留（变为未归属）。请核对团队名后确认。
          </DialogDescription>
        </DialogHeader>
        <div class="space-y-1.5 py-2">
          <Label for="team-delete-confirm" class="text-xs">
            输入团队名以确认
          </Label>
          <Input
            id="team-delete-confirm"
            v-model:value="confirmName"
            class="min-h-11 text-xs sm:min-h-9"
            :placeholder="props.team.name"
          />
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            class="min-h-11 sm:min-h-9"
            @click="deleteOpen = false"
          >
            取消
          </Button>
          <Button
            variant="destructive"
            class="min-h-11 sm:min-h-9"
            data-testid="danger-delete-confirm"
            :disabled="confirmName.trim() !== props.team.name || deleting"
            @click="handleDelete()"
          >
            {{ deleting ? '删除中…' : '确认删除' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
