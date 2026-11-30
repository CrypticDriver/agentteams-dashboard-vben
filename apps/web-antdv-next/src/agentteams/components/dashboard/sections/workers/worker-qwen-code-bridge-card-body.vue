<script setup lang="ts">
import type {
  BridgeChannel,
  BridgeModule,
  BridgeState,
} from '@/lib/qwen-code-bridge';

import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/core/toast';
import { agentteamsApi } from '@/lib/agentteams-api';
import { ApiError, formatErrorMessage } from '@/lib/api-error';
import {
  BRIDGE_CHANNELS,
  BRIDGE_DEFAULT_CHANNEL,
  BRIDGE_MODULE_KEY,
  BRIDGE_REF,
  BRIDGE_REPO,
  BRIDGE_SOURCE,
  bridgeDirection,
  bridgeHasAction,
  bridgeInstallBody,
  bridgeInstalledVersion,
  bridgeInstallErrorText,
  bridgeModuleFromIndex,
  bridgeOptions,
  bridgeState,
  bridgeVersions,
} from '@/lib/qwen-code-bridge';
import { AlertCircle, Check, Loader2, RefreshCw } from '@lucide/vue';

const props = defineProps<{ workerName: string }>();

const emit = defineEmits<{ changed: [] }>();

const STATUS_LABEL: Record<BridgeState, string> = {
  'not-installed': '未装',
  'update-available': '可更新',
  'up-to-date': '已是最新',
  ahead: '该频道无更新',
  'no-versions': '该频道暂无版本',
};

const STATUS_CLASS: Record<BridgeState, string> = {
  'not-installed': 'border-transparent bg-muted text-muted-foreground',
  'update-available':
    'border-transparent bg-status-waiting/15 text-status-waiting',
  'up-to-date': 'border-transparent bg-status-done/15 text-status-done',
  ahead: 'border-transparent bg-status-info/15 text-status-info',
  'no-versions': 'border-transparent bg-muted text-muted-foreground',
};

const channel = ref<BridgeChannel>(BRIDGE_DEFAULT_CHANNEL);
const module = shallowRef<BridgeModule | null>(null);
const indexLoading = ref(true);
const indexError = ref('');
const installed = ref<null | string>(null);
const pluginsNote = ref('');
const selectedVersion = ref('');
const busy = ref(false);
const installError = ref('');
let alive = true;
let indexReq = 0;

onBeforeUnmount(() => {
  alive = false;
});

async function loadPlugins() {
  try {
    const plugins = await agentteamsApi.getWorkerPlugins(props.workerName);
    if (!alive) return;
    pluginsNote.value = '';
    installed.value = bridgeInstalledVersion(plugins);
  } catch (error) {
    if (!alive) return;
    installed.value = null;
    pluginsNote.value =
      error instanceof ApiError &&
      (error.status === 404 || error.status === 403)
        ? '该 Worker 未提供插件列表（无法检测已装版本）'
        : `已装版本读取失败：${formatErrorMessage(error)}`;
  }
}

async function loadIndex(target: BridgeChannel) {
  const reqId = indexReq + 1;
  indexReq = reqId;
  indexLoading.value = true;
  indexError.value = '';
  try {
    const index = await agentteamsApi.getMillforgeIndex({
      source: BRIDGE_SOURCE,
      repo: BRIDGE_REPO,
      ref: BRIDGE_REF,
      channel: target,
    });
    if (!alive || reqId !== indexReq) return;
    module.value = bridgeModuleFromIndex(index);
  } catch (error) {
    if (!alive || reqId !== indexReq) return;
    module.value = null;
    indexError.value = formatErrorMessage(error, '索引获取失败');
  } finally {
    if (alive && reqId === indexReq) indexLoading.value = false;
  }
}

watch(
  () => props.workerName,
  () => {
    void loadPlugins();
  },
  { immediate: true },
);

watch(
  channel,
  (next) => {
    selectedVersion.value = '';
    installError.value = '';
    void loadIndex(next);
  },
  { immediate: true },
);

const versions = computed(() => bridgeVersions(module.value));
const state = computed(() =>
  bridgeState({
    installedVersion: installed.value,
    versions: versions.value,
    latest: module.value?.latest,
  }),
);
const options = computed(() => bridgeOptions(versions.value, installed.value));
const defaultVersion = computed(
  () => options.value.find((option) => option.defaultSelected)?.version ?? '',
);
const activeVersion = computed(
  () =>
    options.value.find(
      (option) => option.version === selectedVersion.value && !option.disabled,
    )?.version ?? defaultVersion.value,
);
const target = computed(
  () =>
    versions.value.find((version) => version.version === activeVersion.value) ??
    null,
);
const actionLabel = computed(() => {
  const direction = bridgeDirection(activeVersion.value, installed.value);
  return direction === 'update'
    ? '更新'
    : direction === 'downgrade'
      ? '降级'
      : '安装';
});
const selectable = computed(() =>
  options.value.some((option) => !option.disabled),
);

