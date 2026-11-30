<script setup lang="ts">
import type { ModelAccessPair } from '@/lib/model-access';
import type { ModelCandidateCatalog } from '@/lib/model-catalog';

import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { modelOptionsForProvider } from '@/lib/model-catalog';
import { Plus, Trash2 } from '@lucide/vue';

const props = defineProps<{
  catalog: ModelCandidateCatalog;
  disabled: boolean;
  entries: ModelAccessPair[];
}>();

const emit = defineEmits<{
  change: [next: ModelAccessPair[]];
}>();

function patch(index: number, next: ModelAccessPair) {
  emit(
    'change',
    props.entries.map((item, i) => (i === index ? next : item)),
  );
}

// 两者一填一空 = 不完整行：行内红字先提示，保存门另有汇总拦截。
function incomplete(entry: ModelAccessPair) {
  return Boolean(entry.provider.trim()) !== Boolean(entry.model.trim());
}

function patchModel(index: number, entry: ModelAccessPair, model: string) {
  patch(index, {
    ...entry,
    model,
    // 选模型时按 binding 反查 provider；已填 provider 不覆盖。
    provider:
      entry.provider.trim() || !model.trim()
        ? entry.provider
        : (props.catalog.providerByModel[model.trim()] ?? ''),
  });
}
</script>

<template>
  <div class="space-y-1.5">
    <div v-for="(entry, index) in props.entries" :key="index" class="space-y-1">
      <div class="flex flex-wrap items-center gap-1.5">
        <Combobox
          :value="entry.provider"
          :options="props.catalog.providers"
          :aria-label="`provider ${index + 1}`"
          placeholder="provider（如 higress）"
          class="min-w-[120px] flex-1"
          :disabled="props.disabled"
          @update:value="
            (provider: string) => patch(index, { ...entry, provider })
          "
        />
        <Combobox
          :value="entry.model"
          :options="modelOptionsForProvider(props.catalog, entry.provider)"
          :aria-label="`model ${index + 1}`"
          placeholder="model（路由 alias）"
          class="min-w-[120px] flex-1"
          :disabled="props.disabled"
          @update:value="(model: string) => patchModel(index, entry, model)"
        />
        <Button
          variant="ghost"
          size="icon"
          class="min-h-11 min-w-11 shrink-0 text-muted-foreground"
          :aria-label="`删除模型行 ${index + 1}`"
          :disabled="props.disabled"
          @click="
            emit(
              'change',
              props.entries.filter((_, i) => i !== index),
            )
          "
        >
          <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
      <p v-if="incomplete(entry)" class="text-xs text-destructive">
        provider 与 model 需成对填写
      </p>
    </div>
    <Button
      variant="outline"
      size="sm"
      class="min-h-11"
      :disabled="props.disabled"
      @click="emit('change', [...props.entries, { provider: '', model: '' }])"
    >
      <Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
      添加 (provider, model)
    </Button>
  </div>
</template>
