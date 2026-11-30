<script setup lang="ts">
import type { CreateManagerRequest } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

import { computed } from 'vue';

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
import { CREATABLE_MANAGER_RUNTIMES } from '@/lib/runtime-options';

const props = defineProps<{
  isPending: boolean;
  modelOptions: ModelSelectionOption[];
  open: boolean;
  sessionIssue?: null | string;
  value: CreateManagerRequest;
}>();

const emit = defineEmits<{
  submit: [];
  'update:open': [open: boolean];
  'update:value': [next: CreateManagerRequest];
}>();

const modelCatalog = computed(() =>
  buildModelCandidateCatalog(props.modelOptions ?? []),
);

function onChange(next: CreateManagerRequest) {
  emit('update:value', next);
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-lg max-w-[95vw]">
      <DialogHeader>
        <DialogTitle>创建 Manager</DialogTitle>
      </DialogHeader>
      <div class="space-y-4 py-4">
        <div class="space-y-2">
          <Label>名称 *</Label>
          <Input
            :value="props.value.name"
            placeholder="manager-name"
            @update:value="(v: string) => onChange({ ...props.value, name: v })"
          />
        </div>
        <div class="space-y-2">
          <div class="flex items-center gap-1">
            <Label>请求模型别名</Label>
            <InfoTip label="模型访问与验证说明">
              <span class="block">
                Manager 通过 AI 网关访问模型，使用 Consumer
                凭证认证，无需提供真实 API Key。
              </span>
              <span class="mt-1 block">
                已配置别名仅表示存在模型映射。创建后请在编辑页运行「已保存配置的网关验证」。
              </span>
            </InfoTip>
          </div>
          <ModelPicker
            :providers="modelCatalog.providers"
            :provider="props.value.modelProvider ?? ''"
            :model="props.value.model ?? ''"
            :models-by-provider="modelCatalog.modelsByProvider"
            :all-models="modelCatalog.models"
            model-placeholder="例如 team-chat"
            provider-placeholder="选择或输入 Provider（留空 = 跟随默认）"
            @change="
              (provider: string, model: string) =>
                onChange({
                  ...props.value,
                  model,
                  modelProvider: provider.trim() || undefined,
                })
            "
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
            <InfoTip label="运行时选择说明">
              推荐 QwenPaw。CoPaw 已停止新建。
            </InfoTip>
          </div>
          <Select
            :value="props.value.runtime || 'openclaw'"
            @update:value="
              (runtime: string) => onChange({ ...props.value, runtime })
            "
          >
            <SelectTrigger class="w-full min-w-0">
              <SelectValue placeholder="选择运行时" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="option in CREATABLE_MANAGER_RUNTIMES"
                :key="option.value"
                :value="option.value"
              >
                {{ option.label }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="space-y-2">
          <Label>镜像</Label>
          <Input
            :value="props.value.image || ''"
            placeholder="容器镜像地址（可选）"
            @update:value="
              (v: string) => onChange({ ...props.value, image: v })
            "
          />
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="emit('update:open', false)">
          取消
        </Button>
        <Button
          :disabled="!props.value.name || props.isPending"
          @click="emit('submit')"
        >
          {{ props.isPending ? '创建中...' : '创建' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
