<script setup lang="ts">
import type { ModelSelectionOption } from '@/lib/model-catalog';

import { computed, ref, watch } from 'vue';

import ModelPicker from '@/components/dashboard/sections/shared/model-picker.vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { buildModelCandidateCatalog } from '@/lib/model-catalog';
import { Loader2 } from '@lucide/vue';

const props = defineProps<{
  managerName: string;
  model: string;
  modelOptions: ModelSelectionOption[];
  modelProvider?: string;
  open: boolean;
  saving: boolean;
  sessionIssue?: null | string;
}>();

const emit = defineEmits<{
  cancel: [];
  submit: [model: string, provider: string];
}>();

function resolveProviderHint(
  model: string,
  modelOptions: ModelSelectionOption[],
): string {
  const option = modelOptions.find((entry) => entry.alias === model.trim());
  return option?.binding?.providerName ?? '';
}

const draft = ref(props.model);
const provider = ref(props.modelProvider ?? '');
const providerTouched = ref(false);

function resetDraft() {
  draft.value = props.model;
  provider.value = props.modelProvider ?? '';
  providerTouched.value = false;
}

watch(
  () =>
    `${props.managerName}\u0000${props.model}\u0000${props.modelProvider ?? ''}`,
  resetDraft,
);

// 每次打开都从当前 spec 重新起稿（取消后重开不留上次未保存的改动）。
watch(
  () => props.open,
  (open) => {
    if (open) resetDraft();
  },
);

const providerHint = computed(() =>
  resolveProviderHint(draft.value, props.modelOptions),
);
const providerCatalog = computed(() =>
  buildModelCandidateCatalog(props.modelOptions),
);
const changed = computed(
  () => draft.value.trim() !== props.model.trim() || providerTouched.value,
);

function handleChange(nextProvider: string, nextModel: string) {
  const providerChanged = nextProvider.trim() !== provider.value.trim();
  draft.value = nextModel;
  if (providerChanged) {
    provider.value = nextProvider;
    providerTouched.value = true;
    return;
  }
  provider.value = nextProvider;
  // 选模型时若该 alias 有网关绑定、且用户没手改 provider → 自动跟随；
  // 自动填的值不标 touched，未手选就不下发（沿用 Controller 现值）。
  if (!providerTouched.value) {
    const mappedProvider = providerCatalog.value.providerByModel[nextModel];
    provider.value = mappedProvider ?? nextProvider;
  }
}

function handleSubmit() {
  const trimmedProvider = provider.value.trim();
  // 手选优先；未手选但自动跟随 binding 得到了与现值不同的 provider
  // 也一并下发；与现值相同 / 为空 = 不带（沿用 Controller 现值）。
  const submittedProvider =
    providerTouched.value ||
    trimmedProvider !== (props.modelProvider ?? '').trim()
      ? trimmedProvider
      : '';
  emit('submit', draft.value.trim(), submittedProvider);
}
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="(next: boolean) => !next && emit('cancel')"
  >
    <DialogContent class="max-w-[95vw] sm:max-w-md">
      <DialogHeader>
        <DialogTitle>编辑模型 - {{ props.managerName }}</DialogTitle>
        <DialogDescription>
          通过 AI 网关访问模型。已配置别名只表示存在映射，实际授权以网关为准。
        </DialogDescription>
      </DialogHeader>

      <div class="space-y-3 py-2">
        <ModelPicker
          :providers="providerCatalog.providers"
          :provider="provider"
          :model="draft"
          :models-by-provider="providerCatalog.modelsByProvider"
          :all-models="providerCatalog.models"
          model-placeholder="例如 team-chat"
          :provider-placeholder="
            providerHint
              ? `当前解析：${providerHint}`
              : '留空 = 保持 Controller 现值'
          "
          @change="handleChange"
        />
        <p class="text-xs text-muted-foreground">
          多 provider 部署下同时下发 model 与 provider；留空则沿用 Controller
          现值。
        </p>

        <p
          class="rounded-md border border-dashed p-2 text-xs text-muted-foreground"
        >
          子代理模型（spawn / sub）：当前 Controller 的 Manager
          更新接口未接收该字段， 这里不下发（配置后会静默失效，故不提供入口）。
        </p>
      </div>

      <DialogFooter>
        <Button variant="outline" @click="emit('cancel')">取消</Button>
        <Button
          :disabled="!changed || props.saving || !draft.trim()"
          @click="handleSubmit"
        >
          <template v-if="props.saving">
            <Loader2 class="mr-1 size-3.5 animate-spin" aria-hidden="true" />
            保存中…
          </template>
          <template v-else>保存</template>
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
