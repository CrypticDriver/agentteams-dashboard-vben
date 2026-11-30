<script setup lang="ts">
// Worker runtime-config apply state + explicit restart action.
//
// Non-QwenPaw runtimes persist their native config through the controller's
// member-config surface. A write can land on disk while the running process
// still uses the old values: the controller reports that as `applied=pending`
// and/or a `pendingRestart` key list (it never restarts the worker itself).
//
// This panel surfaces that state and offers the one explicit user action that
// makes the saved values take effect — POST /workers/{name}/restart
// (upstream #1473). There is deliberately no auto-restart and no polling that
// restarts: the click is the consent.

import type { MemberConfigState } from '@/lib/worker-config-apply';

import { computed, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { toast } from '@/core/toast';
import { ApiError, shortErrorMessage } from '@/lib/api-error';
import {
  describeRestartError,
  fetchMemberConfig,
  pendingRestartKeys,
  restartRequired,
  restartWorkerForConfig,
} from '@/lib/worker-config-apply';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCw,
} from '@lucide/vue';

type LoadState =
  | { config: MemberConfigState; kind: 'ready' }
  | { kind: 'error'; message: string }
  | { kind: 'loading' }
  | { kind: 'unavailable'; reason: 'missing' | 'mode' | 'runtime' };

interface ActionMessage {
  kind: 'err' | 'ok' | 'warn';
  text: string;
}

const props = defineProps<{
  workerName: string;
}>();

const APPLIED_LABEL: Record<string, string> = {
  applied: '已生效',
  pending: '待重启生效',
  unapplied: '未生效',
  'applied-but-inactive': '已写入但未激活',
};

const UNAVAILABLE_COPY: Record<'missing' | 'mode' | 'runtime', string> = {
  missing: '该运行时未提供配置生效状态——Controller 升级后自动生效',
  runtime: '该运行时暂不支持配置生效检测（支持 openclaw / hermes）',
  mode: '当前部署模式不支持运行时配置管理（需嵌入式模式）',
};

async function readConfig(workerName: string): Promise<LoadState> {
  try {
    return { kind: 'ready', config: await fetchMemberConfig(workerName) };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 404)
        return { kind: 'unavailable', reason: 'missing' };
      if (error.status === 409)
        return { kind: 'unavailable', reason: 'runtime' };
      if (error.status === 503) return { kind: 'unavailable', reason: 'mode' };
    }
    return { kind: 'error', message: shortErrorMessage(error) };
  }
}

const state = ref<LoadState>({ kind: 'loading' });
const refreshing = ref(false);
const restarting = ref(false);
const message = ref<ActionMessage | null>(null);

watch(
  () => props.workerName,
  (workerName, _prev, onCleanup) => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void readConfig(workerName).then((next) => {
        if (!cancelled) state.value = next;
      });
    }, 0);
    onCleanup(() => {
      cancelled = true;
      clearTimeout(timer);
    });
  },
  { immediate: true },
);

async function refresh() {
  refreshing.value = true;
  message.value = null;
  state.value = await readConfig(props.workerName);
  refreshing.value = false;
}

async function handleRestart() {
  if (restarting.value) return;
  restarting.value = true;
  message.value = null;
  try {
    const result = await restartWorkerForConfig(props.workerName);
    toast.success('已触发重启，运行时配置将重新加载');
    const next = await readConfig(props.workerName);
    state.value = next;
    if (next.kind === 'ready' && restartRequired(next.config)) {
      message.value = {
        kind: 'warn',
        text: '重启已触发，但仍有未生效配置——请检查 Worker 日志或稍后刷新',
      };
    } else if (next.kind === 'error' || next.kind === 'unavailable') {
      message.value = {
        kind: 'warn',
        text: '重启已触发，但状态刷新失败，请稍后手动刷新',
      };
    } else {
      message.value = {
        kind: 'ok',
        text: `重启完成（phase=${result.phase || 'unknown'}），运行时配置已生效`,
      };
    }
  } catch (error) {
    const text = describeRestartError(error);
    toast.error(text);
    message.value = { kind: 'err', text };
  } finally {
    restarting.value = false;
  }
}

