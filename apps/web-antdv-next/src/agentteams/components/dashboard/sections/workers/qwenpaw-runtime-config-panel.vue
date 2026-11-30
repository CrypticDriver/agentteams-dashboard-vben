<script setup lang="ts">
import type {
  WorkerLoopCustomMode,
  WorkerLoopModeInfo,
} from '@/lib/qwenpaw-loops';
import type {
  DoomStageDraft,
  EditMap,
  EditValue,
  Rc,
} from '@/lib/qwenpaw-runtime-config-model';

import type { Banner } from './qwenpaw-runtime-config-panel';

import { computed, ref, shallowRef, watch } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  buildCustomLoopFromTemplate,
  createWorkerLoopCustom,
  deleteWorkerLoopCustom,
  fetchWorkerLoopCustoms,
  fetchWorkerLoopModes,
  LOOP_TEMPLATES,
  updateWorkerLoopCustom,
} from '@/lib/qwenpaw-loops';
import {
  describeQwenpawLoadError,
  describeQwenpawWriteError,
  fetchQwenpawRuntimeConfig,
  isStaleConfigError,
  putQwenpawRuntimeConfig,
} from '@/lib/qwenpaw-runtime-config';
import {
  buildRuntimeConfigDiff,
  parseLoopGates,
} from '@/lib/qwenpaw-runtime-config-model';
import {
  describeRestartError,
  restartWorkerForConfig,
} from '@/lib/worker-config-apply';
import { AlertCircle, Check, Loader2, RefreshCw, RotateCw } from '@lucide/vue';

import { maskSensitive } from './qwenpaw-runtime-config-panel';
import BannerLine from './qwenpaw-runtime-config-panel-banner.vue';
import BasicTab from './qwenpaw-runtime-config-panel-basic-tab.vue';
import ContextTab from './qwenpaw-runtime-config-panel-context-tab.vue';
import LoopGatesCard from './qwenpaw-runtime-config-panel-loop-gates.vue';
import LoopModesCard from './qwenpaw-runtime-config-panel-loop-modes.vue';
import LoopTemplatesCard from './qwenpaw-runtime-config-panel-loop-templates.vue';
import MemoryTab from './qwenpaw-runtime-config-panel-memory-tab.vue';
import RateTab from './qwenpaw-runtime-config-panel-rate-tab.vue';
import RetryTab from './qwenpaw-runtime-config-panel-retry-tab.vue';

const props = withDefaults(
  defineProps<{
    /**
     * L1 write permission (dashboard level 3). The controller still enforces
     * its own RBAC: L2 writes outside the whitelist answer 403.
     */
    canWrite?: boolean;
    workerName: string;
  }>(),
  { canWrite: true },
);

const emit = defineEmits<{ changed: [] }>();

const loading = ref(true);
const loadError = ref('');
const config = shallowRef<null | Rc>(null);
const etag = ref<null | string>(null);

const edits = shallowRef<EditMap>({});
const doomStages = shallowRef<DoomStageDraft[] | null>(null);
const loopJson = ref<null | string>(null);
const loopJsonOpen = ref(false);
const memJsonOpen = ref(false);

const saving = ref(false);
const restarting = ref(false);
const needsRestart = ref(false);
const banner = shallowRef<Banner | null>(null);

const loops = shallowRef<null | WorkerLoopModeInfo[]>(null);
const customs = shallowRef<null | WorkerLoopCustomMode[]>(null);
const loopsLoading = ref(false);
const loopsError = ref('');
const loopMessage = shallowRef<Banner | null>(null);
const busyId = ref('');

const createOpen = ref(false);
const rawCreateOpen = ref(false);
const newJson = ref('');
const templateName = ref('');
const templateCommand = ref('');
const templateDescription = ref('');
const template = ref('safe');
const templateGates = shallowRef<Record<string, boolean>>({
  iteration: true,
  token_budget: true,
  doom_loop: true,
  qualitative_rubric: true,
});
const creating = ref(false);

