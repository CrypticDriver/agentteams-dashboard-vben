<script setup lang="ts">
import type {
  CreateTeamRequest,
  WorkerResponse,
  WorkerRuntime,
} from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

import { computed, ref } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
import { workerPickerLabel } from '@/components/dashboard/sections/shared/member-picker';
import MemberPicker from '@/components/dashboard/sections/shared/member-picker.vue';
import ModelPicker from '@/components/dashboard/sections/shared/model-picker.vue';
import SoulField from '@/components/dashboard/sections/shared/soul-field.vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { agentteamsApi } from '@/lib/agentteams-api';
import { buildModelCandidateCatalog } from '@/lib/model-catalog';
import { workerNameError } from '@/lib/resource-name';
import {
  CREATABLE_WORKER_RUNTIMES,
  rejectCopawCreate,
} from '@/lib/runtime-options';
import { Loader2 } from '@lucide/vue';

/**
 * 创建团队（对齐插件建队卡：Worker 从已有 CR 选择，**且可内联新建 Worker**
 * ——9/13 装验反馈，参考插件 CrdManage「＋ 新建 Worker（Worker CRD）」
 * 折叠区：先 POST /workers 显式建 CR，再把名字编入团队；Controller 调和
 * 拉镜像起容器（数分钟就绪），可先保存团队，Worker 就绪后自动生效）。
 *
 * 接口（对原版）：`open` + `onOpenChange` → `v-model:open`；`value` +
 * `onChange` → `v-model:value`；`onSubmit` → `@submit`；`onWorkerCreated`
 * → `@worker-created`（内联新建 Worker 成功后通知上层刷新 workers 查询）。
 */
const props = defineProps<{
  isPending: boolean;
  modelOptions: ModelSelectionOption[];
  open: boolean;
  sessionIssue?: null | string;
  value: CreateTeamRequest;
  workers: WorkerResponse[];
}>();

const emit = defineEmits<{
  submit: [];
  'update:open': [open: boolean];
  'update:value': [next: CreateTeamRequest];
  workerCreated: [name: string];
}>();

interface NewWorkerDraft {
  model: string;
  modelProvider: string;
  name: string;
  role: 'leader' | 'worker';
  runtime: WorkerRuntime;
  soul: string;
}

const RUNTIME_OPTIONS: { label: string; value: WorkerRuntime }[] =
  CREATABLE_WORKER_RUNTIMES.map((option) =>
    option.value === 'openclaw'
      ? { ...option, label: 'OpenClaw（默认）' }
      : option,
  );

/**
 * 建队内联新建 Worker 的空白表单（对齐插件 nw 初始态）。
 * role：对齐插件 CrdManage 成员行 { name, role }——新建 Worker 后选择
 * Leader（team_leader）还是普通 Worker（9/13 装验反馈：dashboard 建队 leader
 * 只能从现有的选，应参考插件允许新建即 leader）。
 */
const EMPTY_NEW_WORKER: NewWorkerDraft = {
  name: '',
  runtime: 'openclaw',
  model: '',
  modelProvider: '',
  soul: '',
  role: 'worker',
};

const workerNames = computed(() => props.value.workerNames ?? []);
// 内联新建 Worker 走 POST /workers（CreateWorkerRequest 支持 modelProvider），
// 因此与 Worker 创建页共用 provider-first 的 ModelPicker。
const modelCatalog = computed(() =>
  buildModelCandidateCatalog(props.modelOptions ?? []),
);

// ── 内联新建 Worker（对齐插件：显式 POST /workers 后入队，不靠隐式自动建站）──
const nwOpen = ref(false);
const nw = ref<NewWorkerDraft>({ ...EMPTY_NEW_WORKER });
const nwBusy = ref(false);
const nwError = ref<null | string>(null);
/**
 * 本会话内联新建成功、但父级 workers 查询尚未刷新的条目——并入选项列表，
 * 让 Leader/Workers 下拉立即可选（否则新名字在下拉里缺席，role=leader
 * 自动填入的 Leader 值在 Select 中显示空白）。
 */
const createdWorkers = ref<{ model?: string; name: string }[]>([]);

// 选项条目 = 已有 Worker + 本会话新建（父级刷新前的补充项，携带创建时填的模型）。
const allWorkers = computed<{ model?: string; name: string }[]>(() => {
  const knownNames = new Set(props.workers.map((worker) => worker.name));
  const createdExtras = createdWorkers.value.filter(
    (entry) => !knownNames.has(entry.name),
  );
  return [
    ...props.workers.map((worker) => ({
      name: worker.name,
      model: worker.model,
    })),
    ...createdExtras,
  ];
});

const selectedWorkers = computed(() =>
  allWorkers.value.filter((worker) => workerNames.value.includes(worker.name)),
);
const workersWithoutModel = computed(() =>
  selectedWorkers.value.filter((worker) => !worker.model?.trim()),
);
// Leader 从已有（或本会话新建）Worker 里选；Worker 选项排除当前 Leader（不重复编入）。
const workerOptions = computed(() =>
  allWorkers.value
    .filter((worker) => worker.name !== props.value.leader?.name)
    .map((worker) => ({
      value: worker.name,
      label: workerPickerLabel(worker.name, worker.model),
    })),
);

