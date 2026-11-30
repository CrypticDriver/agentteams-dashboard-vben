<script setup lang="ts">
// B6 worker 内置工具面板（#1255 消费；上游已合并 main，issue #1254）：
//   · 声明式单字段 PATCH——Switch 切换即发 {enabled}/{asyncExecution}，
//     幂等可重试（上游先读后写，无变化 = 200 空操作零上游写入）
//   · requiresConfig 只做徽章提示——工具配置值可能含凭据，
//     上游代理边界已剔除，本层永不展示配置内容（fail-closed 定案不放松）
//   · 404（旧 Controller 未含 #1255 / L2 跨团队 W8 防探测隐藏，不可区分）
//     → 占位横幅；400（非 qwenpaw 运行时）/ 502 / 503 → 错误横幅 + 重试
//   · PATCH 403（团队 Leader 只读 / L2 越权写）→ 整面板转只读
//     （authorizer 是权威，前端锁定只是 UX）

import { computed, ref, watch } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { atFetch } from '@/core/request';
import { AlertCircle, Check, Loader2, RefreshCw } from '@lucide/vue';

import WorkerToolIcon from './tool-icons.vue';

interface ToolEntry {
  asyncExecution?: boolean;
  description?: string;
  enabled: boolean;
  name: string;
  requiresConfig?: boolean;
}

type LoadState = 'error' | 'loading' | 'ready' | 'unavailable';
type ToolField = 'asyncExecution' | 'enabled';

const props = defineProps<{
  /** Worker 运行时；驱动工具图标表（未知/空 → 分组图标，不回退 emoji）。 */
  runtime?: string;
  workerName: string;
}>();

const state = ref<LoadState>('loading');
const tools = ref<ToolEntry[]>([]);
const loadError = ref('');
const readOnly = ref(false);
const busy = ref<null | string>(null);
const patchMsg = ref<null | { kind: 'err' | 'ok'; text: string }>(null);

const listUrl = computed(
  () => `/api/agentteams/workers/${encodeURIComponent(props.workerName)}/tools`,
);

async function readDetail(res: Response): Promise<string> {
  let detail = `HTTP ${res.status}`;
  try {
    const body = (await res.json()) as { error?: string; message?: string };
    if (typeof body?.message === 'string' && body.message)
      detail = body.message;
    else if (typeof body?.error === 'string' && body.error) detail = body.error;
  } catch {
    // non-JSON body
  }
  return detail;
}

async function load() {
  // 初值即 'loading'；重试期间沿用旧错误横幅直到响应回来（同 B5 惯例）
  try {
    const res = await atFetch(listUrl.value, { cache: 'no-store' });
    if (res.status === 404) {
      state.value = 'unavailable';
      return;
    }
    if (!res.ok) {
      const detail = await readDetail(res);
      state.value = 'error';
      loadError.value = detail;
      return;
    }
    const data = (await res.json()) as { tools?: ToolEntry[] };
    tools.value = Array.isArray(data.tools) ? data.tools : [];
    state.value = 'ready';
  } catch (error) {
    state.value = 'error';
    loadError.value = error instanceof Error ? error.message : '网络错误';
  }
}

watch(
  listUrl,
  (_next, _prev, onCleanup) => {
    const timer = setTimeout(() => void load(), 0);
    onCleanup(() => clearTimeout(timer));
  },
  { immediate: true },
);

function setField(tool: string, field: ToolField, value: boolean) {
  tools.value = tools.value.map((t) =>
    t.name === tool ? { ...t, [field]: value } : t,
  );
}

