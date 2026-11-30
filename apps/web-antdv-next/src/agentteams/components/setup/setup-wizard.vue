<script setup lang="ts">
import { computed, ref } from 'vue';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { atFetch } from '@/core/request';
import { apiUrl } from '@/lib/api-base';
import { Check, ChevronRight, KeyRound, Loader2, Sparkles } from '@lucide/vue';

const emit = defineEmits<{ complete: [] }>();

interface ProviderOption {
  label: string;
  showBaseUrl: boolean;
  value: string;
}

const QWEN: ProviderOption = {
  label: '通义千问 (Qwen)',
  showBaseUrl: false,
  value: 'qwen',
};

const providers: ProviderOption[] = [
  QWEN,
  { label: 'OpenAI / 兼容接口', showBaseUrl: true, value: 'openai' },
];

const step = ref(1);
const provider = ref('qwen');
const apiKey = ref('');
const baseUrl = ref('');
const isSaving = ref(false);
const error = ref<null | string>(null);

const selectedProvider = computed(
  () => providers.find((p) => p.value === provider.value) || QWEN,
);

async function handleSave() {
  if (!apiKey.value.trim()) return;
  isSaving.value = true;
  error.value = null;

  try {
    const payload: Record<string, string> = {
      llmProvider: provider.value,
      llmApiKey: apiKey.value.trim(),
    };
    if (selectedProvider.value.showBaseUrl && baseUrl.value.trim()) {
      payload.openaiBaseUrl = baseUrl.value.trim();
    }

    const res = await atFetch(apiUrl('/api/agentteams/setup/'), {
      body: JSON.stringify(payload),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    });

    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      success?: boolean;
    };
    if (!res.ok || !data.success) {
      throw new Error(data.error || `保存失败 (HTTP ${res.status})`);
    }

    step.value = 3;
    emit('complete');
  } catch (error_: unknown) {
    error.value = error_ instanceof Error ? error_.message : '保存失败';
  } finally {
    isSaving.value = false;
  }
}

function reload() {
  window.location.reload();
}
</script>

<template>
  <div class="min-h-screen flex items-center justify-center bg-background p-4">
    <Card class="w-full max-w-md">
      <CardHeader class="space-y-1">
        <div class="flex items-center gap-3">
          <div
            class="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center"
          >
            <Sparkles class="w-5 h-5 text-primary" />
          </div>
          <div>
            <CardTitle class="text-lg">首次启动配置</CardTitle>
            <CardDescription>配置大模型 API 以启用 AI 能力</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent class="space-y-4">
        <template v-if="step === 1">
          <div class="space-y-2">
            <Label>模型提供商</Label>
            <Select v-model:value="provider">
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem
                  v-for="p in providers"
                  :key="p.value"
                  :value="p.value"
                >
                  {{ p.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="space-y-2">
            <Label html-for="setup-api-key">
              <KeyRound class="w-3.5 h-3.5 inline mr-1" />
              API Key
            </Label>
            <Input
              id="setup-api-key"
              v-model:value="apiKey"
              type="password"
              placeholder="sk-..."
            />
          </div>
          <div v-if="selectedProvider.showBaseUrl" class="space-y-2">
            <Label html-for="setup-base-url">Base URL（可选）</Label>
            <Input
              id="setup-base-url"
              v-model:value="baseUrl"
              placeholder="https://api.openai.com/v1"
            />
          </div>
          <Alert v-if="error" variant="destructive">
            <AlertDescription>{{ error }}</AlertDescription>
          </Alert>
          <Button
            class="w-full"
            :disabled="isSaving || !apiKey.trim()"
            @click="handleSave"
          >
            <template v-if="isSaving">
              <Loader2 class="w-4 h-4 mr-2 animate-spin" />
              保存中...
            </template>
            <template v-else>
              下一步
              <ChevronRight class="w-4 h-4 ml-2" />
            </template>
          </Button>
        </template>

        <div v-if="step === 3" class="text-center space-y-4 py-4">
          <div
            class="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center mx-auto"
          >
            <Check class="w-6 h-6 text-green-500" />
          </div>
          <div>
            <p class="font-medium">配置完成</p>
            <p class="text-sm text-muted-foreground">
              刷新页面后进入 Dashboard
            </p>
          </div>
          <Button class="w-full" @click="reload">进入 Dashboard</Button>
        </div>
      </CardContent>
    </Card>
  </div>
</template>
