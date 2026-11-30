<script setup lang="ts">
import type { ModelPickerProps } from './model-picker';

import { computed, useId } from 'vue';

import { Combobox } from '@/components/ui/combobox';
import { Label } from '@/components/ui/label';

import {
  keepModelForProvider,
  LOCAL_PROVIDER,
  modelOptionsForProvider,
} from './model-picker';

const props = withDefaults(defineProps<ModelPickerProps>(), {
  localProviderLabel: LOCAL_PROVIDER,
  modelAriaLabel: '请求模型别名',
  modelLabel: '请求模型别名',
  modelPlaceholder: '选择或输入模型',
  providerAriaLabel: 'Provider',
  providerLabel: 'Provider',
  providerPlaceholder: '选择或输入 Provider',
});

const emit = defineEmits<{
  change: [provider: string, model: string];
}>();

const providerId = useId();
const modelId = useId();

const currentProvider = computed(() => props.provider.trim());
// 空 provider 在 UI 上显示为哨兵，写回时再还原为空串。
const providerDisplay = computed(
  () => currentProvider.value || props.localProviderLabel,
);
const providerOptions = computed(() => [
  props.localProviderLabel,
  ...props.providers.filter((item) => item !== props.localProviderLabel),
  // 当前值不在目录里也要能看见并保留（可自由输入的 provider）。
  ...(currentProvider.value &&
  currentProvider.value !== props.localProviderLabel &&
  !props.providers.includes(currentProvider.value)
    ? [currentProvider.value]
    : []),
]);

const modelOptions = computed(() => {
  const modelCandidates = modelOptionsForProvider(
    props.modelsByProvider,
    props.allModels,
    currentProvider.value,
  );
  return props.model && !modelCandidates.includes(props.model)
    ? [props.model, ...modelCandidates]
    : modelCandidates;
});

function handleProviderChange(next: string) {
  const real = next.trim() === props.localProviderLabel ? '' : next.trim();
  emit(
    'change',
    real,
    keepModelForProvider(
      props.modelsByProvider,
      props.allModels,
      real,
      props.model,
    ),
  );
}
</script>

<template>
  <div class="min-w-0 space-y-2">
    <div class="min-w-0 space-y-1">
      <Label :for="providerId">{{ props.providerLabel }}</Label>
      <Combobox
        :id="providerId"
        class="w-full min-w-0"
        :value="providerDisplay"
        :options="providerOptions"
        :placeholder="props.providerPlaceholder"
        :disabled="props.disabled"
        :aria-label="props.providerAriaLabel"
        @update:value="handleProviderChange"
      />
    </div>
    <div class="min-w-0 space-y-1">
      <Label :for="modelId">{{ props.modelLabel }}</Label>
      <Combobox
        :id="modelId"
        class="w-full min-w-0"
        :value="props.model"
        :options="modelOptions"
        :placeholder="props.modelPlaceholder"
        :disabled="props.disabled"
        :aria-label="props.modelAriaLabel"
        @update:value="emit('change', currentProvider, $event)"
      />
    </div>
  </div>
</template>
