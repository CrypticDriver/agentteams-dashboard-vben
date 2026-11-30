<script setup lang="ts">
import type { WorkerRuntime } from '@/lib/agentteams-api';
import type {
  CodingCliId,
  CodingCliPreset,
  CodingCliProbeItem,
  InstallTask,
  SettingsObject,
} from '@/lib/coding-cli-presets';

import type { LoadState, PanelMessage } from './worker-coding-cli-panel';

import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { atFetch } from '@/core/request';
import { CODING_CLI_PRESETS, localizedText } from '@/lib/coding-cli-presets';
import { AlertCircle, Check, Loader2, RefreshCw } from '@lucide/vue';

import {
  buildSettingsDiff,
  CLI_LABEL,
  getModelName,
  getVoiceModel,
  normalizeProbe,
  POLL_MAX_MS,
  POLL_MS,
  READ_ONLY_TEXT,
  readError,
  unwrapSettings,
} from './worker-coding-cli-panel';
import WorkerCodingCliPanelCliRow from './worker-coding-cli-panel-cli-row.vue';
import WorkerCodingCliPanelSettings from './worker-coding-cli-panel-settings.vue';
import WorkerCodingCliPanelSuggestion from './worker-coding-cli-panel-suggestion.vue';
import WorkerQwenCodeBridgeCard from './worker-qwen-code-bridge-card.vue';

const props = withDefaults(
  defineProps<{
    /** 模型别名候选（与 Worker 模型编辑同源；空 = 纯自由输入）。 */
    modelAliases?: readonly string[];
    /** Worker 运行时：QwenCode 卡的「QwenPaw × QwenCode 桥」仅 qwenpaw 渲染。 */
    runtime?: WorkerRuntime;
    workerName: string;
  }>(),
  { modelAliases: () => [], runtime: undefined },
);

/** 桥模块安装/更新成功后通知父级（抽屉刷新详情）。 */
const emit = defineEmits<{ changed: [] }>();

const state = ref<LoadState>('loading');
const items = shallowRef<CodingCliProbeItem[]>([]);
const loadError = ref('');
const readOnly = ref(false);
const selected = ref<CodingCliId>('qwen-code');
const settings = shallowRef<null | SettingsObject>(null);
const settingsOpen = ref(false);
const modelName = ref('');
const voiceModel = ref('');
const secrets = shallowRef<Record<string, string>>({});
const versionTag = ref('');
const busy = ref(false);
const msg = shallowRef<null | PanelMessage>(null);
const appliedPreset = ref<null | string>(null);
const suggestion = shallowRef<CodingCliPreset | null>(null);
const jsonPatch = ref('');
const uninstallTarget = ref<CodingCliId | null>(null);

let pollTimer: null | ReturnType<typeof setTimeout> = null;
let cancelled = false;
let settingsReq = 0;

const base = computed(
  () =>
    `/api/agentteams/workers/${encodeURIComponent(props.workerName)}/coding-cli`,
);
const selectedInstalled = computed(() =>
  items.value.some((cli) => cli.id === selected.value && cli.installed),
);

