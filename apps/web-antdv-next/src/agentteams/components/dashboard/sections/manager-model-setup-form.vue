<script setup lang="ts">
import { computed, ref } from 'vue';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { setHash } from '@/core/router-bridge';
import { useModelSelection } from '@/hooks/use-model-selection';
import { configureManagerModel } from '@/lib/configure-manager-model';
import { useQueryClient } from '@tanstack/vue-query';

const props = defineProps<{
  manager: string;
  returnTo: string;
}>();

const PRESETS = {
  tokenplan: {
    label: '通义 Token 套餐',
    url: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
    model: 'qwen3.6-plus',
  },
  bailian: {
    label: '阿里云百炼',
    url: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen3.6-plus',
  },
  custom: { label: '其他 OpenAI 兼容服务', url: '', model: '' },
};

const queryClient = useQueryClient();
const selection = useModelSelection();
const preset = ref('tokenplan');
const baseUrl = ref(PRESETS.tokenplan.url);
const model = ref(PRESETS.tokenplan.model);
const apiKey = ref('');
const pending = ref(false);
const progress = ref('');
const error = ref('');
const existing = computed(() => preset.value === 'existing');
const availableOptions = computed(() =>
  selection.options.value.filter((option) => option.binding?.available),
);

// 原版是 `window.location.hash = returnTo`；这里的 hash 是 router-bridge 的虚拟 hash。
function finish() {
  setHash(props.returnTo);
}

function onPresetChange(event: Event) {
  const next = (event.target as HTMLSelectElement).value;
  preset.value = next;
  if (next === 'existing') {
    model.value =
      selection.options.value.find((option) => option.binding?.available)
        ?.alias ?? '';
  } else {
    const selected = PRESETS[next as keyof typeof PRESETS];
    baseUrl.value = selected.url;
    model.value = selected.model;
  }
}

async function submit() {
  pending.value = true;
  error.value = '';
  try {
    await configureManagerModel(
      props.manager,
      {
        model: model.value,
        ...(existing.value
          ? {}
          : { baseUrl: baseUrl.value, apiKey: apiKey.value }),
      },
      (message) => {
        progress.value = message;
      },
    );
    apiKey.value = '';
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ['manager-model-status', props.manager],
      }),
      queryClient.invalidateQueries({ queryKey: ['agentteams-managers'] }),
      queryClient.invalidateQueries({ queryKey: ['agentteams-models'] }),
      queryClient.invalidateQueries({ queryKey: ['agentteams-ai-routes'] }),
    ]);
    finish();
  } catch (error_) {
    error.value =
      error_ instanceof Error ? error_.message : '配置失败，请重试。';
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <Card>
    <CardHeader>
      <CardTitle class="text-base">为 Manager 配置模型</CardTitle>
    </CardHeader>
    <CardContent class="space-y-4">
      <p class="text-sm text-muted-foreground">
        保存并验证后返回对话，已输入的草稿会保留。
      </p>
      <div class="grid gap-4 sm:grid-cols-2">
        <div class="space-y-2">
          <Label for="setup-provider">模型服务</Label>
          <select
            id="setup-provider"
            class="h-10 w-full rounded-md border bg-background px-3 text-sm"
            :disabled="pending"
            :value="preset"
            @change="onPresetChange"
          >
            <option
              v-for="(item, value) in PRESETS"
              :key="value"
              :value="value"
            >
              {{ item.label }}
            </option>
            <option v-if="availableOptions.length > 0" value="existing">
              使用已配置的模型
            </option>
          </select>
        </div>
        <div class="space-y-2">
          <Label for="setup-model">模型名称</Label>
          <select
            v-if="existing"
            id="setup-model"
            class="h-10 w-full rounded-md border bg-background px-3 text-sm"
            :disabled="pending"
            :value="model"
            @change="
              (event: Event) =>
                (model = (event.target as HTMLSelectElement).value)
            "
          >
            <option
              v-for="option in availableOptions"
              :key="option.alias"
              :value="option.alias"
            >
              {{ option.alias }}
            </option>
          </select>
          <Input
            v-else
            id="setup-model"
            v-model:value="model"
            :disabled="pending"
          />
        </div>
        <template v-if="!existing">
          <div class="space-y-2">
            <Label for="setup-api-key">API Key</Label>
            <Input
              id="setup-api-key"
              v-model:value="apiKey"
              type="password"
              autocomplete="off"
              :disabled="pending"
            />
          </div>
          <div v-if="preset === 'custom'" class="space-y-2">
            <Label for="setup-base-url">服务地址（Base URL）</Label>
            <Input
              id="setup-base-url"
              v-model:value="baseUrl"
              placeholder="https://example.com/v1"
              :disabled="pending"
            />
          </div>
        </template>
      </div>
      <p v-if="pending" role="status" class="text-sm text-muted-foreground">
        {{ progress }}
      </p>
      <p v-if="error" role="alert" class="text-sm text-destructive">
        {{ error }}
      </p>
      <div class="flex gap-2">
        <Button
          :disabled="
            pending ||
            !model.trim() ||
            (!existing && (!baseUrl.trim() || !apiKey.trim()))
          "
          @click="submit"
        >
          {{ pending ? '配置中…' : '保存并开始对话' }}
        </Button>
        <Button variant="outline" :disabled="pending" @click="finish">
          返回对话
        </Button>
      </div>
    </CardContent>
  </Card>
</template>