async function patch(tool: string, field: ToolField, value: boolean) {
  if (busy.value || readOnly.value) return;
  busy.value = `${tool}.${field}`;
  patchMsg.value = null;
  // 乐观更新 + 失败回滚
  setField(tool, field, value);
  try {
    const res = await atFetch(`${listUrl.value}/${encodeURIComponent(tool)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ [field]: value }),
    });
    if (res.status === 403) {
      setField(tool, field, !value);
      readOnly.value = true;
      patchMsg.value = {
        kind: 'err',
        text: '当前角色仅可查看，不能修改工具设置',
      };
      return;
    }
    if (!res.ok) {
      const detail = await readDetail(res);
      setField(tool, field, !value);
      patchMsg.value = { kind: 'err', text: `修改失败：${detail}` };
      return;
    }
    // 200（含空操作）：回传更新条目时防御性同步，非 JSON 也不视为失败
    try {
      const data = (await res.json()) as null | Partial<ToolEntry>;
      if (data && typeof data === 'object' && 'name' in data) {
        const entry = data as ToolEntry;
        tools.value = tools.value.map((t) =>
          t.name === entry.name ? { ...t, ...entry } : t,
        );
      }
    } catch {
      // non-JSON response
    }
    patchMsg.value = {
      kind: 'ok',
      text:
        field === 'enabled'
          ? `${tool} 已${value ? '启用' : '停用'}`
          : `${tool} 已设为${value ? '异步执行' : '同步执行'}`,
    };
  } catch (error) {
    setField(tool, field, !value);
    patchMsg.value = {
      kind: 'err',
      text: error instanceof Error ? error.message : '修改失败',
    };
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <div
    v-if="state === 'loading'"
    class="flex items-center gap-2 pt-2 text-xs text-muted-foreground"
  >
    <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
    内置工具加载中…
  </div>
  <div
    v-else-if="state === 'unavailable'"
    class="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
  >
    <AlertCircle class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span>
      当前无法加载工具设置（Controller 版本不支持或当前账号无该 Worker
      访问权），升级后自动生效。
    </span>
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
      <p class="text-muted-foreground">内置工具（声明式保存，切换即生效）</p>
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

    <div
      v-if="readOnly"
      class="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <AlertCircle class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>当前角色仅可查看工具设置，不能修改。</span>
    </div>

    <div class="space-y-1">
      <div
        v-for="t in tools"
        :key="t.name"
        class="flex items-center gap-2 rounded-md border border-border/60 px-2 py-1.5"
      >
        <WorkerToolIcon
          :name="t.name"
          :runtime="props.runtime"
          class="size-4 text-muted-foreground"
        />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <span class="truncate font-mono text-xs">{{ t.name }}</span>
            <Badge
              v-if="t.requiresConfig"
              variant="secondary"
              class="h-4 px-1 text-xs"
            >
              需配置
            </Badge>
          </div>
          <p
            v-if="t.description"
            class="truncate text-xs text-muted-foreground"
            :title="t.description"
          >
            {{ t.description }}
          </p>
        </div>
        <Loader2
          v-if="busy === `${t.name}.enabled`"
          class="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground"
          aria-hidden="true"
        />
        <div class="flex shrink-0 items-center gap-3">
          <label class="flex items-center gap-1 text-xs text-muted-foreground">
            启用
            <Switch
              :checked="t.enabled"
              :disabled="readOnly || busy !== null"
              :aria-label="`启用 ${t.name}`"
              @update:checked="(v: boolean) => void patch(t.name, 'enabled', v)"
            />
          </label>
          <label class="flex items-center gap-1 text-xs text-muted-foreground">
            异步
            <Switch
              :checked="t.asyncExecution ?? false"
              :disabled="readOnly || busy !== null"
              :aria-label="`${t.name} 异步执行`"
              @update:checked="
                (v: boolean) => void patch(t.name, 'asyncExecution', v)
              "
            />
          </label>
        </div>
      </div>
      <p
        v-if="tools.length === 0"
        class="px-2 py-1 text-xs text-muted-foreground"
      >
        该 Worker 未返回工具列表。
      </p>
    </div>

    <span
      v-if="patchMsg"
      :class="`flex items-center gap-1 text-xs ${
        patchMsg.kind === 'ok'
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-red-600 dark:text-red-400'
      }`"
    >
      <Check v-if="patchMsg.kind === 'ok'" class="h-3 w-3" aria-hidden="true" />
      <AlertCircle v-else class="h-3 w-3" aria-hidden="true" />
      {{ patchMsg.text }}
    </span>
  </div>
</template>
