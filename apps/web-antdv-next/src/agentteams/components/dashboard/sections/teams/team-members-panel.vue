<script setup lang="ts">
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

// 团队成员分区（团队设置抽屉 B3）：Leader + Worker 行、批量模型画笔、
// 添加/移除成员。保存 = 团队 PUT（workerMembers 全量替换）+ 只对改动的行
// 逐条 PUT /workers 写模型——行内「改模型」走统一 WorkerModelDialog（直写）。
// 缺失/悬空引用红标并禁止提交（Controller 侧会 400，界面先拦）。
//
// 接口（对原版）：`onChanged` → `@changed`。
import type { TeamMemberRow } from './team-drawer-logic';

import { computed, ref } from 'vue';

import { workerPickerLabel } from '@/components/dashboard/sections/shared/member-picker';
import WorkerModelDialog from '@/components/dashboard/sections/workers/worker-model-dialog.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  useUpdateTeam,
  useUpdateWorker,
} from '@/hooks/use-agentteams-mutations';
import { formatErrorMessage } from '@/lib/api-error';
import {
  AlertTriangle,
  Bot,
  Check,
  Crown,
  Loader2,
  Plus,
  SlidersHorizontal,
  X,
} from '@lucide/vue';

import {
  applyBatchModel,
  buildMemberRows,
  buildMemberUpdate,
  changedMemberModels,
  missingMemberNames,
} from './team-drawer-logic';
import { getAvailableWorkers } from './team-selectors';

const props = defineProps<{
  modelOptions: ModelSelectionOption[];
  sessionIssue?: null | string;
  team: TeamResponse;
  workers: WorkerResponse[];
}>();

const emit = defineEmits<{
  changed: [];
}>();

type BatchRole = 'team_leader' | 'worker';

interface BatchSelection {
  model: string;
  provider: string;
}

const ROLE_LABEL: Record<TeamMemberRow['role'], string> = {
  team_leader: 'Leader',
  worker: '成员',
};

const BATCH_EMPTY = '未设置（留空 = 不刷）';

/** 批量画笔摘要：provider + model；未选择时提示留空语义。 */
function batchSummary(batch: BatchSelection): string {
  if (!batch.model) return BATCH_EMPTY;
  return batch.provider ? `${batch.provider} · ${batch.model}` : batch.model;
}

// 与原版 useState 初始化一致：只在挂载时从 team/workers 取一次，之后是本地草稿。
const rows = ref<TeamMemberRow[]>(buildMemberRows(props.team, props.workers));
const leaderBatch = ref<BatchSelection>({ provider: '', model: '' });
const workerBatch = ref<BatchSelection>({ provider: '', model: '' });
const batchDialog = ref<BatchRole | null>(null);
const modelTarget = ref<null | TeamMemberRow>(null);
const error = ref<null | string>(null);
const saving = ref(false);

const updateTeam = useUpdateTeam();
const updateWorker = useUpdateWorker();

const missing = computed(() => missingMemberNames(rows.value));
const hasLeader = computed(() =>
  rows.value.some((row) => row.role === 'team_leader'),
);
const modelChanges = computed(() => changedMemberModels(rows.value));
const memberNames = computed(() => rows.value.map((row) => row.name));
const addOptions = computed(() =>
  hasLeader.value
    ? getAvailableWorkers(props.workers, props.team.name, memberNames.value)
    : [],
);

const memberChanged = computed(() => {
  const currentNames = new Set(memberNames.value);
  const currentLeader =
    rows.value.find((row) => row.role === 'team_leader')?.name ?? '';
  const teamWorkerNames = props.team.workerNames ?? [];
  return (
    currentLeader !== (props.team.leaderName || '') ||
    teamWorkerNames.some((name) => !currentNames.has(name)) ||
    [...currentNames].some(
      (name) => name !== currentLeader && !teamWorkerNames.includes(name),
    )
  );
});
const dirty = computed(
  () => memberChanged.value || modelChanges.value.length > 0,
);
const blocked = computed(() => missing.value.length > 0 || !hasLeader.value);
const leaderCount = computed(
  () => rows.value.filter((row) => row.role === 'team_leader').length,
);
const workerCount = computed(
  () => rows.value.filter((row) => row.role === 'worker').length,
);
const leaderSummary = computed(() => batchSummary(leaderBatch.value));
const workerSummary = computed(() => batchSummary(workerBatch.value));