function resetDrafts() {
  edits.value = {};
  doomStages.value = null;
  loopJson.value = null;
  loopJsonOpen.value = false;
  banner.value = null;
}

async function loadLoops() {
  const workerName = props.workerName;
  loopsLoading.value = true;
  loopsError.value = '';
  try {
    const [catalog, custom] = await Promise.all([
      fetchWorkerLoopModes(workerName),
      fetchWorkerLoopCustoms(workerName),
    ]);
    loops.value = catalog;
    customs.value = custom;
  } catch (error) {
    loops.value = null;
    customs.value = null;
    loopsError.value = error instanceof Error ? error.message : '加载失败';
  } finally {
    loopsLoading.value = false;
  }
}

async function load() {
  const workerName = props.workerName;
  loading.value = true;
  loadError.value = '';
  try {
    const snapshot = await fetchQwenpawRuntimeConfig(workerName);
    config.value = snapshot.config;
    etag.value = snapshot.etag;
    resetDrafts();
    void loadLoops();
  } catch (error) {
    config.value = null;
    etag.value = null;
    loadError.value = describeQwenpawLoadError(error);
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.workerName,
  (_next, _prev, onCleanup) => {
    const timer = setTimeout(() => void load(), 0);
    onCleanup(() => clearTimeout(timer));
  },
  { immediate: true },
);

function setEdit(key: string, value: EditValue | null) {
  edits.value =
    value === null
      ? Object.fromEntries(
          Object.entries(edits.value).filter(([name]) => name !== key),
        )
      : { ...edits.value, [key]: value };
  banner.value = null;
}

const gates = computed(() => parseLoopGates(config.value?.loop));
const stages = computed(() => doomStages.value ?? gates.value.doomStages);
const memoryBackend = computed(() =>
  String(config.value?.memory_manager_backend || 'remelight'),
);
const extraMemoryBackend = computed(() =>
  ['adbpg', 'remelight'].includes(memoryBackend.value)
    ? null
    : memoryBackend.value,
);
const contextBackend = computed(() =>
  String(config.value?.context_manager_backend || 'light'),
);
const extraContextBackend = computed(() =>
  ['light'].includes(contextBackend.value) ? null : contextBackend.value,
);

const built = computed(() =>
  buildRuntimeConfigDiff(config.value ?? {}, edits.value, {
    loopJson: loopJson.value,
    doomStages: doomStages.value,
  }),
);
const invalid = computed(() => built.value.invalid);
const changedCount = computed(() => Object.keys(built.value.diff).length);
const noWrite = computed(
  () => !props.canWrite || loading.value || !config.value,
);

function handleReset() {
  edits.value = {};
  doomStages.value = null;
  loopJson.value = null;
  banner.value = null;
}

async function handleSave() {
  const current = config.value;
  if (!current || noWrite.value || saving.value) return;
  const workerName = props.workerName;
  const result = buildRuntimeConfigDiff(current, edits.value, {
    loopJson: loopJson.value,
    doomStages: doomStages.value,
  });
  if (result.invalid) {
    banner.value = { kind: 'err', text: result.invalid };
    return;
  }
  if (Object.keys(result.diff).length === 0) {
    banner.value = { kind: 'info', text: '无改动' };
    return;
  }
  saving.value = true;
  banner.value = null;
  try {
    await putQwenpawRuntimeConfig(workerName, result.diff, etag.value);
    try {
      const fresh = await fetchQwenpawRuntimeConfig(workerName);
      config.value = fresh.config;
      etag.value = fresh.etag;
    } catch {
      /* keep the current snapshot */
    }
    edits.value = {};
    doomStages.value = null;
    loopJson.value = null;
    loopJsonOpen.value = false;
    needsRestart.value = true;
    banner.value = {
      kind: 'ok',
      text: result.diff.loop
        ? '已保存——loop 配置变更将通知团队 Leader；重启后生效'
        : '已保存——重启后生效',
    };
    emit('changed');
  } catch (error) {
    banner.value = {
      kind: isStaleConfigError(error) ? 'warn' : 'err',
      text: describeQwenpawWriteError(error),
    };
  } finally {
    saving.value = false;
  }
}

async function handleRestart() {
  if (restarting.value) return;
  restarting.value = true;
  banner.value = null;
  try {
    await restartWorkerForConfig(props.workerName);
    needsRestart.value = false;
    banner.value = { kind: 'ok', text: '已发送重启，配置将重新加载' };
    emit('changed');
  } catch (error) {
    banner.value = { kind: 'err', text: describeRestartError(error) };
  } finally {
    restarting.value = false;
  }
}

function pickTemplate(id: string) {
  template.value = id;
  const next: Record<string, boolean> = {};
  for (const gate of LOOP_TEMPLATES[id] ?? []) next[gate] = true;
  templateGates.value = next;
}

function setTemplateGate(gate: string, checked: boolean) {
  templateGates.value = { ...templateGates.value, [gate]: checked };
}

function toggleLoopJson() {
  if (loopJson.value === null) {
    loopJson.value = JSON.stringify(config.value?.loop ?? null, null, 2);
  }
  loopJsonOpen.value = !loopJsonOpen.value;
}

async function createFromTemplate() {
  const workerName = props.workerName;
  const name = templateName.value.trim();
  const command = (templateCommand.value.trim() || name).replace(/^\/+/, '');
  if (!name) {
    loopMessage.value = { kind: 'err', text: '模式名不可为空' };
    return;
  }
  if ((customs.value ?? []).some((mode) => mode.slash_command === command)) {
    loopMessage.value = { kind: 'err', text: 'slash 命令已被占用' };
    return;
  }
  creating.value = true;
  loopMessage.value = null;
  try {
    await createWorkerLoopCustom(
      workerName,
      buildCustomLoopFromTemplate({
        name,
        slashCommand: command,
        description:
          templateDescription.value.trim() || '自定义 gate 管道（模板创建）',
        template: template.value,
        enabledGates: templateGates.value,
      }),
    );
    createOpen.value = false;
    templateName.value = '';
    templateCommand.value = '';
    templateDescription.value = '';
    loopMessage.value = { kind: 'ok', text: '已按模板创建自定义模式' };
    void loadLoops();
  } catch (error) {
    loopMessage.value = {
      kind: 'err',
      text: error instanceof Error ? error.message : '保存失败',
    };
  } finally {
    creating.value = false;
  }
}

async function createFromJson() {
  const workerName = props.workerName;
  let parsed: WorkerLoopCustomMode;
  try {
    const body = JSON.parse(newJson.value) as unknown;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('not an object');
    }
    parsed = body as WorkerLoopCustomMode;
  } catch {
    loopMessage.value = { kind: 'err', text: 'loop 不是合法 JSON' };
    return;
  }
  creating.value = true;
  loopMessage.value = null;
  try {
    await createWorkerLoopCustom(workerName, parsed);
    rawCreateOpen.value = false;
    newJson.value = '';
    loopMessage.value = { kind: 'ok', text: '已创建' };
    void loadLoops();
  } catch (error) {
    loopMessage.value = {
      kind: 'err',
      text: error instanceof Error ? error.message : '保存失败',
    };
  } finally {
    creating.value = false;
  }
}

