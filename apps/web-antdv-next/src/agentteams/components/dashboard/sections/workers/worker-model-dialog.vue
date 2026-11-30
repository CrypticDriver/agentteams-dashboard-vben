<script setup lang="ts">
import type { ModelSelectionOption } from '@/lib/model-catalog';

import { computed, ref, watch } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
import ModelPicker from '@/components/dashboard/sections/shared/model-picker.vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useUpdateWorker } from '@/hooks/use-agentteams-mutations';
import { formatErrorMessage } from '@/lib/api-error';
import { buildModelCandidateCatalog } from '@/lib/model-catalog';

/**
 * 仅编辑 model 的最小弹窗（PUT /workers/{name} 为合并语义，只下发 model）。
 * 完整表单编辑仍走列表页的 WorkerEditDialog；抽屉里的模型卡只负责这一件事。
 *
 * 1:1 插件语义：先 Provider 再 Model；provider 只在「用户真的改了」时下发，
 * 未改（含列表投影没带 provider、但解析结果等于现值）不写 modelProvider，
 * 避免外部 Higress 模式被 409 拒绝或把自动推断值写回控制器。
 */
const props = withDefaults(
  defineProps<{
    model: string;
    modelOptions: ModelSelectionOption[];
    modelProvider?: string;
    /**
     * 有值时进入批量模式：保存只回调选中值（由调用方刷本地草稿），
     * 不发 PUT /workers；单 Worker 的直写逻辑保持不变。
     */
    onSave?: (selection: { model: string; provider: string }) => Promise<void>;
    open: boolean;
    /** 由模型别名解析出的 provider 提示（只读，未显式填写时展示）。 */
    providerHint?: string;
    saveLabel?: string;
    sessionIssue?: null | string;
    /** 覆盖标题；批量画笔传「批量设置模型 - Leader 批」。 */
    title?: string;
    workerName: string;
  }>(),
  {
    modelProvider: undefined,
    onSave: undefined,
    providerHint: undefined,
    saveLabel: '保存',
    sessionIssue: undefined,
    title: undefined,
  },
);

const emit = defineEmits<{
  /** 保存成功后回传本次写入的 model/provider（团队抽屉用它同步行内基线）。 */
  saved: [result: { model: string; provider: string }];
  'update:open': [open: boolean];
}>();

const initialProvider = computed(() => (props.modelProvider ?? '').trim());
const draft = ref(props.model);
const provider = ref(initialProvider.value);
const providerTouched = ref(false);
const saveError = ref<null | string>(null);
const lastRequestBody = ref<null | string>(null);
const saving = ref(false);

watch(
  () => `${props.workerName}\u0000${props.model}\u0000${initialProvider.value}`,
  () => {
    draft.value = props.model;
    provider.value = initialProvider.value;
    providerTouched.value = false;
    saveError.value = null;
    lastRequestBody.value = null;
    saving.value = false;
  },
  { flush: 'sync' },
);

const updateWorker = useUpdateWorker();
const { isPending: updatePending } = updateWorker;
const catalog = computed(() => buildModelCandidateCatalog(props.modelOptions));
const changed = computed(
  () =>
    draft.value.trim() !== props.model.trim() ||
    provider.value.trim() !== initialProvider.value,
);
const pending = computed(() =>
  props.onSave ? saving.value : updatePending.value,
);
const primaryLabel = computed(() =>
  pending.value ? '保存中...' : props.saveLabel,
);

function handlePickerChange(nextProvider: string, nextModel: string) {
  const providerChanged = nextProvider.trim() !== provider.value.trim();
  draft.value = nextModel;
  saveError.value = null;
  if (providerChanged) {
    provider.value = nextProvider;
    providerTouched.value = true;
    return;
  }
  // 选模型时若该 alias 有网关绑定、且用户没手改 provider → 自动跟随。
  if (!providerTouched.value) {
    const mappedProvider = catalog.value.providerByModel[nextModel];
    provider.value = mappedProvider ?? (nextModel ? provider.value : '');
  }
}