function stopPoll() {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

onBeforeUnmount(() => {
  cancelled = true;
  stopPoll();
});

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

async function load(url = base.value) {
  try {
    const res = await atFetch(url, { cache: 'no-store' });
    if (cancelled) return;
    if (res.status === 404) {
      state.value = 'unavailable';
      return;
    }
    if (!res.ok) {
      loadError.value = await readError(res);
      state.value = 'error';
      return;
    }
    const json = (await res.json()) as unknown;
    items.value = normalizeProbe(json);
    state.value = 'ready';
  } catch (error) {
    if (cancelled) return;
    state.value = 'error';
    loadError.value = errorText(error, '网络错误');
  }
}

watch(
  base,
  (_next, _prev, onCleanup) => {
    const timer = setTimeout(() => void load(), 0);
    onCleanup(() => clearTimeout(timer));
  },
  { immediate: true },
);

async function loadSettings(cli: CodingCliId, url = base.value) {
  const reqId = ++settingsReq;
  const stale = () => cancelled || reqId !== settingsReq;
  selected.value = cli;
  settingsOpen.value = true;
  settings.value = null;
  modelName.value = '';
  voiceModel.value = '';
  secrets.value = {};
  jsonPatch.value = '';
  try {
    const res = await atFetch(`${url}/${encodeURIComponent(cli)}/settings`, {
      cache: 'no-store',
    });
    if (stale()) return;
    if (res.status === 404) {
      state.value = 'unavailable';
      return;
    }
    if (res.status === 403) {
      readOnly.value = true;
      settingsOpen.value = false;
      msg.value = { kind: 'err', text: READ_ONLY_TEXT };
      return;
    }
    if (!res.ok) {
      const text = await readError(res);
      if (stale()) return;
      settingsOpen.value = false;
      msg.value = { kind: 'err', text };
      return;
    }
    const json = (await res.json()) as unknown;
    if (stale()) return;
    const config = unwrapSettings(json);
    settings.value = config;
    modelName.value = getModelName(config);
    voiceModel.value = getVoiceModel(config);
    secrets.value = {};
  } catch (error) {
    if (stale()) return;
    settingsOpen.value = false;
    msg.value = { kind: 'err', text: errorText(error, '加载 settings 失败') };
  }
}

async function saveSettings() {
  const current = settings.value;
  if (!current || busy.value || readOnly.value) return;
  const cli = selected.value;
  const url = base.value;
  const built = buildSettingsDiff({
    cli,
    jsonPatch: jsonPatch.value,
    modelName: modelName.value,
    secrets: secrets.value,
    settings: current,
    voiceModel: voiceModel.value,
  });
  if (built.error !== null) {
    msg.value = { kind: 'err', text: built.error };
    return;
  }
  if (Object.keys(built.diff).length === 0) return;
  busy.value = true;
  msg.value = null;
  try {
    const res = await atFetch(`${url}/${encodeURIComponent(cli)}/settings`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(built.diff),
    });
    if (res.status === 403) {
      readOnly.value = true;
      msg.value = { kind: 'err', text: READ_ONLY_TEXT };
      return;
    }
    if (!res.ok) {
      msg.value = { kind: 'err', text: await readError(res) };
      return;
    }
    msg.value = { kind: 'ok', text: '已保存' };
    await loadSettings(cli, url);
  } catch (error) {
    msg.value = { kind: 'err', text: errorText(error, '保存失败') };
  } finally {
    busy.value = false;
  }
}

async function pollTask(cli: CodingCliId, taskId: string, url: string) {
  const tick = async (): Promise<'continue' | 'stop'> => {
    if (cancelled) return 'stop';
    try {
      const res = await atFetch(
        `${url}/${encodeURIComponent(cli)}/install/${encodeURIComponent(taskId)}`,
        { cache: 'no-store' },
      );
      if (cancelled) return 'stop';
      if (!res.ok) {
        msg.value = { kind: 'err', text: await readError(res) };
        return 'stop';
      }
      const task = (await res.json()) as InstallTask;
      if (cancelled) return 'stop';
      const taskState = task.state ?? task.status;
      if (taskState === 'done') {
        msg.value = { kind: 'ok', text: `${CLI_LABEL[cli]} 任务完成` };
        await load(url);
        return 'stop';
      }
      if (taskState === 'failed') {
        const stderr = task.stderr_tail ?? task.stderr;
        let extra = '安装失败';
        if (typeof stderr === 'string' && stderr) extra = stderr;
        else if (typeof task.exit_code === 'number') {
          extra = `退出码 ${task.exit_code}`;
        }
        msg.value = { kind: 'err', text: extra };
        return 'stop';
      }
      return 'continue';
    } catch (error) {
      if (cancelled) return 'stop';
      msg.value = { kind: 'err', text: errorText(error, '查询任务失败') };
      return 'stop';
    }
  };
  if ((await tick()) === 'stop') {
    busy.value = false;
    return;
  }
  const started = Date.now();
  stopPoll();
  const schedule = () => {
    pollTimer = setTimeout(() => {
      void (async () => {
        if (cancelled) {
          busy.value = false;
          return;
        }
        if (Date.now() - started > POLL_MAX_MS) {
          stopPoll();
          busy.value = false;
          msg.value = { kind: 'err', text: '安装仍在进行，请稍后刷新' };
          return;
        }
        const result = await tick();
        if (result === 'stop') {
          busy.value = false;
          return;
        }
        schedule();
      })();
    }, POLL_MS);
  };
  schedule();
}

