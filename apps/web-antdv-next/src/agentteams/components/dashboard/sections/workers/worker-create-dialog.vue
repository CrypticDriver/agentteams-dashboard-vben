<script setup lang="ts">
import type { CreateWorkerRequest } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

import type { AgentSpecTemplateOption } from './worker-create-dialog';

import { computed, ref, watch } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
import McpSelector from '@/components/dashboard/sections/mcps/mcp-selector.vue';
import ModelPicker from '@/components/dashboard/sections/shared/model-picker.vue';
import SoulField from '@/components/dashboard/sections/shared/soul-field.vue';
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
import {
  trustedCatalogServerNames,
  useMcpCatalog,
} from '@/hooks/use-mcp-catalog';
import { agentteamsApi } from '@/lib/agentteams-api';
import { buildModelCandidateCatalog } from '@/lib/model-catalog';
import { modelVerdictText, validateModelValue } from '@/lib/model-verdict';
import { workerNameError } from '@/lib/resource-name';
import { CREATABLE_WORKER_RUNTIMES } from '@/lib/runtime-options';
import { AlertTriangle, Check, Loader2, Wand2, X } from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    agentSpecs?: AgentSpecTemplateOption[];
    isPending: boolean;
    modelOptions: ModelSelectionOption[];
    open: boolean;
    sessionIssue?: null | string;
    value: CreateWorkerRequest;
  }>(),
  { agentSpecs: undefined, sessionIssue: undefined },
);

const emit = defineEmits<{
  submit: [];
  'update:open': [open: boolean];
  'update:value': [next: CreateWorkerRequest];
}>();

const nameError = computed(() => workerNameError(props.value.name));
const selectedTemplate = ref('');
const templateLoading = ref(false);
const templateNote = ref<null | string>(null);
const templateError = ref<null | string>(null);

// G2 写前校验（对齐插件）：候选 = alias 组（configured ∪ builtin 16）；
// error（路径/URL/空格，9/2 /models 事故硬规则）禁提交，
// warn（未命中 alias 组）两步「确认强写」。
const modelCandidates = computed(() =>
  (props.modelOptions ?? []).map((option) => option.alias),
);
const modelVerdict = computed(() =>
  validateModelValue(props.value.model ?? '', modelCandidates.value),
);
const modelCatalog = computed(() =>
  buildModelCandidateCatalog(props.modelOptions ?? []),
);
// provider/model 失配：该 alias 在网关里绑定的是另一个 provider。只提示不阻塞，
// 与插件 providerModelMismatch 语义一致（用户可能有意做跨 provider 覆盖）。
const boundProvider = computed(
  () => modelCatalog.value.providerByModel[(props.value.model ?? '').trim()],
);
const providerMismatch = computed(() =>
  Boolean(
    props.value.modelProvider &&
    (props.value.model ?? '').trim() &&
    boundProvider.value &&
    boundProvider.value !== props.value.modelProvider,
  ),
);
const confirmForceWrite = ref(false);
// B7 21.1: catalog 上标记 trusted 的 MCP server 在新建 Worker 时默认勾选
// （操作员可手动取消）；catalog 不可用（旧 Controller 404）时退化为无默认。
const mcpCatalog = useMcpCatalog();
const defaultMcpNames = computed(() =>
  trustedCatalogServerNames(mcpCatalog.value),
);
// 重开弹窗时重置强写确认。
watch(
  () => props.open,
  (open) => {
    if (open) confirmForceWrite.value = false;
  },
  { flush: 'sync' },
);

function change(next: CreateWorkerRequest) {
  emit('update:value', next);
}

function sanitizeTemplateName(templateName: string): string {
  return templateName.replaceAll(/[^a-z0-9-]/g, '-').slice(0, 63);
}

async function handleTemplateSelect(templateName: string) {
  if (!templateName || templateName === '__none__') {
    selectedTemplate.value = '';
    templateNote.value = null;
    templateError.value = null;
    return;
  }
  selectedTemplate.value = templateName;
  templateError.value = null;

  // 与原版一致：回填以「选择模板那一刻」的表单值为底。
  const value = props.value;
  const spec = (props.agentSpecs ?? []).find((s) => s.name === templateName);
  if (!spec?.version) {
    change({ ...value, name: sanitizeTemplateName(templateName) });
    templateNote.value = '该模板缺少版本信息，仅预填名称';
    return;
  }

  templateLoading.value = true;
  try {
    const mapping = await agentteamsApi.getAgentSpecDetail(
      templateName,
      spec.version,
    );
    change({
      ...value,
      name: mapping.name,
      image: mapping.image || value.image,
      runtime: mapping.runtime,
      soul: mapping.soul || value.soul,
    });
    const parts: string[] = [];
    if (mapping.description) parts.push(mapping.description);
    if (mapping.from) parts.push(`来源 ${mapping.from}`);
    templateNote.value = parts.join(' · ') || null;
  } catch (error) {
    templateError.value =
      error instanceof Error ? error.message : '模板解析失败，可手动填写';
    change({ ...value, name: sanitizeTemplateName(templateName) });
  } finally {
    templateLoading.value = false;
  }
}

