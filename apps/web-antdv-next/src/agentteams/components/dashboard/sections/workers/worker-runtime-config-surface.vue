<script setup lang="ts">
import type { CapabilityBucket } from '@/lib/runtime-section-model';
import type {
  ConfigState,
  ConfigWriteResult,
  RuntimeSurface,
} from '@/lib/runtime-surface';

import { computed, ref, shallowRef, watch } from 'vue';

import { Button } from '@/components/ui/button';
import {
  fetchMemberConfig,
  fetchRuntimeSurface,
  putMemberConfig,
  rollbackMemberConfig,
} from '@/lib/member-config-api';
import {
  classifyLoadError,
  classifyWriteError,
} from '@/lib/member-config-errors';
import { runtimeLabel } from '@/lib/runtime-labels';
import { diffDraft } from '@/lib/runtime-section-model';
import { buildDraft, diffNested, pushRev } from '@/lib/runtime-surface';
import { applySensitiveObjectText } from '@/lib/runtime-surface-patch';
import {
  describeRestartError,
  restartWorkerForConfig,
} from '@/lib/worker-config-apply';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Loader2,
  RefreshCw,
  RotateCw,
} from '@lucide/vue';

import RuntimeConfigPanel from './runtime-config/runtime-config-panel.vue';

interface Banner {
  kind: 'err' | 'info' | 'ok' | 'warn';
  text: string;
}

const props = withDefaults(
  defineProps<{
    /** Capability card bucket (mcp / tools / …); defaults to the full config. */
    bucket?: CapabilityBucket;
    /**
     * Write permission (L1/L2 as resolved by the drawer). Defaults to true;
     * the controller still enforces its own RBAC.
     */
    canWrite?: boolean;
    runtime: string;
    workerName: string;
  }>(),
  { bucket: 'config', canWrite: true },
);

const emit = defineEmits<{ changed: [] }>();

const loading = ref(true);
const unsupported = ref(false);
const supportedList = ref('');
const loadErr = ref('');
const surface = shallowRef<null | RuntimeSurface>(null);
const config = shallowRef<ConfigState | null>(null);
const draft = shallowRef<Record<string, unknown>>({});
const fieldErrors = shallowRef<Record<string, string>>({});
const banner = shallowRef<Banner | null>(null);
const saving = ref(false);
const rollingBack = ref(false);
const restarting = ref(false);
const pendingKeys = shallowRef<string[]>([]);
const readOnly = ref(false);
const revStack = shallowRef<string[]>([]);

const busy = computed(() => saving.value || rollingBack.value);
const noWrite = computed(() => !props.canWrite || readOnly.value);
const fields = computed(() =>
  surface.value ? surface.value.faces.flatMap((face) => face.fields) : [],
);
const initialDraft = computed(() =>
  surface.value ? buildDraft(surface.value, config.value?.values ?? {}) : {},
);
const hasChanges = computed(
  () => diffDraft(draft.value, initialDraft.value).length > 0,
);

async function load() {
  loading.value = true;
  loadErr.value = '';
  unsupported.value = false;
  supportedList.value = '';
  pendingKeys.value = [];
  try {
    const [surfaceRes, configRes] = await Promise.allSettled([
      fetchRuntimeSurface(props.runtime),
      fetchMemberConfig(props.workerName),
    ]);
    if (surfaceRes.status === 'rejected') {
      const classified = classifyLoadError(surfaceRes.reason);
      if (classified.kind === 'gone') {
        unsupported.value = true;
        return;
      }
      if (classified.kind === 'runtime_unknown') {
        supportedList.value = classified.supported;
        return;
      }
      if (classified.kind === 'forbidden') {
        readOnly.value = true;
        loadErr.value = '当前账号无权限读取运行时配置面';
        return;
      }
      loadErr.value = classified.detail;
      return;
    }
    const nextSurface = surfaceRes.value;
    surface.value = nextSurface;
    if (configRes.status === 'rejected') {
      const classified = classifyLoadError(configRes.reason);
      if (classified.kind === 'gone') {
        unsupported.value = true;
        return;
      }
      if (classified.kind === 'runtime_unknown') {
        supportedList.value = classified.supported;
        return;
      }
      if (classified.kind === 'forbidden') {
        readOnly.value = true;
        loadErr.value = '当前账号无权限读取该 Worker 配置';
        draft.value = buildDraft(nextSurface, {});
        return;
      }
      loadErr.value = classified.detail;
      draft.value = buildDraft(nextSurface, {});
      return;
    }
    config.value = configRes.value;
    draft.value = buildDraft(nextSurface, configRes.value.values ?? {});
    // A previous session may have written fields that still wait for a
    // restart — surface the entry point immediately, not only after a save.
    pendingKeys.value = configRes.value.pendingRestart ?? [];
    fieldErrors.value = {};
    readOnly.value = false;
  } finally {
    loading.value = false;
  }
}