async function runInstall(cli: CodingCliId, action: 'install' | 'uninstall') {
  if (busy.value || readOnly.value) return;
  const url = base.value;
  const tag = versionTag.value.trim();
  selected.value = cli;
  busy.value = true;
  msg.value = null;
  try {
    const body: { action: 'install' | 'uninstall'; version?: string } = {
      action,
    };
    if (action === 'install' && tag) body.version = tag;
    const res = await atFetch(`${url}/${encodeURIComponent(cli)}/install`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status === 403) {
      readOnly.value = true;
      busy.value = false;
      msg.value = { kind: 'err', text: READ_ONLY_TEXT };
      return;
    }
    if (res.status === 409) {
      busy.value = false;
      msg.value = { kind: 'err', text: '该 CLI 已有安装任务进行中' };
      return;
    }
    if (res.status !== 202) {
      busy.value = false;
      msg.value = { kind: 'err', text: await readError(res) };
      return;
    }
    const accepted = (await res.json()) as { task_id?: string };
    if (!accepted.task_id) {
      busy.value = false;
      msg.value = { kind: 'err', text: '安装请求未返回任务 ID' };
      return;
    }
    await pollTask(cli, accepted.task_id, url);
  } catch (error) {
    busy.value = false;
    msg.value = { kind: 'err', text: errorText(error, '安装请求失败') };
  }
}

async function applyPreset(preset: CodingCliPreset) {
  if (busy.value || readOnly.value) return;
  const cli = selected.value;
  const url = base.value;
  const wasOpen = settingsOpen.value;
  const patch = preset.settings_patch ?? {};
  if (Object.keys(patch).length === 0) {
    appliedPreset.value = preset.id;
    suggestion.value = preset;
    msg.value = { kind: 'ok', text: `已套用 ${localizedText(preset.name)}` };
    return;
  }
  busy.value = true;
  msg.value = null;
  try {
    const res = await atFetch(`${url}/${encodeURIComponent(cli)}/settings`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.status === 403) {
      readOnly.value = true;
      msg.value = { kind: 'err', text: READ_ONLY_TEXT };
      return;
    }
    if (!res.ok) {
      msg.value = { kind: 'err', text: await readError(res) };
      return;
    }
    appliedPreset.value = preset.id;
    suggestion.value = preset;
    msg.value = { kind: 'ok', text: `已套用 ${localizedText(preset.name)}` };
    if (wasOpen) await loadSettings(cli, url);
  } catch (error) {
    msg.value = { kind: 'err', text: errorText(error, '套用模板失败') };
  } finally {
    busy.value = false;
  }
}

function selectCli(cli: CodingCliId) {
  settingsReq += 1;
  selected.value = cli;
  settingsOpen.value = false;
  settings.value = null;
  jsonPatch.value = '';
}

function setSecret(key: string, value: string) {
  secrets.value = { ...secrets.value, [key]: value };
}

function onUninstallOpenChange(open: boolean) {
  if (!open && !busy.value) uninstallTarget.value = null;
}

function confirmUninstall() {
  const cli = uninstallTarget.value;
  if (!cli) return;
  uninstallTarget.value = null;
  void runInstall(cli, 'uninstall');
}
</script>