function handleSave() {
  const trimmedModel = draft.value.trim();
  const trimmedProvider = provider.value.trim();
  if (props.onSave) {
    // 批量模式：只回调选择，由调用方刷本地 rows；不发 PUT。
    saveError.value = null;
    saving.value = true;
    void props
      .onSave({ provider: trimmedProvider, model: trimmedModel })
      .then(() => {
        emit('update:open', false);
        emit('saved', { model: trimmedModel, provider: trimmedProvider });
      })
      .catch((error: unknown) => {
        saveError.value = formatErrorMessage(error);
      })
      .finally(() => {
        saving.value = false;
      });
    return;
  }
  const data: { model: string; modelProvider?: string } = {
    model: trimmedModel,
  };
  // 只在 provider 真的变化且非空时下发；未改/空 = 保持控制器现值。
  if (trimmedProvider && trimmedProvider !== initialProvider.value) {
    data.modelProvider = trimmedProvider;
  }
  const workerName = props.workerName;
  lastRequestBody.value = JSON.stringify(data);
  saveError.value = null;
  updateWorker.mutate(
    { name: workerName, data },
    {
      onSuccess: () => {
        emit('update:open', false);
        emit('saved', { model: trimmedModel, provider: trimmedProvider });
      },
      onError: (error) => {
        saveError.value = formatErrorMessage(error);
        // 诊断：只记录方法/路径/脱敏 body（不含 token）。
        console.error('[WorkerModelDialog] 更新模型失败', {
          request: {
            method: 'PUT',
            path: `/api/agentteams/workers/${encodeURIComponent(workerName)}`,
            body: data,
          },
          error,
        });
      },
    },
  );
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent
      class="w-full min-w-0 max-w-[95vw] items-start overflow-x-hidden overflow-y-auto sm:max-w-md"
    >
      <DialogHeader>
        <DialogTitle>
          {{ props.title ?? `编辑模型 - ${props.workerName}` }}
        </DialogTitle>
      </DialogHeader>
      <div class="min-w-0 space-y-2 py-2">
        <div class="flex items-center gap-1">
          <Label>模型访问与验证说明</Label>
          <InfoTip label="模型访问与验证说明">
            Worker 通过 AI
            网关访问模型。已配置别名仅表示存在模型映射，请运行「已保存配置的网关验证」确认授权与调用。
          </InfoTip>
        </div>
        <ModelPicker
          :providers="catalog.providers"
          :provider="provider"
          :model="draft"
          :models-by-provider="catalog.modelsByProvider"
          :all-models="catalog.models"
          :provider-placeholder="
            props.providerHint
              ? `当前解析：${props.providerHint}`
              : '选择或输入 Provider'
          "
          model-placeholder="例如 team-chat"
          @change="handlePickerChange"
        />
        <p
          v-if="props.providerHint && !provider.trim()"
          class="text-xs text-muted-foreground break-words"
        >
          当前解析：{{ props.providerHint }}
        </p>
        <p class="text-xs text-muted-foreground break-words">
          {{
            props.onSave
              ? '选中的 Provider 与模型会成对刷写到该批全部成员的本地草稿；保存「成员」时才写回。留空 = 不改。'
              : '多 provider 部署下先选 Provider 再选 Model；Provider 只在改动时下发。留空 = 不绑定 provider，沿用控制器现值。'
          }}
        </p>
        <p
          v-if="props.sessionIssue"
          class="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words"
        >
          模型别名组暂不可用：{{
            props.sessionIssue
          }}。内置模型与自定义输入仍可使用。
        </p>
        <div
          v-if="saveError"
          role="alert"
          class="space-y-1 rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive"
        >
          <p class="break-words">{{ saveError }}</p>
          <p
            v-if="lastRequestBody"
            class="break-words font-mono text-xs text-muted-foreground"
          >
            请求：PUT /api/agentteams/workers/{{
              encodeURIComponent(props.workerName)
            }}
            · body {{ lastRequestBody }}
          </p>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="emit('update:open', false)">
          取消
        </Button>
        <Button :disabled="!changed || pending" @click="handleSave">
          {{ primaryLabel }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