async function doInstall() {
  const current = target.value;
  if (!current || busy.value) return;
  busy.value = true;
  installError.value = '';
  const currentDirection = bridgeDirection(current.version, installed.value);
  try {
    await agentteamsApi.installWorkerPlugin(
      props.workerName,
      bridgeInstallBody(current, channel.value),
    );
    if (!alive) return;
    installed.value = current.version;
    toast.success(
      currentDirection === 'update'
        ? `QwenPaw × QwenCode 桥已更新到 ${current.version}`
        : currentDirection === 'downgrade'
          ? `QwenPaw × QwenCode 桥已降级到 ${current.version}`
          : `QwenPaw × QwenCode 桥已安装 ${current.version}`,
    );
    emit('changed');
    try {
      const plugins = await agentteamsApi.getWorkerPlugins(props.workerName);
      if (alive) {
        installed.value = bridgeInstalledVersion(plugins) ?? current.version;
      }
    } catch {
      /* 刷新失败保留本次安装版本 */
    }
  } catch (error) {
    if (!alive) return;
    const status = error instanceof ApiError ? error.status : 0;
    const text = bridgeInstallErrorText(
      status,
      error instanceof Error ? error.message : '',
    );
    installError.value = text;
    toast.error(text);
  } finally {
    if (alive) busy.value = false;
  }
}
</script>

<template>
  <Card class="gap-0 py-0" aria-label="QwenPaw × QwenCode 桥">
    <CardContent class="space-y-2 p-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-xs font-semibold">QwenPaw × QwenCode 桥</span>
        <span class="truncate font-mono text-xs text-muted-foreground">
          {{ BRIDGE_MODULE_KEY }}
        </span>
        <span class="ml-auto flex items-center gap-1">
          <span
            v-if="indexLoading"
            class="flex items-center gap-1 text-xs text-muted-foreground"
          >
            <Loader2 class="h-3 w-3 animate-spin" aria-hidden="true" />
            索引加载中
          </span>
          <Badge
            v-else
            :class="`text-xs ${STATUS_CLASS[state]}`"
            aria-label="桥安装状态"
          >
            {{
              state === 'ahead' && installed
                ? `已装 ${installed}`
                : STATUS_LABEL[state]
            }}
          </Badge>
        </span>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span class="text-xs text-muted-foreground">频道</span>
        <Select
          :value="channel"
          :disabled="busy"
          @update:value="channel = $event as BridgeChannel"
        >
          <SelectTrigger
            size="sm"
            class="min-w-28 text-xs"
            aria-label="发布频道"
          >
            <SelectValue>{{ channel }}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="item in BRIDGE_CHANNELS"
              :key="item"
              :value="item"
              class="text-xs"
            >
              {{ item }}
            </SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant="ghost"
          size="sm"
          class="px-3 text-xs"
          :disabled="busy || indexLoading"
          @click="loadIndex(channel)"
        >
          <RefreshCw class="mr-1 h-3 w-3" aria-hidden="true" />
          刷新
        </Button>
      </div>

      <p
        v-if="!indexLoading && state === 'ahead'"
        class="text-xs text-muted-foreground"
      >
        该频道无更新（已装 {{ installed }} 高于索引最新
        {{ module?.latest ?? '—' }}）。
      </p>

      <p
        v-if="!indexLoading && state === 'no-versions'"
        class="text-xs text-muted-foreground"
      >
        {{
          installed
            ? `该频道暂无可用版本（已装 ${installed}）。`
            : '该频道暂无可用版本。'
        }}
      </p>

      <Alert v-if="indexError" variant="destructive" class="p-2">
        <AlertCircle class="h-3.5 w-3.5" aria-hidden="true" />
        <AlertTitle class="flex flex-wrap items-center gap-2 text-xs">
          索引获取失败 · 重试
          <Button
            variant="outline"
            size="sm"
            class="px-3 text-xs"
            :disabled="busy || indexLoading"
            @click="loadIndex(channel)"
          >
            重试
          </Button>
        </AlertTitle>
        <AlertDescription class="text-xs">{{ indexError }}</AlertDescription>
      </Alert>

      <p v-if="pluginsNote" class="text-xs text-muted-foreground">
        {{ pluginsNote }}
      </p>

      <div
        v-if="!indexLoading && bridgeHasAction(state) && selectable"
        class="flex flex-col gap-2 sm:flex-row sm:items-center"
      >
        <Select
          :value="activeVersion || undefined"
          :disabled="busy"
          @update:value="selectedVersion = $event"
        >
          <SelectTrigger
            size="sm"
            class="w-full text-xs sm:flex-1"
            aria-label="目标版本"
          >
            <SelectValue placeholder="选择版本">
              <template v-if="activeVersion">{{ activeVersion }}</template>
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="option in options"
              :key="option.version"
              :value="option.version"
              :disabled="option.disabled"
              class="text-xs"
            >
              {{
                option.current
                  ? `${option.version} · 当前`
                  : option.disabled
                    ? `${option.version} · 不可用`
                    : option.version
              }}
            </SelectItem>
          </SelectContent>
        </Select>
        <Button
          class="h-11 w-full text-sm sm:w-auto"
          :disabled="busy || !activeVersion"
          :aria-busy="busy"
          @click="doInstall()"
        >
          <Loader2
            v-if="busy"
            class="h-4 w-4 animate-spin"
            aria-hidden="true"
          />
          <Check v-else class="h-4 w-4" aria-hidden="true" />
          {{ actionLabel }}{{ target ? ` ${target.version}` : '' }}
        </Button>
      </div>

      <p
        v-if="installError"
        class="flex items-start gap-2 text-xs text-destructive"
      >
        <AlertCircle class="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
        {{ installError }}
      </p>
    </CardContent>
  </Card>
</template>