async function toggleCustom(mode: WorkerLoopCustomMode, enabled: boolean) {
  busyId.value = mode.id;
  loopMessage.value = null;
  try {
    await updateWorkerLoopCustom(props.workerName, { ...mode, enabled });
    loopMessage.value = { kind: 'ok', text: '已更新' };
    void loadLoops();
  } catch (error) {
    loopMessage.value = {
      kind: 'err',
      text: error instanceof Error ? error.message : '保存失败',
    };
  } finally {
    busyId.value = '';
  }
}

async function removeCustom(mode: WorkerLoopCustomMode) {
  busyId.value = mode.id;
  loopMessage.value = null;
  try {
    await deleteWorkerLoopCustom(props.workerName, mode.id);
    loopMessage.value = { kind: 'ok', text: '已删除' };
    void loadLoops();
  } catch (error) {
    loopMessage.value = {
      kind: 'err',
      text: error instanceof Error ? error.message : '保存失败',
    };
  } finally {
    busyId.value = '';
  }
}

const memoryJson = computed(() =>
  JSON.stringify(
    maskSensitive({
      reme_light_memory_config: config.value?.reme_light_memory_config ?? null,
      adbpg_memory_config: config.value?.adbpg_memory_config ?? null,
    }),
    null,
    2,
  ),
);
</script>