function isRowChanged(row: TeamMemberRow): boolean {
  return Boolean(row.model.trim()) && row.model.trim() !== row.baseModel.trim();
}

function addMember(name: string) {
  const worker = props.workers.find((item) => item.name === name);
  if (!worker) return;
  rows.value = [
    ...rows.value,
    {
      name,
      role: 'worker',
      model: worker.model || '',
      provider: worker.modelProvider ?? '',
      baseModel: worker.model || '',
      baseProvider: worker.modelProvider,
      missing: false,
    },
  ];
  error.value = null;
}

function removeMember(name: string) {
  rows.value = rows.value.filter(
    (row) => !(row.role === 'worker' && row.name === name),
  );
  error.value = null;
}

async function handleSave() {
  if (blocked.value || saving.value) return;
  saving.value = true;
  error.value = null;
  // 与原版闭包一致：本次保存用点击时刻的 rows / 改动清单。
  const snapshot = rows.value;
  const changes = modelChanges.value;
  try {
    const { leader, workerNames } = buildMemberUpdate(snapshot);
    // 成员集合没变时不要重复 PUT 团队（例如只批量改了模型）。
    if (memberChanged.value) {
      await updateTeam.mutateAsync({
        name: props.team.name,
        data: { workerNames, leader },
      });
    }
    // 成员变更成功后再逐行写模型：只发改动行，失败行单独报错。
    // modelProvider 只在行 provider 真变化且非空时携带（未改 = 保持现值）。
    for (const change of changes) {
      await updateWorker.mutateAsync({
        name: change.name,
        data: {
          model: change.model,
          ...(change.modelProvider
            ? { modelProvider: change.modelProvider }
            : {}),
        },
      });
    }
    rows.value = rows.value.map((row) => ({
      ...row,
      baseModel: row.model,
      baseProvider: row.provider.trim() || row.baseProvider,
    }));
    emit('changed');
  } catch (error_) {
    error.value = formatErrorMessage(error_);
  } finally {
    saving.value = false;
  }
}

// 批量弹窗保存：只刷本地草稿（团队保存时才逐行 PUT）；model 留空 = 清空该批选择。
async function applyBatchSelection(role: BatchRole, selection: BatchSelection) {
  const model = selection.model.trim();
  const provider = selection.provider.trim();
  const target = role === 'team_leader' ? leaderBatch : workerBatch;
  if (!model) {
    target.value = { provider: '', model: '' };
    return;
  }
  target.value = { provider, model };
  rows.value = applyBatchModel(rows.value, role, model, provider);
}

// WorkerModelDialog 保存成功时先发 `update:open(false)` 再发 `saved`（与原版
// onOpenChange → onSaved 的顺序一致）。原版 onSaved 读的是渲染闭包里的
// modelTarget（setModelTarget(null) 尚未生效）；这里 ref 是同步清空的，所以
// 另记一份「最近一次打开的行名」，否则保存成功后行内模型不会更新。
let lastModelTargetName = '';

function openRowModelDialog(row: TeamMemberRow) {
  lastModelTargetName = row.name;
  modelTarget.value = row;
}

function handleRowModelSaved(result: { model: string; provider: string }) {
  const next = result.model.trim();
  const target = modelTarget.value?.name ?? lastModelTargetName;
  if (target && next) {
    rows.value = rows.value.map((row) =>
      row.name === target
        ? {
            ...row,
            model: next,
            baseModel: next,
            provider: result.provider,
            baseProvider: result.provider || row.baseProvider,
          }
        : row,
    );
  }
  modelTarget.value = null;
  emit('changed');
}

function handleRowDialogOpenChange(open: boolean) {
  if (!open) modelTarget.value = null;
}

function handleBatchDialogOpenChange(open: boolean) {
  if (!open) batchDialog.value = null;
}
</script>