function handlePickerChange(provider: string, model: string) {
  confirmForceWrite.value = false;
  change({
    ...props.value,
    model,
    modelProvider: provider.trim() || undefined,
  });
}

function handleCreateClick() {
  if (modelVerdict.value.level === 'warn') {
    confirmForceWrite.value = true;
    return;
  }
  emit('submit');
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent
      class="sm:max-w-lg max-w-[95vw] max-h-[90vh] overflow-hidden flex flex-col p-0 gap-0"
    >
      <DialogHeader class="px-6 pt-6 pb-2 shrink-0">
        <DialogTitle>创建 Worker</DialogTitle>
      </DialogHeader>

      <div class="flex-1 min-h-0 overflow-y-auto px-6 py-2 space-y-4">
        <div
          v-if="props.agentSpecs && props.agentSpecs.length > 0"
          class="rounded-lg border p-3 bg-muted/20 min-w-0"
        >
          <div class="flex items-center gap-2 mb-2">
            <Wand2 class="h-4 w-4 shrink-0 text-violet-500" />
            <Label class="text-sm font-medium">从模板创建</Label>
            <Loader2
              v-if="templateLoading"
              class="h-3.5 w-3.5 animate-spin text-muted-foreground"
            />
          </div>
          <Select
            :value="selectedTemplate || undefined"
            :disabled="templateLoading"
            @update:value="handleTemplateSelect"
          >
            <SelectTrigger class="w-full min-w-0">
              <SelectValue placeholder="选择 AgentSpec 模板..." />
            </SelectTrigger>
            <SelectContent class="max-w-[min(100vw-2rem,28rem)]">
              <SelectItem value="__none__">手动创建</SelectItem>
              <SelectItem
                v-for="spec in props.agentSpecs"
                :key="spec.name"
                :value="spec.name"
                class="min-w-0"
              >
                <span class="block truncate">
                  <span class="font-medium">{{ spec.name }}</span>
                  <span
                    v-if="spec.description"
                    class="text-muted-foreground ml-2 text-xs"
                  >
                    - {{ spec.description.slice(0, 40) }}
                  </span>
                </span>
              </SelectItem>
            </SelectContent>
          </Select>
          <p
            v-if="templateNote"
            class="mt-2 text-xs text-muted-foreground break-words"
          >
            {{ templateNote }}
          </p>
          <p
            v-if="templateError"
            class="mt-2 text-xs text-amber-600 dark:text-amber-400 break-words"
          >
            {{ templateError }}
          </p>
          <p
            v-if="
              selectedTemplate &&
              selectedTemplate !== '__none__' &&
              !templateLoading
            "
            class="mt-1 text-xs text-muted-foreground"
          >
            已按模板预填名称、镜像、运行时与 Soul，可在下方修改后再创建。
          </p>
        </div>

        <div class="space-y-2 min-w-0">
          <Label>名称 *</Label>
          <Input
            class="w-full min-w-0"
            :value="props.value.name"
            placeholder="worker-name"
            @update:value="(name: string) => change({ ...props.value, name })"
          />
          <p v-if="nameError" class="text-xs text-red-600 dark:text-red-400">
            {{ nameError }}
          </p>
        </div>

        <div class="space-y-2 min-w-0">
          <div class="flex items-center gap-1">
            <Label>运行时 *</Label>
            <InfoTip label="运行时选择说明">
              推荐 QwenPaw。CoPaw 已停止新建；存量实例请在 Worker 卡片上升级。
            </InfoTip>
          </div>
          <Select
            :value="props.value.runtime"
            @update:value="
              (v: string) =>
                change({
                  ...props.value,
                  runtime: v as CreateWorkerRequest['runtime'],
                })
            "
          >
            <SelectTrigger class="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="option in CREATABLE_WORKER_RUNTIMES"
                :key="option.value"
                :value="option.value"
              >
                {{ option.label }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div class="space-y-2 min-w-0">
          <div class="flex items-center gap-1">
            <Label>请求模型别名</Label>
            <InfoTip label="模型访问与验证说明">
              <span class="block">
                Worker 通过 AI 网关访问模型，使用 Consumer
                凭证认证，无需提供真实 API Key。
              </span>
              <span class="mt-1 block">
                创建后请在编辑页运行「已保存配置的网关验证」，以该 Worker 的
                Consumer 身份确认授权与调用。
              </span>
            </InfoTip>
          </div>
          <div class="min-w-0 w-full overflow-hidden">
            <ModelPicker
              :providers="modelCatalog.providers"
              :provider="props.value.modelProvider ?? ''"
              :model="props.value.model ?? ''"
              :models-by-provider="modelCatalog.modelsByProvider"
              :all-models="modelCatalog.models"
              model-placeholder="例如 team-chat"
              provider-placeholder="选择或输入 Provider（留空 = 跟随默认）"
              @change="handlePickerChange"
            />
          </div>
          <p
            v-if="providerMismatch"
            class="text-xs text-amber-600 dark:text-amber-400 break-words"
          >
            模型「{{ props.value.model }}」在网关中绑定到 Provider「{{
              boundProvider
            }}」，与当前 Provider「{{
              props.value.modelProvider
            }}」不一致；提交仍按当前选择写入。
          </p>
          <p
            v-if="props.sessionIssue"
            class="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words"
          >
            模型别名组暂不可用：{{
              props.sessionIssue
            }}。内置模型与自定义输入仍可使用。
          </p>
          <p
            :class="`flex items-start gap-1 text-xs break-words ${
              modelVerdict.level === 'error'
                ? 'text-red-600 dark:text-red-400'
                : modelVerdict.level === 'warn'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
            }`"
          >
            <X
              v-if="modelVerdict.level === 'error'"
              class="mt-0.5 size-3.5 shrink-0"
              aria-hidden="true"
            />
            <AlertTriangle
              v-else-if="modelVerdict.level === 'warn'"
              class="mt-0.5 size-3.5 shrink-0"
              aria-hidden="true"
            />
            <Check v-else class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>{{
              modelVerdictText(
                modelVerdict,
                props.value.model ?? '',
                modelCandidates,
              )
            }}</span>
          </p>
        </div>

        <div class="space-y-2 min-w-0">
          <Label>镜像</Label>
          <Input
            class="w-full min-w-0"
            :value="props.value.image || ''"
            placeholder="容器镜像地址（可选）"
            @update:value="(image: string) => change({ ...props.value, image })"
          />
        </div>

        <div class="space-y-2 min-w-0">
          <Label>Soul</Label>
          <SoulField
            :value="props.value.soul || ''"
            placeholder="Worker 人格描述（可选）"
            :rows="3"
            @update:value="(soul: string) => change({ ...props.value, soul })"
          />
        </div>

        <div class="space-y-2 min-w-0">
          <Label>技能</Label>
          <div class="min-w-0 w-full overflow-hidden">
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
        </div>

        <div class="space-y-2 min-w-0">
          <Label>关联 Agents（逗号分隔）</Label>
          <Input
            class="w-full min-w-0"
            :value="props.value.agents || ''"
            placeholder="agent1, agent2"
            @update:value="
              (agents: string) =>
                change({ ...props.value, agents: agents || undefined })
            "
          />
        </div>

        <div class="space-y-2 min-w-0">
          <Label>MCP Servers</Label>
          <div class="min-w-0 w-full overflow-hidden">
            <McpSelector
              :value="props.value.mcpServers || []"
              :default-selected-names="defaultMcpNames"
              @update:value="
                (mcpServers: NonNullable<CreateWorkerRequest['mcpServers']>) =>
                  change({
                    ...props.value,
                    mcpServers: mcpServers.length > 0 ? mcpServers : undefined,
                  })
              "
            />
          </div>
        </div>
      </div>

      <DialogFooter
        class="px-6 py-4 shrink-0 border-t flex-col items-stretch gap-3 sm:flex-col"
      >
        <div
          v-if="modelVerdict.level === 'warn' && confirmForceWrite"
          class="flex items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <span class="break-words">
            模型「{{ (props.value.model ?? '').trim() }}」未命中 alias
            组，将按原样写入，确认强写？
          </span>
          <span class="flex shrink-0 gap-1.5">
            <Button
              variant="outline"
              size="sm"
              @click="confirmForceWrite = false"
            >
              返回修改
            </Button>
            <Button
              size="sm"
              :disabled="props.isPending"
              @click="emit('submit')"
            >
              确认强写
            </Button>
          </span>
        </div>
        <div class="flex items-center justify-end gap-2">
          <Button variant="outline" @click="emit('update:open', false)">
            取消
          </Button>
          <Button
            :disabled="
              !props.value.name ||
              !!nameError ||
              props.isPending ||
              modelVerdict.level === 'error'
            "
            @click="handleCreateClick"
          >
            {{ props.isPending ? '创建中...' : '创建' }}
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