watch(
  [() => props.runtime, () => props.workerName],
  (_next, _prev, onCleanup) => {
    const timer = setTimeout(() => void load(), 0);
    onCleanup(() => clearTimeout(timer));
  },
  { immediate: true },
);

function onField(key: string, value: unknown) {
  draft.value = { ...draft.value, [key]: value };
  if (key in fieldErrors.value) {
    fieldErrors.value = Object.fromEntries(
      Object.entries(fieldErrors.value).filter(([name]) => name !== key),
    );
  }
  banner.value = null;
}

async function afterWrite(result: ConfigWriteResult, previousRev?: string) {
  let fresh: ConfigState | null = null;
  try {
    fresh = await fetchMemberConfig(props.workerName);
  } catch {
    /* refetch failed → fall back to the write result */
  }
  if (fresh) {
    config.value = fresh;
    if (surface.value) {
      draft.value = buildDraft(surface.value, fresh.values ?? {});
    }
  }
  if (previousRev) revStack.value = pushRev(revStack.value, previousRev);
  const pending = fresh
    ? (fresh.pendingRestart ?? [])
    : (result.pendingRestart ?? []);
  pendingKeys.value = pending;
  const notes: string[] = [];
  if (pending.length > 0) {
    notes.push(`已写入，重启后生效：${pending.join('、')}`);
  } else if ((fresh ? fresh.applied : result.applied) === 'pending') {
    notes.push('已写入，尚未生效');
  } else {
    notes.push('已保存');
  }
  const unsupportedKeys = result.unsupported ?? [];
  if (unsupportedKeys.length > 0) {
    notes.push(
      `运行时不接受：${unsupportedKeys.map((item) => `${item.key}（${item.reason}）`).join('、')}`,
    );
  }
  banner.value = {
    kind: unsupportedKeys.length > 0 ? 'warn' : 'ok',
    text: notes.join('　'),
  };
  emit('changed');
}

function onWriteError(err: unknown) {
  const result = classifyWriteError(err);
  switch (result.kind) {
    case 'forbidden': {
      readOnly.value = true;
      banner.value = { kind: 'info', text: '只读：团队 Leader 或策略限制' };
      return;
    }
    case 'gone': {
      unsupported.value = true;
      return;
    }
    case 'invalid_value': {
      if (result.key) {
        fieldErrors.value = {
          ...fieldErrors.value,
          [result.key]: result.detail || result.key,
        };
      }
      banner.value = { kind: 'err', text: result.detail || '保存失败' };
      return;
    }
    case 'no_writable_keys': {
      banner.value = {
        kind: 'err',
        text: `运行时不接受：${result.unsupported
          .map((item) => `${item.key}（${item.reason}）`)
          .join('、')}`,
      };
      return;
    }
    case 'retryable': {
      banner.value = { kind: 'err', text: `保存失败（${result.detail}）` };
      return;
    }
    case 'runtime_unknown': {
      supportedList.value = result.supported;
      banner.value = null;
      return;
    }
    case 'stale_rev': {
      void fetchMemberConfig(props.workerName)
        .then((next) => {
          config.value = next;
        })
        .catch(() => undefined);
      banner.value = { kind: 'warn', text: '配置已被他人修改，已重新读取' };
      return;
    }
    case 'unknown_field': {
      banner.value = {
        kind: 'err',
        text: `存在未知字段：${result.fields.join('、')}（请刷新后重试）`,
      };
      return;
    }
    default: {
      banner.value = { kind: 'err', text: result.detail || '保存失败' };
    }
  }
}

async function handleSave() {
  if (busy.value || noWrite.value || !config.value || !surface.value) return;
  const current = config.value;
  const values = current.values ?? {};
  const patch = diffNested(draft.value, values);
  if (Object.keys(patch).length === 0) {
    banner.value = { kind: 'info', text: '无改动' };
    return;
  }
  const parsed = applySensitiveObjectText(fields.value, draft.value, patch);
  if (Object.keys(parsed.errors).length > 0) {
    fieldErrors.value = { ...fieldErrors.value, ...parsed.errors };
    banner.value = { kind: 'err', text: 'JSON 格式不对' };
    return;
  }
  saving.value = true;
  banner.value = null;
  try {
    await afterWrite(
      await putMemberConfig(props.workerName, parsed.patch, current.rev),
      current.rev,
    );
  } catch (error) {
    onWriteError(error);
  } finally {
    saving.value = false;
  }
}

async function handleRollback() {
  const target = revStack.value[0];
  if (busy.value || noWrite.value || !config.value || target === undefined) {
    return;
  }
  const current = config.value;
  rollingBack.value = true;
  banner.value = null;
  try {
    await afterWrite(
      await rollbackMemberConfig(props.workerName, target),
      current.rev,
    );
  } catch (error) {
    onWriteError(error);
  } finally {
    rollingBack.value = false;
  }
}