<template>
  <p
    v-if="loading && !config"
    class="flex items-center gap-2 py-3 text-xs text-muted-foreground"
  >
    <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
    运行配置加载中…
  </p>
  <div
    v-else-if="loadError && !config"
    class="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
  >
    <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
    <div class="min-w-0 flex-1 space-y-1">
      <p>读取运行配置失败：{{ loadError }}</p>
      <Button variant="outline" size="sm" class="h-9 text-xs" @click="load()">
        <RefreshCw class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
        重试
      </Button>
    </div>
  </div>
  <div v-else-if="config" class="space-y-3">
    <p
      v-if="!props.canWrite"
      class="rounded-md border border-blue-200 bg-blue-50 p-2 text-xs text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200"
    >
      只读：运行配置需要 L1 写权限（团队 Leader / 策略限制）
    </p>

    <BannerLine v-if="banner" :entry="banner" />
    <BannerLine
      v-if="loadError"
      :entry="{ kind: 'err', text: `刷新失败：${loadError}` }"
    />

    <div
      v-if="needsRestart"
      class="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <span class="min-w-0 flex-1">已写入，重启后生效</span>
      <Button
        size="sm"
        class="h-11 shrink-0 px-4"
        :disabled="restarting"
        @click="handleRestart()"
      >
        <Loader2
          v-if="restarting"
          class="mr-1 h-4 w-4 animate-spin"
          aria-hidden="true"
        />
        <RotateCw v-else class="mr-1 h-4 w-4" aria-hidden="true" />
        立即重启
      </Button>
    </div>

    <Tabs default-value="basic">
      <TabsList class="h-auto w-full justify-start overflow-x-auto">
        <TabsTrigger value="basic" class="shrink-0 px-3 text-xs">
          ReAct 智能体
        </TabsTrigger>
        <TabsTrigger value="loop" class="shrink-0 px-3 text-xs">
          智能体 Loop 设置
        </TabsTrigger>
        <TabsTrigger value="retry" class="shrink-0 px-3 text-xs">
          LLM 自动重试
        </TabsTrigger>
        <TabsTrigger value="rate" class="shrink-0 px-3 text-xs">
          LLM 并发限流
        </TabsTrigger>
        <TabsTrigger value="ctx" class="shrink-0 px-3 text-xs">
          上下文管理
        </TabsTrigger>
        <TabsTrigger value="mem" class="shrink-0 px-3 text-xs">
          长期记忆
        </TabsTrigger>
      </TabsList>

      <TabsContent value="basic">
        <BasicTab
          :config="config"
          :edits="edits"
          :gates="gates"
          :no-write="noWrite"
          :extra-memory-backend="extraMemoryBackend"
          @edit="setEdit"
        />
      </TabsContent>

      <TabsContent value="loop">
        <div class="space-y-2">
          <LoopTemplatesCard
            v-model:name="templateName"
            v-model:command="templateCommand"
            v-model:description="templateDescription"
            :template="template"
            :template-gates="templateGates"
            :create-open="createOpen"
            :creating="creating"
            @pick="pickTemplate"
            @gate="setTemplateGate"
            @toggle-create="createOpen = !createOpen"
            @create="createFromTemplate()"
          />
          <LoopGatesCard
            :edits="edits"
            :gates="gates"
            :stages="stages"
            :no-write="noWrite"
            :loop-json="loopJson"
            :loop-json-open="loopJsonOpen"
            @edit="setEdit"
            @stages="doomStages = $event"
            @toggle-json="toggleLoopJson()"
            @update:loop-json="loopJson = $event"
          />
          <LoopModesCard
            v-model:new-json="newJson"
            :loops="loops"
            :customs="customs"
            :loops-loading="loopsLoading"
            :loops-error="loopsError"
            :loop-message="loopMessage"
            :busy-id="busyId"
            :raw-create-open="rawCreateOpen"
            :creating="creating"
            @refresh="loadLoops()"
            @toggle-raw="rawCreateOpen = !rawCreateOpen"
            @create-json="createFromJson()"
            @toggle="toggleCustom"
            @remove="removeCustom"
          />
        </div>
      </TabsContent>

      <TabsContent value="retry">
        <RetryTab
          :config="config"
          :edits="edits"
          :no-write="noWrite"
          @edit="setEdit"
        />
      </TabsContent>

      <TabsContent value="rate">
        <RateTab
          :config="config"
          :edits="edits"
          :no-write="noWrite"
          :can-write="props.canWrite"
          @edit="setEdit"
        />
      </TabsContent>

      <TabsContent value="ctx">
        <ContextTab
          :config="config"
          :edits="edits"
          :no-write="noWrite"
          :can-write="props.canWrite"
          :extra-context-backend="extraContextBackend"
          @edit="setEdit"
        />
      </TabsContent>

      <TabsContent value="mem">
        <MemoryTab
          :config="config"
          :edits="edits"
          :no-write="noWrite"
          :extra-memory-backend="extraMemoryBackend"
          :mem-json-open="memJsonOpen"
          :memory-json="memoryJson"
          @edit="setEdit"
          @toggle-json="memJsonOpen = !memJsonOpen"
        />
      </TabsContent>
    </Tabs>

    <p
      v-if="invalid"
      class="flex items-center gap-1 text-xs text-red-600 dark:text-red-400"
    >
      <AlertCircle class="h-3 w-3 shrink-0" aria-hidden="true" />
      {{ invalid }}
    </p>

    <div class="flex flex-wrap items-center gap-2 border-t pt-3">
      <Button
        class="h-11 min-w-[96px] px-4"
        :disabled="noWrite || saving || changedCount === 0"
        @click="handleSave()"
      >
        <Loader2
          v-if="saving"
          class="mr-1 h-4 w-4 animate-spin"
          aria-hidden="true"
        />
        <Check v-else class="mr-1 h-4 w-4" aria-hidden="true" />
        保存改动
      </Button>
      <Button
        variant="outline"
        class="h-11 px-4"
        :disabled="saving || changedCount === 0"
        @click="handleReset()"
      >
        <RefreshCw class="mr-1 h-4 w-4 -scale-x-100" aria-hidden="true" />
        重置
      </Button>
      <Button
        variant="ghost"
        class="h-11 px-3"
        :disabled="saving"
        @click="load()"
      >
        <RefreshCw class="mr-1 h-4 w-4" aria-hidden="true" />
        刷新
      </Button>
      <Badge
        v-if="changedCount > 0"
        variant="outline"
        class="ml-auto border-amber-500/50 text-xs text-amber-700 dark:text-amber-400"
      >
        已改 {{ changedCount }} 项
      </Badge>
      <span v-else class="ml-auto text-xs text-muted-foreground">
        {{ etag ? `配置版本 ${etag.slice(0, 8)}` : 'QwenPaw 运行配置' }}
      </span>
    </div>
  </div>
</template>
