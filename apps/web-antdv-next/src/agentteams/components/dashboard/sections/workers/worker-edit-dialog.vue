<script setup lang="ts">
import type { ModelSelectionOption } from '@/lib/model-catalog';

import type { WorkerEditForm } from './worker-edit-dialog';

import { computed, ref, watch } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
import McpSelector from '@/components/dashboard/sections/mcps/mcp-selector.vue';
import ModelPicker from '@/components/dashboard/sections/shared/model-picker.vue';
import SkillSelector from '@/components/dashboard/sections/skills/skill-selector.vue';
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
import { buildModelCandidateCatalog } from '@/lib/model-catalog';
import { runtimeLabel } from '@/lib/runtime-labels';
import {
  CREATABLE_WORKER_RUNTIMES,
  isLegacyCopaw,
} from '@/lib/runtime-options';

import WorkerEnvEditor from './worker-env-editor.vue';
import WorkerGatewayProbe from './worker-gateway-probe.vue';

const props = withDefaults(
  defineProps<{
    envEditable?: boolean;
    isPending: boolean;
    modelOptions: ModelSelectionOption[];
    /** 控制器现值（未改不写回；只在表单里出现真变化的值）。 */
    modelProvider?: string;
    open: boolean;
    sessionIssue?: null | string;
    value: WorkerEditForm;
    workerName: null | string;
  }>(),
  { envEditable: false, modelProvider: undefined, sessionIssue: undefined },
);

const emit = defineEmits<{
  submit: [];
  'update:open': [open: boolean];
  'update:value': [next: WorkerEditForm];
}>();

const envValid = ref(true);
const initialProvider = computed(() => (props.modelProvider ?? '').trim());
const provider = ref(initialProvider.value);
watch(
  () => props.open,
  (open) => {
    if (open) provider.value = initialProvider.value;
  },
  { flush: 'sync' },
);

const modelCatalog = computed(() =>
  buildModelCandidateCatalog(props.modelOptions ?? []),
);
const currentRuntime = computed(() => props.value.runtime || '');
const legacyCopaw = computed(() => isLegacyCopaw(props.value.runtime));
const currentRuntimeListed = computed(
  () =>
    !currentRuntime.value ||
    isLegacyCopaw(currentRuntime.value) ||
    CREATABLE_WORKER_RUNTIMES.some(
      (option) => option.value === currentRuntime.value,
    ),
);

function change(next: WorkerEditForm) {
  emit('update:value', next);
}

function handleModelChange(nextProvider: string, nextModel: string) {
  const trimmed = nextProvider.trim();
  provider.value = nextProvider;
  const { modelProvider: _dropped, ...rest } = props.value;
  const next: WorkerEditForm = { ...rest, model: nextModel };
  // provider 真变化且非空才带；未改（或改回原值）= 不下发，沿用控制器现值。
  if (trimmed && trimmed !== initialProvider.value) {
    next.modelProvider = trimmed;
  }
  change(next);
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent
      class="sm:max-w-lg max-w-[95vw] max-h-[90vh] overflow-y-auto"
    >
      <DialogHeader>
        <DialogTitle>编辑 Worker - {{ props.workerName }}</DialogTitle>
      </DialogHeader>
      <div class="space-y-4 py-4">
        <div class="space-y-2">
          <div class="flex items-center gap-1">
            <Label>请求模型别名</Label>
            <InfoTip label="模型访问与验证说明">
              Worker 通过 AI
              网关访问模型。已配置别名仅表示存在模型映射，请运行「已保存配置的网关验证」确认授权与调用。
            </InfoTip>
          </div>
          <ModelPicker
            :providers="modelCatalog.providers"
            :provider="provider"
            :model="props.value.model ?? ''"
            :models-by-provider="modelCatalog.modelsByProvider"
            :all-models="modelCatalog.models"
            model-placeholder="例如 team-chat"
            provider-placeholder="选择或输入 Provider"
            @change="handleModelChange"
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
        <div class="space-y-2">
          <div class="flex items-center gap-1">
            <Label>运行时</Label>
            <InfoTip v-if="legacyCopaw" label="CoPaw 升级说明">
              将运行时改为 QwenPaw
              后保存即可升级；升级前请备份持久化数据，并避免在任务执行中切换。
            </InfoTip>
          </div>
          <Select :value="props.value.runtime || ''" disabled>
            <SelectTrigger class="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem v-if="legacyCopaw" value="copaw" disabled>
                CoPaw（存量，请升级到 QwenPaw）
              </SelectItem>
              <SelectItem
                v-if="!currentRuntimeListed"
                :value="currentRuntime"
                disabled
              >
                {{ runtimeLabel(currentRuntime) }}（存量）
              </SelectItem>
              <SelectItem
                v-for="option in CREATABLE_WORKER_RUNTIMES"
                :key="option.value"
                :value="option.value"
              >
                {{ option.label }}
              </SelectItem>
            </SelectContent>
          </Select>
          <p class="text-xs text-muted-foreground">
            运行时切换暂不可用（上游运行时适配尚未就绪）
          </p>
          <p
            v-if="legacyCopaw"
            class="text-xs text-amber-600 dark:text-amber-400"
          >
            CoPaw 已停止新建，保存后升级到 QwenPaw。
          </p>
        </div>
        <div class="space-y-2">
          <Label>镜像</Label>
          <Input
            :value="props.value.image || ''"
            placeholder="容器镜像地址（可选）"
            @update:value="(image: string) => change({ ...props.value, image })"
          />
        </div>
        <div class="space-y-2">
          <Label>技能</Label>
          <SkillSelector
            :value="props.value.skills || []"
            @update:value="
              (skills: string[]) =>
                change({
                  ...props.value,
                  skills: skills.length > 0 ? skills : undefined,
                })
            "
          />
        </div>
        <div class="space-y-2">
          <Label>关联 Agents（逗号分隔）</Label>
          <Input
            :value="props.value.agents || ''"
            placeholder="agent1, agent2"
            @update:value="
              (agents: string) =>
                change({ ...props.value, agents: agents || undefined })
            "
          />
        </div>
        <div class="space-y-2">
          <Label>MCP Servers</Label>
          <McpSelector
            :value="props.value.mcpServers || []"
            @update:value="
              (mcpServers: NonNullable<WorkerEditForm['mcpServers']>) =>
                change({ ...props.value, mcpServers })
            "
          />
        </div>
        <div class="space-y-2">
          <Label>环境变量</Label>
          <WorkerEnvEditor
            v-if="props.envEditable"
            :key="props.workerName ?? undefined"
            :value="props.value.env || {}"
            @update:value="
              (env: Record<string, string>) => change({ ...props.value, env })
            "
            @validity-change="(valid: boolean) => (envValid = valid)"
          />
          <p v-else class="text-xs text-muted-foreground">
            需要管理员权限及支持环境变量编辑的 Controller。
          </p>
        </div>
        <WorkerGatewayProbe
          v-if="props.workerName"
          :key="props.workerName"
          :worker-name="props.workerName"
        />
      </div>
      <DialogFooter>
        <Button variant="outline" @click="emit('update:open', false)">
          取消
        </Button>
        <Button
          :disabled="props.isPending || !envValid"
          @click="emit('submit')"
        >
          {{ props.isPending ? '保存中...' : '保存' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