async function handleRestartNow() {
  if (restarting.value) return;
  restarting.value = true;
  banner.value = null;
  try {
    await restartWorkerForConfig(props.workerName);
    banner.value = { kind: 'ok', text: '已发送重启，配置将重新加载' };
    await load();
  } catch (error) {
    banner.value = { kind: 'err', text: describeRestartError(error) };
  } finally {
    restarting.value = false;
  }
}

function bannerClass(kind: Banner['kind']): string {
  return kind === 'ok'
    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
    : kind === 'warn'
      ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
      : kind === 'info'
        ? 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200'
        : 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300';
}
</script>

<template>
  <p
    v-if="loading"
    class="flex items-center gap-2 py-3 text-xs text-muted-foreground"
  >
    <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
    运行时配置加载中…
  </p>
  <div v-else-if="unsupported" class="space-y-2">
    <div
      class="flex items-start gap-2 rounded-md border border-dashed p-3 text-xs text-muted-foreground"
    >
      <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div class="min-w-0 flex-1 space-y-1">
        <p class="font-medium text-foreground">
          当前 Controller 未提供
          {{ runtimeLabel(props.runtime) }} 的运行时配置面（endpoint
          unsupported）
        </p>
        <p>
          该运行时未注册 member-config surface
          适配器，面板保持只读降级，不会显示伪造字段。 Controller
          增加适配器后本面板自动生效。
        </p>
        <Button variant="outline" size="sm" class="h-9 text-xs" @click="load()">
          <RefreshCw class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          重试
        </Button>
      </div>
    </div>
  </div>
  <div
    v-else-if="supportedList"
    class="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
  >
    <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
    <div class="min-w-0 flex-1 space-y-1">
      <p>
        当前控制器版本不支持该运行时配置面（控制器支持：{{
          supportedList || '无'
        }}）
      </p>
      <Button variant="outline" size="sm" class="h-9 text-xs" @click="load()">
        <RefreshCw class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
        重试
      </Button>
    </div>
  </div>
  <div
    v-else-if="loadErr"
    class="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
  >
    <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
    <div class="min-w-0 flex-1 space-y-1">
      <p>读取配置失败：{{ loadErr }}</p>
      <Button variant="outline" size="sm" class="h-9 text-xs" @click="load()">
        <RefreshCw class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
        重试
      </Button>
    </div>
  </div>
  <div v-else-if="surface" class="space-y-3">
    <p
      v-if="noWrite"
      class="rounded-md border border-blue-200 bg-blue-50 p-2 text-xs text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200"
    >
      只读：团队 Leader 或策略限制
    </p>

    <p
      v-if="banner"
      :class="`flex items-start gap-1.5 rounded-md border p-2 text-xs ${bannerClass(banner.kind)}`"
    >
      <Check
        v-if="banner.kind === 'ok'"
        class="mt-0.5 h-3.5 w-3.5 shrink-0"
        aria-hidden="true"
      />
      <AlertCircle
        v-else
        class="mt-0.5 h-3.5 w-3.5 shrink-0"
        aria-hidden="true"
      />
      <span class="min-w-0 flex-1">{{ banner.text }}</span>
    </p>

    <div
      v-if="pendingKeys.length > 0"
      class="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <span class="min-w-0 flex-1">
        已写入，重启后生效：<span class="font-mono">{{
          pendingKeys.join('、')
        }}</span>
      </span>
      <Button
        size="sm"
        class="h-11 shrink-0 px-4"
        :disabled="noWrite || restarting"
        @click="handleRestartNow()"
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

    <RuntimeConfigPanel
      :surface="surface"
      :runtime="props.runtime"
      :bucket="props.bucket"
      :draft="draft"
      :initial-draft="initialDraft"
      :disabled="noWrite || busy"
      :errors="fieldErrors"
      :values="config?.values"
      @change="onField"
    />

    <div class="flex flex-wrap items-center gap-2 border-t pt-3">
      <Button
        class="h-11 min-w-[96px] px-4"
        :disabled="noWrite || busy || !config || !hasChanges"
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
        :disabled="noWrite || busy || revStack.length === 0"
        @click="handleRollback()"
      >
        <Loader2
          v-if="rollingBack"
          class="mr-1 h-4 w-4 animate-spin"
          aria-hidden="true"
        />
        <RotateCw v-else class="mr-1 h-4 w-4 -scale-x-100" aria-hidden="true" />
        回滚到上次写入
      </Button>
      <Button
        variant="ghost"
        class="h-11 px-3"
        :disabled="busy"
        @click="load()"
      >
        <RefreshCw class="mr-1 h-4 w-4" aria-hidden="true" />
        刷新
      </Button>
      <span v-if="config" class="ml-auto text-xs text-muted-foreground">
        rev {{ config.rev.slice(0, 8) }} ·
        {{ config.applied === 'applied' ? '已生效' : '待生效' }}
      </span>
    </div>
  </div>
</template>