const config = computed(() =>
  state.value.kind === 'ready' ? state.value.config : null,
);
const needsRestart = computed(() =>
  config.value ? restartRequired(config.value) : false,
);
const keys = computed(() =>
  config.value ? pendingRestartKeys(config.value) : [],
);
const inactive = computed(() => config.value?.inactive ?? []);

function messageClass(kind: ActionMessage['kind']): string {
  if (kind === 'ok') return 'text-emerald-600 dark:text-emerald-400';
  return kind === 'warn'
    ? 'text-amber-600 dark:text-amber-400'
    : 'text-red-600 dark:text-red-400';
}
</script>

<template>
  <div
    v-if="state.kind === 'loading'"
    class="flex items-center gap-2 rounded-lg border p-2.5 text-xs text-muted-foreground"
  >
    <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
    运行时配置生效状态加载中…
  </div>
  <p
    v-else-if="state.kind === 'unavailable'"
    class="rounded-lg border border-dashed p-2.5 text-xs text-muted-foreground"
  >
    {{ UNAVAILABLE_COPY[state.reason] }}
  </p>
  <div
    v-else-if="state.kind === 'error'"
    class="flex items-center gap-2 rounded-lg border border-red-300 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
  >
    <AlertTriangle class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span class="flex-1">配置生效状态加载失败：{{ state.message }}</span>
    <Button
      variant="ghost"
      size="sm"
      class="h-6 px-2 text-xs"
      :disabled="refreshing"
      @click="refresh()"
    >
      <RefreshCw
        :class="`mr-1 h-3 w-3 ${refreshing ? 'animate-spin' : ''}`"
        aria-hidden="true"
      />
      重试
    </Button>
  </div>
  <div v-else-if="config" class="space-y-2 rounded-lg border p-2.5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span class="flex items-center gap-1.5 text-xs font-semibold">
        <AlertTriangle
          v-if="needsRestart"
          class="h-3.5 w-3.5 text-amber-500"
          aria-hidden="true"
        />
        <CheckCircle2
          v-else
          class="h-3.5 w-3.5 text-emerald-500"
          aria-hidden="true"
        />
        运行时配置生效状态
      </span>
      <span class="flex items-center gap-2 text-xs text-muted-foreground">
        <span class="font-mono">{{ config.runtime }}</span>
        <span>·</span>
        <span
          :class="
            needsRestart
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-emerald-600 dark:text-emerald-400'
          "
        >
          {{ APPLIED_LABEL[config.applied] ?? config.applied }}
        </span>
        <Button
          variant="ghost"
          size="sm"
          class="h-6 px-1.5"
          :disabled="refreshing || restarting"
          aria-label="刷新配置生效状态"
          @click="refresh()"
        >
          <RefreshCw
            :class="`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`"
            aria-hidden="true"
          />
        </Button>
      </span>
    </div>

    <div
      v-if="needsRestart"
      class="rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <p class="font-medium">已保存，待重启生效</p>
      <p v-if="keys.length > 0" class="mt-1 flex flex-wrap gap-1">
        <span
          v-for="key in keys"
          :key="key"
          class="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono"
        >
          {{ key }}
        </span>
      </p>
      <p class="mt-1 opacity-80">重启是显式操作，不会自动执行。</p>
    </div>
    <p
      v-else-if="inactive.length > 0"
      class="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
    >
      配置已写入，但以下通道未激活：<span class="font-mono">{{
        inactive.join(', ')
      }}</span>
    </p>
    <p v-else class="text-xs text-muted-foreground">
      运行时配置已生效，无需重启。
    </p>

    <div v-if="needsRestart" class="flex flex-wrap items-center gap-2">
      <!-- 44px target: this restart is the panel's primary action. -->
      <Button class="h-11 px-4" :disabled="restarting" @click="handleRestart()">
        <Loader2
          v-if="restarting"
          class="mr-1 h-4 w-4 animate-spin"
          aria-hidden="true"
        />
        <RotateCw v-else class="mr-1 h-4 w-4" aria-hidden="true" />
        {{ restarting ? '重启中…' : '重启生效' }}
      </Button>
      <span class="text-xs text-muted-foreground">
        重启后 Worker 会重新读取已保存的配置
      </span>
    </div>

    <p v-if="message" :class="`text-xs ${messageClass(message.kind)}`">
      {{ message.text }}
    </p>
  </div>
</template>