<template>
  <div class="space-y-3">
    <!-- 批量模型画笔：Leader 批 / Workers 批，选中即刷到该角色全部行 -->
    <div class="rounded-lg border bg-muted/20 p-2.5">
      <p class="text-xs font-semibold text-muted-foreground">
        批量设置模型（选中值刷到对应角色全部成员；留空 = 不改）
      </p>
      <div class="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div class="min-w-0 space-y-1" data-testid="batch-leader">
          <Label class="text-xs">Leader 批（{{ leaderCount }} 人）</Label>
          <div class="flex min-w-0 items-center gap-2">
            <div
              class="min-w-0 flex-1 truncate rounded-md border bg-background px-2 py-1.5 font-mono text-xs text-muted-foreground"
              :title="leaderSummary"
            >
              {{ leaderSummary }}
            </div>
            <Button
              variant="outline"
              size="sm"
              class="min-h-11 shrink-0 text-xs sm:min-h-9"
              @click="batchDialog = 'team_leader'"
            >
              <SlidersHorizontal class="size-3.5" aria-hidden="true" />
              设置模型
            </Button>
          </div>
        </div>
        <div class="min-w-0 space-y-1" data-testid="batch-workers">
          <Label class="text-xs">Workers 批（{{ workerCount }} 人）</Label>
          <div class="flex min-w-0 items-center gap-2">
            <div
              class="min-w-0 flex-1 truncate rounded-md border bg-background px-2 py-1.5 font-mono text-xs text-muted-foreground"
              :title="workerSummary"
            >
              {{ workerSummary }}
            </div>
            <Button
              variant="outline"
              size="sm"
              class="min-h-11 shrink-0 text-xs sm:min-h-9"
              @click="batchDialog = 'worker'"
            >
              <SlidersHorizontal class="size-3.5" aria-hidden="true" />
              设置模型
            </Button>
          </div>
        </div>
      </div>
      <p class="mt-2 text-xs text-muted-foreground break-words">
        画笔语义：选中值立即同步到对应行的「模型」（行内仍可再精修，覆盖刷值）；调整角色/新增行不会自动补刷——对那一批重新选一次即可。Provider
        与模型成对刷写；留空=不改。
      </p>
      <p
        v-if="props.sessionIssue"
        class="mt-2 text-xs text-amber-600 break-words"
      >
        模型别名组暂不可用：{{
          props.sessionIssue
        }}。内置模型与自定义输入仍可使用。
      </p>
    </div>

    <!-- 成员行 -->
    <div class="space-y-1.5">
      <div
        v-for="row in rows"
        :key="`${row.role}-${row.name}`"
        :data-testid="`member-${row.name}`"
        :class="`min-w-0 space-y-1 rounded-lg border p-2 ${
          row.missing ? 'border-red-400 bg-red-500/10' : ''
        }`"
      >
        <!-- 第一行：图标 + 姓名（占满剩余空间）+ 角色 + 改模型。
             姓名 flex-1 truncate，按钮 shrink-0，不再被 flex-wrap 挤成单字。 -->
        <div class="flex min-w-0 items-center gap-2">
          <Crown
            v-if="row.role === 'team_leader'"
            class="size-3.5 shrink-0 text-purple-500"
            aria-hidden="true"
          />
          <Bot
            v-else
            class="size-3.5 shrink-0 text-emerald-500"
            aria-hidden="true"
          />
          <span
            class="min-w-0 flex-1 truncate text-xs font-medium"
            :title="row.name"
          >
            {{ row.name }}
          </span>
          <Badge variant="outline" class="shrink-0 text-xs">
            {{ ROLE_LABEL[row.role] }}
          </Badge>
          <Button
            variant="outline"
            size="sm"
            class="min-h-11 shrink-0 text-xs sm:min-h-9"
            :disabled="row.missing"
            @click="openRowModelDialog(row)"
          >
            改模型
          </Button>
        </div>
        <!-- 第二行：模型 + 状态徽标 + 移除（仅 Worker）。 -->
        <div class="flex min-w-0 items-center gap-2">
          <span
            class="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground"
            :title="row.model || '未设置模型'"
          >
            {{ row.model || '未设置模型' }}
          </span>
          <Badge
            v-if="isRowChanged(row)"
            variant="secondary"
            class="shrink-0 text-xs text-amber-600 dark:text-amber-400"
          >
            待保存
          </Badge>
          <Badge
            v-if="row.missing"
            variant="destructive"
            class="shrink-0 text-xs"
          >
            不存在
          </Badge>
          <Button
            v-if="row.role === 'worker'"
            variant="ghost"
            size="sm"
            class="min-h-11 shrink-0 px-2 text-xs text-muted-foreground sm:min-h-9"
            :aria-label="`移除 ${row.name}`"
            @click="removeMember(row.name)"
          >
            <X class="size-3.5" aria-hidden="true" />
            移除
          </Button>
        </div>
      </div>
    </div>

    <!-- 添加成员：只从已有 Worker 选 -->
    <div class="space-y-1">
      <Label class="text-xs">添加成员（仅已有 Worker）</Label>
      <!-- key 按成员数重挂载：选完立刻回到占位符（与 MemberPicker 同款手法）。 -->
      <Select
        v-if="addOptions.length > 0"
        :key="rows.length"
        @update:value="addMember"
      >
        <SelectTrigger class="min-h-11 w-full sm:min-h-9" aria-label="添加成员">
          <SelectValue placeholder="选择 Worker 添加…" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem
            v-for="worker in addOptions"
            :key="worker.name"
            :value="worker.name"
          >
            {{ workerPickerLabel(worker.name, worker.model) }}
          </SelectItem>
        </SelectContent>
      </Select>
      <p v-else class="flex items-center gap-1 text-xs text-muted-foreground">
        <Plus class="size-3.5" aria-hidden="true" />
        没有可添加的未归属 Worker
      </p>
    </div>

    <p
      v-if="missing.length > 0"
      class="flex items-start gap-1.5 text-xs text-red-600 dark:text-red-400"
    >
      <AlertTriangle class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>
        以下 Worker 不存在：{{
          missing.join('、')
        }}——请先移除，团队配置不能引用不存在的 Worker。
      </span>
    </p>
    <p v-if="!hasLeader" class="text-xs text-red-600 dark:text-red-400">
      团队缺少 Leader（workerMembers 必须恰好包含一个 team_leader），无法保存。
    </p>
    <p v-if="error" role="alert" class="text-xs text-destructive">
      {{ error }}
    </p>

    <div class="flex items-center gap-2">
      <Button
        size="sm"
        class="min-h-11 sm:min-h-9"
        data-testid="members-save"
        :disabled="!dirty || blocked || saving"
        @click="handleSave()"
      >
        <Loader2
          v-if="saving"
          class="size-3.5 animate-spin"
          aria-hidden="true"
        />
        <Check v-else class="size-3.5" aria-hidden="true" />
        保存成员
      </Button>
      <span class="text-xs text-muted-foreground">
        {{
          modelChanges.length > 0
            ? `将更新 ${modelChanges.length} 个成员模型（只发改动行）`
            : '保存 = 全量替换成员列表'
        }}
      </span>
    </div>

    <WorkerModelDialog
      :open="!!modelTarget"
      :worker-name="modelTarget?.name ?? ''"
      :model="modelTarget?.model ?? ''"
      :model-provider="modelTarget?.provider || modelTarget?.baseProvider || ''"
      :model-options="props.modelOptions"
      :session-issue="props.sessionIssue"
      @update:open="handleRowDialogOpenChange"
      @saved="handleRowModelSaved"
    />

    <!-- 批量画笔复用同一个模型弹窗（唯一一套 ModelPicker），保存只刷本地 rows。 -->
    <WorkerModelDialog
      :open="batchDialog === 'team_leader'"
      title="批量设置模型 - Leader 批"
      worker-name="Leader 批"
      :model="leaderBatch.model"
      :model-provider="leaderBatch.provider"
      :model-options="props.modelOptions"
      :session-issue="props.sessionIssue"
      :on-save="
        (selection: BatchSelection) =>
          applyBatchSelection('team_leader', selection)
      "
      @update:open="handleBatchDialogOpenChange"
    />
    <WorkerModelDialog
      :open="batchDialog === 'worker'"
      title="批量设置模型 - Workers 批"
      worker-name="Workers 批"
      :model="workerBatch.model"
      :model-provider="workerBatch.provider"
      :model-options="props.modelOptions"
      :session-issue="props.sessionIssue"
      :on-save="
        (selection: BatchSelection) => applyBatchSelection('worker', selection)
      "
      @update:open="handleBatchDialogOpenChange"
    />
  </div>
</template>
