<script setup lang="ts">
import type { ModelSelectionOption } from '@/lib/model-catalog';

import type { ManagerEditForm } from './manager-edit-dialog';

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
import {
  CREATABLE_MANAGER_RUNTIMES,
  isLegacyCopaw,
} from '@/lib/runtime-options';

const props = defineProps<{
  isPending: boolean;
  managerName: null | string;
  modelOptions: ModelSelectionOption[];
  /** 控制器现值（未改不写回；只在表单里出现真变化的值）。 */
  modelProvider?: string;
  open: boolean;
  sessionIssue?: null | string;
  value: ManagerEditForm;
}>();

const emit = defineEmits<{
  submit: [];
  'update:open': [open: boolean];
  'update:value': [next: ManagerEditForm];
}>();

const initialProvider = computed(() => (props.modelProvider ?? '').trim());
const provider = ref(initialProvider.value);

watch(
  () => props.open,
  (open) => {
    if (open) provider.value = initialProvider.value;
  },
);

const modelCatalog = computed(() =>
  buildModelCandidateCatalog(props.modelOptions ?? []),
);

function onChange(next: ManagerEditForm) {
  emit('update:value', next);
}

function handleModelChange(nextProvider: string, nextModel: string) {
  const trimmed = nextProvider.trim();
  provider.value = nextProvider;
  const next: ManagerEditForm = { ...props.value, model: nextModel };
  // provider 真变化且非空才带；未改（或改回原值）= 不下发，沿用控制器现值。
  if (trimmed && trimmed !== initialProvider.value)
    next.modelProvider = trimmed;
  else delete next.modelProvider;
  onChange(next);
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-lg max-w-[95vw]">
      <DialogHeader>
        <DialogTitle>编辑 Manager - {{ props.managerName }}</DialogTitle>
      </DialogHeader>
      <div class="space-y-4 py-4">
        <div class="space-y-2">
          <div class="flex items-center gap-1">
            <Label>请求模型别名</Label>
            <InfoTip label="模型访问与验证说明">
              Manager 通过 AI
              网关访问模型。已配置别名仅表示存在模型映射，请运行「已保存配置的网关验证」。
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
          <Label>运行时</Label>
          <Select :value="props.value.runtime || ''" disabled>
            <SelectTrigger class="w-full min-w-0">
              <SelectValue placeholder="选择运行时" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-if="isLegacyCopaw(props.value.runtime)"
                value="copaw"
                disabled
              >
                CoPaw（存量，请升级到 QwenPaw）
              </SelectItem>
              <SelectItem
                v-for="option in CREATABLE_MANAGER_RUNTIMES"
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
            v-if="isLegacyCopaw(props.value.runtime)"
            class="text-xs text-amber-600 dark:text-amber-400"
          >
            CoPaw 已停止新建。将运行时改为 QwenPaw
            后保存即可升级；升级前请备份持久化数据。
          </p>
        </div>
        <div class="space-y-2">
          <Label>镜像</Label>
          <Input
            :value="props.value.image || ''"
            placeholder="容器镜像地址"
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
        <Button :disabled="props.isPending" @click="emit('submit')">
          {{ props.isPending ? '更新中...' : '更新' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