<template>
  <div
    v-if="state === 'loading'"
    class="flex items-center gap-2 pt-2 text-xs text-muted-foreground"
  >
    <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
    编码 CLI 加载中…
  </div>
  <div
    v-else-if="state === 'unavailable'"
    class="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
  >
    <AlertCircle class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span>该 Worker 的编码 CLI 管理暂不可用，升级 AgentTeams 后自动生效。</span>
  </div>
  <div
    v-else-if="state === 'error'"
    class="flex items-center gap-2 rounded-md border border-red-300 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
  >
    <AlertCircle class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span class="flex-1">加载失败：{{ loadError }}</span>
    <Button variant="ghost" size="sm" class="h-6 px-2 text-xs" @click="load()">
      <RefreshCw class="mr-1 h-3 w-3" aria-hidden="true" />
      重试
    </Button>
  </div>
  <div v-else class="space-y-2 pt-2">
    <div class="flex items-center justify-between">
      <p class="text-muted-foreground">编码 CLI（探测 / 安装 / 配置）</p>
      <Button
        variant="ghost"
        size="sm"
        class="h-6 px-2 text-xs"
        @click="load()"
      >
        <RefreshCw class="mr-1 h-3 w-3" aria-hidden="true" />
        刷新
      </Button>
    </div>

    <p v-if="readOnly" class="text-xs text-amber-700 dark:text-amber-300">
      当前角色仅可查看，不能修改编码 CLI。
    </p>

    <div class="space-y-1.5">
      <WorkerCodingCliPanelCliRow
        v-for="cli in items"
        :key="cli.id"
        :cli="cli"
        :selected="selected === cli.id"
        :busy="busy"
        :read-only="readOnly"
        @select="selectCli(cli.id)"
        @edit="loadSettings(cli.id)"
        @uninstall="uninstallTarget = cli.id"
        @install="runInstall(cli.id, 'install')"
      />
    </div>

    <div class="flex items-center gap-2">
      <span class="text-xs text-muted-foreground">安装版本（可选）</span>
      <Input
        :value="versionTag"
        class="h-7 max-w-[10rem] text-xs"
        placeholder="默认 latest"
        :disabled="readOnly"
        @update:value="versionTag = $event"
      />
    </div>

    <WorkerQwenCodeBridgeCard
      v-if="selected === 'qwen-code'"
      :worker-name="props.workerName"
      :runtime="props.runtime"
      @changed="emit('changed')"
    />

    <p v-if="settingsOpen && !settings" class="text-xs text-muted-foreground">
      加载 settings…
    </p>

    <WorkerCodingCliPanelSettings
      v-if="settingsOpen && settings"
      :cli="selected"
      :settings="settings"
      :model-name="modelName"
      :voice-model="voiceModel"
      :secrets="secrets"
      :json-patch="jsonPatch"
      :model-aliases="props.modelAliases"
      :busy="busy"
      :read-only="readOnly"
      @update:model-name="modelName = $event"
      @update:voice-model="voiceModel = $event"
      @update:json-patch="jsonPatch = $event"
      @secret="setSecret"
      @save="saveSettings()"
    />

    <div class="space-y-1">
      <p class="text-xs text-muted-foreground">
        场景模板（只写模型名，工具链/MCP 需确认）· 当前 CLI：{{
          CLI_LABEL[selected]
        }}
      </p>
      <p v-if="!selectedInstalled" class="text-xs text-muted-foreground">
        先安装当前 CLI，再套用场景模板
      </p>
      <div class="flex flex-wrap gap-1">
        <Button
          v-for="preset in CODING_CLI_PRESETS"
          :key="preset.id"
          :variant="appliedPreset === preset.id ? 'default' : 'outline'"
          size="sm"
          class="h-6 px-2 text-xs"
          :disabled="busy || readOnly || !selectedInstalled"
          @click="applyPreset(preset)"
        >
          {{ localizedText(preset.name) }}
        </Button>
      </div>
    </div>

    <WorkerCodingCliPanelSuggestion
      v-if="suggestion"
      :suggestion="suggestion"
    />

    <span
      v-if="msg"
      :class="`flex items-center gap-1 text-xs ${
        msg.kind === 'ok'
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-red-600 dark:text-red-400'
      }`"
    >
      <Check v-if="msg.kind === 'ok'" class="h-3 w-3" aria-hidden="true" />
      <AlertCircle v-else class="h-3 w-3" aria-hidden="true" />
      {{ msg.text }}
    </span>

    <AlertDialog
      :open="uninstallTarget !== null"
      @update:open="onUninstallOpenChange"
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确认卸载</AlertDialogTitle>
          <AlertDialogDescription>
            {{
              `将从该 Worker 容器卸载 ${uninstallTarget ? CLI_LABEL[uninstallTarget] : ''}。安装状态会丢失，已保存的鉴权可保留。`
            }}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="busy">取消</AlertDialogCancel>
          <AlertDialogAction :disabled="busy" @click="confirmUninstall()">
            确认卸载
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
