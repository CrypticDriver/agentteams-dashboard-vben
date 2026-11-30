<script setup lang="ts">
import type { LlmTuningKey, LlmTuningRecord } from '@/lib/llm-tuning';

import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { Button } from '@/components/ui/button';
import { agentteamsApi } from '@/lib/agentteams-api';
import {
  diffLlmTuning,
  findLlmTuningError,
  pickLlmTuning,
} from '@/lib/llm-tuning';
import { AlertCircle, Check, Loader2, RotateCcw } from '@lucide/vue';

import LlmTuningFields from './llm-tuning-fields.vue';

type LoadState = 'error' | 'loading' | 'ready';

const props = defineProps<{
  workerName: string;
}>();

const state = ref<LoadState>('loading');
const loadError = ref('');
const current = ref<LlmTuningRecord | null>(null);
const draft = ref<LlmTuningRecord | null>(null);
const saving = ref(false);
const saveMsg = ref<null | { kind: 'err' | 'ok'; text: string }>(null);

async function load() {
  try {
    const worker = await agentteamsApi.getWorker(props.workerName);
    const picked = pickLlmTuning(worker);
    current.value = picked;
    draft.value = picked;
    state.value = 'ready';
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载失败';
    state.value = 'error';
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
onMounted(() => {
  timer = setTimeout(() => void load(), 0);
});
onBeforeUnmount(() => clearTimeout(timer));

function onField(key: LlmTuningKey, value: string) {
  if (draft.value) draft.value = { ...draft.value, [key]: value };
  saveMsg.value = null;
}

async function handleSave() {
  if (!current.value || !draft.value || saving.value) return;
  if (findLlmTuningError(draft.value)) return;
  const diff = diffLlmTuning(current.value, draft.value);
  if (Object.keys(diff).length === 0) return;
  saving.value = true;
  saveMsg.value = null;
  try {
    await agentteamsApi.updateWorker(props.workerName, diff);
    if (current.value) current.value = { ...current.value, ...diff };
    if (draft.value) draft.value = { ...draft.value, ...diff };
    saveMsg.value = { kind: 'ok', text: '已保存（启动期参数需重建容器生效）' };
  } catch (error) {
    saveMsg.value = {
      kind: 'err',
      text: error instanceof Error ? error.message : '保存失败',
    };
  } finally {
    saving.value = false;
  }
}

function revert() {
  draft.value = current.value;
  saveMsg.value = null;
}

const fieldError = computed(() =>
  draft.value ? findLlmTuningError(draft.value) : null,
);
const hasChanges = computed(
  () =>
    !!current.value &&
    !!draft.value &&
    Object.keys(diffLlmTuning(current.value, draft.value)).length > 0,
);
</script>

<template>
  <div
    v-if="state === 'loading'"
    class="flex items-center gap-2 pt-2 text-xs text-muted-foreground"
  >
    <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
    LLM 调优参数加载中…
  </div>
  <div
    v-else-if="state === 'error' || !current || !draft"
    class="space-y-1 pt-2"
  >
    <p class="text-muted-foreground">LLM 调优参数</p>
    <p
      class="flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400"
    >
      <AlertCircle class="h-3 w-3 shrink-0" aria-hidden="true" />
      {{
        loadError ||
        '该 Worker 未读到 LLM 调优参数（Controller 升级后自动开放）'
      }}
    </p>
    <Button size="sm" variant="ghost" class="h-7 text-xs" @click="load()">
      <RotateCcw class="mr-1 h-3 w-3" aria-hidden="true" />
      重试
    </Button>
  </div>
  <div v-else class="space-y-2 pt-2">
    <p
      class="text-muted-foreground"
      title="归属层级：Worker 覆盖 → 团队默认 → QwenPaw registry 默认。留空 = 不设置（逐级继承）。"
    >
      LLM 调优参数（Worker 覆盖团队默认）
    </p>

    <LlmTuningFields
      :values="draft"
      :disabled="saving"
      :id-prefix="`llm-${props.workerName}`"
      @change="onField"
    />

    <p class="text-xs text-muted-foreground">
      留空表示不设置：先继承团队默认，再回退 QwenPaw
      默认。「重试与限流」改动需重建容器生效；「流式超时」即时生效。
    </p>

    <p
      v-if="fieldError"
      class="flex items-center gap-1 text-xs text-red-600 dark:text-red-400"
    >
      <AlertCircle class="h-3 w-3 shrink-0" aria-hidden="true" />
      {{ fieldError.label }}：{{ fieldError.message }}
    </p>

    <div class="flex items-center gap-2">
      <Button
        size="sm"
        class="h-7 text-xs"
        :disabled="!hasChanges || !!fieldError || saving"
        @click="handleSave()"
      >
        <Loader2
          v-if="saving"
          class="mr-1 h-3 w-3 animate-spin"
          aria-hidden="true"
        />
        <Check v-else class="mr-1 h-3 w-3" aria-hidden="true" />
        保存改动
      </Button>
      <Button size="sm" variant="ghost" class="h-7 text-xs" @click="revert">
        撤销
      </Button>
      <span
        v-if="saveMsg"
        :class="`flex items-center gap-1 text-xs ${
          saveMsg.kind === 'ok'
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-red-600 dark:text-red-400'
        }`"
      >
        <Check
          v-if="saveMsg.kind === 'ok'"
          class="h-3 w-3"
          aria-hidden="true"
        />
        <AlertCircle v-else class="h-3 w-3 shrink-0" aria-hidden="true" />
        {{ saveMsg.text }}
      </span>
    </div>
  </div>
</template>
