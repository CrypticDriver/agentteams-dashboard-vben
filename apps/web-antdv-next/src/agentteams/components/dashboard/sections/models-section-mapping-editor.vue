<script setup lang="ts">
import type { ModelMappingRule } from '@/lib/higress-api';

import InfoTip from '@/components/dashboard/info-tip.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowRight, Plus, Trash2 } from '@lucide/vue';

const props = defineProps<{
  label?: string;
  value: ModelMappingRule[];
}>();

const emit = defineEmits<{ 'update:value': [value: ModelMappingRule[]] }>();

function patch(index: number, change: Partial<ModelMappingRule>) {
  emit(
    'update:value',
    props.value.map((item, itemIndex) =>
      itemIndex === index ? { ...item, ...change } : item,
    ),
  );
}
</script>

<template>
  <div class="space-y-2">
    <div class="flex items-center justify-between">
      <div>
        <div class="flex items-center gap-1">
          <Label>{{ props.label ?? '模型映射' }}</Label>
          <InfoTip label="模型映射填写说明">
            左边填请求模型别名（Worker 中选择的名称），右边填供应商实际模型名。
          </InfoTip>
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        @click="
          emit('update:value', [
            ...props.value,
            { pattern: '', targetModel: '' },
          ])
        "
      >
        <Plus class="mr-1 size-3" aria-hidden="true" />添加映射
      </Button>
    </div>
    <div
      v-if="props.value.length > 0"
      class="hidden grid-cols-[1fr_auto_1fr] gap-2 text-xs text-muted-foreground px-1 md:grid"
    >
      <span>请求模型别名</span>
      <span class="w-6"></span>
      <span>供应商实际模型</span>
    </div>
    <div
      v-for="(mapping, index) in props.value"
      :key="index"
      class="flex items-center gap-2"
    >
      <Input
        aria-label="请求模型别名"
        :value="mapping.pattern"
        placeholder="例: deepseek-chat"
        class="flex-1"
        @update:value="(pattern: string) => patch(index, { pattern })"
      />
      <ArrowRight
        class="size-4 text-muted-foreground shrink-0"
        aria-hidden="true"
      />
      <Input
        aria-label="供应商实际模型"
        :value="mapping.targetModel"
        placeholder="例: deepseek-chat"
        class="flex-1"
        @update:value="(targetModel: string) => patch(index, { targetModel })"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="删除模型映射"
        @click="
          emit(
            'update:value',
            props.value.filter((_, itemIndex) => itemIndex !== index),
          )
        "
      >
        <Trash2 class="size-4 text-destructive" aria-hidden="true" />
      </Button>
    </div>
  </div>
</template>