const nwNameError = computed(() => workerNameError(nw.value.name));
const nwDuplicate = computed(() =>
  allWorkers.value.some((worker) => worker.name === nw.value.name.trim()),
);
const nwInTeam = computed(() =>
  workerNames.value.includes(nw.value.name.trim()),
);

function patch(next: Partial<CreateTeamRequest>) {
  emit('update:value', { ...props.value, ...next });
}

function handleNwName(name: string) {
  nw.value = { ...nw.value, name };
  nwError.value = null;
}

function handleNwModel(provider: string, model: string) {
  nw.value = { ...nw.value, modelProvider: provider.trim(), model };
}

async function submitNewWorker() {
  const draft = nw.value;
  const name = draft.name.trim();
  if (!name || nwNameError.value) return;
  if (nwInTeam.value) {
    nwError.value = '该 Worker 已在团队 Workers 中';
    return;
  }
  if (nwDuplicate.value) {
    nwError.value = '该 Worker 已存在，请从下方 Workers 列表选择';
    return;
  }
  const blocked = rejectCopawCreate(draft.runtime);
  if (blocked) {
    nwError.value = blocked;
    return;
  }
  nwBusy.value = true;
  nwError.value = null;
  try {
    await agentteamsApi.createWorker({
      name,
      runtime: draft.runtime,
      model: draft.model.trim() || undefined,
      modelProvider: draft.modelProvider.trim() || undefined,
      soul: draft.soul.trim() || undefined,
    });
    // role=leader：新建 Worker 直接成为本团队 Leader（对齐插件成员行 role
    // 选择；Controller team CRD 的 team_leader 引用该名字，就绪前保存合法）。
    emit('update:value', {
      ...props.value,
      workerNames: [...workerNames.value, name],
      ...(draft.role === 'leader' ? { leader: { name } } : {}),
    });
    createdWorkers.value = [
      ...createdWorkers.value,
      { name, model: draft.model.trim() || undefined },
    ];
    emit('workerCreated', name);
    nw.value = { ...EMPTY_NEW_WORKER };
    nwOpen.value = false;
  } catch (error) {
    nwError.value = error instanceof Error ? error.message : 'Worker 创建失败';
  } finally {
    nwBusy.value = false;
  }
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent
      class="sm:max-w-lg max-w-[95vw] max-h-[90vh] overflow-y-auto"
    >
      <DialogHeader>
        <DialogTitle>创建团队</DialogTitle>
      </DialogHeader>
      <div class="space-y-4 py-4">
        <div class="space-y-2">
          <Label>名称 *</Label>
          <Input
            :value="props.value.name"
            placeholder="team-name"
            @update:value="(next: string) => patch({ name: next })"
          />
        </div>
        <div class="space-y-2">
          <Label>Leader *</Label>
          <Select
            v-if="allWorkers.length > 0"
            :value="props.value.leader?.name || undefined"
            @update:value="(name: string) => patch({ leader: { name } })"
          >
            <SelectTrigger class="w-full min-w-0">
              <SelectValue placeholder="选择 Leader（已有或新建 Worker）" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="worker in allWorkers"
                :key="worker.name"
                :value="worker.name"
              >
                {{ workerPickerLabel(worker.name, worker.model) }}
              </SelectItem>
            </SelectContent>
          </Select>
          <p v-else class="text-xs text-muted-foreground">
            暂无 Worker，先在下方「新建 Worker」创建（可创建后直接设为
            Leader），或到 Worker 列表创建后再建团队
          </p>
        </div>
        <div class="space-y-2">
          <Label>团队名称</Label>
          <Input
            :value="props.value.teamName || ''"
            placeholder="显示名称（可选）"
            @update:value="(next: string) => patch({ teamName: next })"
          />
        </div>
        <div class="space-y-2">
          <Label>描述</Label>
          <Textarea
            :value="props.value.description || ''"
            placeholder="团队描述（可选）"
            :rows="3"
            @update:value="(next: string) => patch({ description: next })"
          />
        </div>

        <!-- 内联新建 Worker（对齐插件折叠区；默认收起，建队主路径仍是选已有） -->
        <div class="rounded-md border border-dashed border-border p-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            @click="nwOpen = !nwOpen"
          >
            {{ nwOpen ? '收起' : '＋ 新建 Worker（Worker CRD）' }}
          </Button>
          <div v-if="nwOpen" class="mt-3 space-y-3">
            <div class="space-y-1">
              <Label class="text-xs">Worker 名（唯一，小写字母/数字/-）</Label>
              <Input
                :value="nw.name"
                placeholder="worker-name"
                @update:value="handleNwName"
              />
              <p
                v-if="nwNameError"
                class="text-xs text-red-600 dark:text-red-400"
              >
                {{ nwNameError }}
              </p>
            </div>
            <!-- 对齐插件 CrdManage 成员行 { name, role }：新建 Worker 后
                 选择 Leader（team_leader）还是普通 Worker。 -->
            <div class="space-y-1">
              <Label class="text-xs">创建后</Label>
              <Select
                :value="nw.role"
                @update:value="
                  (v: string) =>
                    (nw = { ...nw, role: v as 'leader' | 'worker' })
                "
              >
                <SelectTrigger class="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="worker">
                    普通 Worker（加入 Workers 列表）
                  </SelectItem>
                  <SelectItem value="leader">
                    团队 Leader（设为本团队 Leader）
                  </SelectItem>
                </SelectContent>
              </Select>
              <p
                v-if="nw.role === 'leader'"
                class="text-xs text-emerald-600 dark:text-emerald-400"
              >
                创建后该 Worker 将设为本团队 Leader（上方 Leader
                选择自动填入）。
              </p>
            </div>
            <div class="space-y-1">
              <Label class="text-xs">运行时</Label>
              <Select
                :value="nw.runtime"
                @update:value="
                  (v: string) => (nw = { ...nw, runtime: v as WorkerRuntime })
                "
              >
                <SelectTrigger class="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem
                    v-for="option in RUNTIME_OPTIONS"
                    :key="option.value"
                    :value="option.value"
                  >
                    {{ option.label }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div class="space-y-1">
              <div class="flex items-center gap-1">
                <Label class="text-xs">请求模型</Label>
                <InfoTip label="模型访问与验证说明">
                  已配置别名仅表示存在模型映射，尚未验证该 Worker
                  的授权和调用结果。
                </InfoTip>
              </div>
              <!-- 内联新建 Worker 实际走 POST /workers，CreateWorkerRequest 支持
                   modelProvider；与 Worker 创建页同用 provider-first 选择。 -->
              <ModelPicker
                :providers="modelCatalog.providers"
                :provider="nw.modelProvider"
                :model="nw.model"
                :models-by-provider="modelCatalog.modelsByProvider"
                :all-models="modelCatalog.models"
                provider-placeholder="选择或输入 Provider（留空 = 跟随默认）"
                model-placeholder="留空 = 跟随集群默认"
                @change="handleNwModel"
              />
              <p
                v-if="props.sessionIssue"
                class="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words"
              >
                模型别名组暂不可用：{{
                  props.sessionIssue
                }}。内置模型与自定义输入仍可使用。
              </p>
            </div>
            <div class="space-y-1">
              <Label class="text-xs">SOUL</Label>
              <SoulField
                :value="nw.soul"
                placeholder="SOUL（可选，多行，worker ≤150 行）"
                :rows="2"
                @update:value="(soul: string) => (nw = { ...nw, soul })"
              />
            </div>
            <p v-if="nwError" class="text-xs text-red-600 dark:text-red-400">
              {{ nwError }}
            </p>
            <Button
              type="button"
              size="sm"
              :disabled="
                !nw.name.trim() ||
                !!nwNameError ||
                nwDuplicate ||
                nwInTeam ||
                nwBusy
              "
              @click="submitNewWorker()"
            >
              <Loader2
                v-if="nwBusy"
                class="h-3.5 w-3.5 animate-spin"
                aria-hidden="true"
              />
              {{
                nwBusy
                  ? '创建中...'
                  : nw.role === 'leader'
                    ? '创建并设为 Leader'
                    : '创建并加入团队'
              }}
            </Button>
            <p class="text-xs text-muted-foreground">
              创建后由 Controller
              调和器拉镜像起容器（数分钟就绪）；可先保存团队，Worker
              就绪后自动生效。
            </p>
          </div>
        </div>

        <div class="space-y-2">
          <Label>Workers（从已有 Worker 选择）</Label>
          <MemberPicker
            :options="workerOptions"
            :selected="workerNames"
            placeholder="选择 Worker 添加…"
            @add="
              (name: string) => patch({ workerNames: [...workerNames, name] })
            "
            @remove="
              (name: string) =>
                patch({ workerNames: workerNames.filter((w) => w !== name) })
            "
          />
        </div>
        <div
          class="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground space-y-1"
        >
          <p>
            团队模型由 Leader 运行时与成员 Worker 的“请求模型别名”分别管理。
          </p>
          <p
            v-if="workersWithoutModel.length > 0"
            class="text-amber-600 dark:text-amber-400"
          >
            以下已选 Worker 仍需配置模型：{{
              workersWithoutModel.map((worker) => worker.name).join('、')
            }}
          </p>
          <p
            v-else-if="selectedWorkers.length > 0"
            class="text-emerald-600 dark:text-emerald-400"
          >
            已选 Worker 均已填写请求模型别名。
          </p>
          <p v-else>添加成员后可在此检查成员模型配置。</p>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="emit('update:open', false)">
          取消
        </Button>
        <Button
          :disabled="
            !props.value.name || !props.value.leader?.name || props.isPending
          "
          @click="emit('submit')"
        >
          {{ props.isPending ? '创建中...' : '创建' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
