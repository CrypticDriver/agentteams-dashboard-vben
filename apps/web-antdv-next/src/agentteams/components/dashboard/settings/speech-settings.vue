<script setup lang="ts">
import { ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { atFetch } from '@/core/request';
import { apiUrl, extractErrorDetail } from '@/lib/api-base';

interface PublicSpeechConfig {
  apiKeyConfigured: boolean;
  baseUrl: string;
  model: string;
}

const props = defineProps<{ canManage: boolean }>();

const config = ref<null | PublicSpeechConfig>(null);
const baseUrl = ref('');
const model = ref('');
const apiKey = ref('');
const loading = ref(true);
const saving = ref(false);
const saved = ref(false);
const error = ref<null | string>(null);

function applyConfig(value: PublicSpeechConfig) {
  config.value = value;
  baseUrl.value = value.baseUrl;
  model.value = value.model;
  apiKey.value = '';
}

async function load(signal?: AbortSignal) {
  loading.value = true;
  error.value = null;
  try {
    const response = await atFetch(apiUrl('/api/agentteams/speech/config'), {
      cache: 'no-store',
      signal,
    });
    if (!response.ok) {
      throw new Error(await extractErrorDetail(response, '无法读取语音配置'));
    }
    const value = (await response.json()) as PublicSpeechConfig;
    if (!signal?.aborted) applyConfig(value);
  } catch (error_) {
    if (!signal?.aborted) {
      error.value =
        error_ instanceof Error ? error_.message : '无法读取语音配置';
    }
  } finally {
    if (!signal?.aborted) loading.value = false;
  }
}

watch(
  () => props.canManage,
  (canManage, _previous, onCleanup) => {
    if (!canManage) return;
    const controller = new AbortController();
    void load(controller.signal);
    onCleanup(() => controller.abort());
  },
  { immediate: true },
);

async function save(clearApiKey = false) {
  const current = config.value;
  if (!current) return;
  saving.value = true;
  saved.value = false;
  error.value = null;
  try {
    const body = clearApiKey
      ? { baseUrl: current.baseUrl, model: current.model, clearApiKey: true }
      : {
          baseUrl: baseUrl.value,
          model: model.value,
          ...(apiKey.value.trim() ? { apiKey: apiKey.value.trim() } : {}),
        };
    const response = await atFetch(apiUrl('/api/agentteams/speech/config'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(await extractErrorDetail(response, '语音配置保存失败'));
    }
    applyConfig((await response.json()) as PublicSpeechConfig);
    saved.value = true;
  } catch (error_) {
    error.value = error_ instanceof Error ? error_.message : '语音配置保存失败';
  } finally {
    saving.value = false;
  }
}

function onApiKeyInput(value: string) {
  apiKey.value = value;
  saved.value = false;
}

function onBaseUrlInput(value: string) {
  baseUrl.value = value;
  saved.value = false;
}

function onModelInput(value: string) {
  model.value = value;
  saved.value = false;
}
</script>

<template>
  <section class="space-y-3 rounded-lg border p-4" aria-label="语音识别配置">
    <h3 class="text-sm font-medium">语音识别</h3>
    <p class="text-xs text-muted-foreground">
      默认使用本地免费识别。配置百炼后，可在对话框的麦克风菜单中选择付费识别。
    </p>
    <p v-if="!props.canManage" class="text-xs text-muted-foreground">
      请联系管理员配置百炼语音服务。
    </p>
    <p v-else-if="loading" class="text-xs text-muted-foreground">
      加载语音配置…
    </p>
    <form v-else-if="config" class="space-y-3" @submit.prevent="save()">
      <p class="text-xs text-muted-foreground">
        {{ config.apiKeyConfigured ? 'API Key 已配置' : 'API Key 尚未配置' }}
      </p>
      <div class="space-y-1">
        <Label for="speech-api-key">百炼 API Key</Label>
        <Input
          id="speech-api-key"
          type="password"
          autocomplete="off"
          :value="apiKey"
          :disabled="saving"
          :placeholder="
            config.apiKeyConfigured
              ? '留空保留已配置的 Key'
              : '填写百炼 API Key'
          "
          @update:value="onApiKeyInput"
        />
      </div>
      <div class="space-y-1">
        <Label for="speech-base-url">语音服务地址</Label>
        <Input
          id="speech-base-url"
          :value="baseUrl"
          :disabled="saving"
          @update:value="onBaseUrlInput"
        />
        <p class="text-xs text-muted-foreground">
          使用百炼 OpenAI 兼容地址，API Key
          需与地域匹配；更换服务主机时需重新填写 Key。
        </p>
      </div>
      <div class="space-y-1">
        <Label for="speech-model">语音识别模型</Label>
        <Input
          id="speech-model"
          :value="model"
          :disabled="saving"
          @update:value="onModelInput"
        />
      </div>
      <p class="text-xs text-muted-foreground">
        Key
        保存在服务端，页面不会回显。保存后立即生效；仅在选择百炼并提交录音时调用付费接口。
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          size="sm"
          :disabled="saving || !baseUrl.trim() || !model.trim()"
        >
          {{ saving ? '保存中…' : '保存语音配置' }}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          :disabled="saving || !config.apiKeyConfigured"
          @click="save(true)"
        >
          移除 API Key
        </Button>
        <span v-if="saved" role="status" class="text-xs text-emerald-600">
          已保存，立即生效
        </span>
      </div>
    </form>
    <Button v-else type="button" variant="outline" size="sm" @click="load()">
      重新加载语音配置
    </Button>
    <p v-if="error" role="alert" class="text-xs text-destructive">
      {{ error }}
    </p>
  </section>
</template>
