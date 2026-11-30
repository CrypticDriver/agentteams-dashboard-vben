<script setup lang="ts">
// Worker MCP 面板（合并视图，与工作台插件右栏 WorkerMcpPanel 对齐）：
// - declared = worker detail `spec.mcpServers`（props 传入，Controller 透传）；
// - self-registered = GET /api/agentteams/workers/{name}/mcp（Next 代理
//   Controller 的 worker MCP 注册表只读端点，200 响应已在服务端脱敏）。
//
// 合并按 name：同一 name 一行 + 双来源徽标（声明 / 注册）；字段冲突自注册
// 优先（运行时注册是真相）。env/headers 只显示键名，值恒 ***；url 剥内嵌
// 凭据；command/args 的 home 路径换 ~（归一化已在 lib 做过，这里是兜底）。
//
// 诚实降级：404（Controller 未提供该端点）/ 401（无凭据）/ 403（无权限）/
// 400/503（非 qwenpaw 运行时或部署形态不支持）→ 一行 info，declared 照常
// 显示，不宣称「无 MCP」；其余错误（5xx/网络）→ 一行 warning + 重试。
//
// 编辑：declared 一路可写（PUT /workers/{name} 只提交 mcpServers，避免整表单
// 覆盖别人刚改的字段）；self-registered 来自 worker 自己的 QwenPaw 注册表，
// 不在 spec 内，永远不会被这次保存改动。刷新按钮只重拉自注册一路。

import type { SelectedMcpServer } from '@/components/dashboard/sections/mcps/mcp-selector';
import type { WorkerMcpResult, WorkerResponse } from '@/lib/agentteams-api';

import { computed, ref, watch } from 'vue';

import McpSelector from '@/components/dashboard/sections/mcps/mcp-selector.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { agentteamsApi, fetchWorkerMcp } from '@/lib/agentteams-api';
import { formatErrorMessage, shortErrorMessage } from '@/lib/api-error';
import {
  mergeWorkerMcpRows,
  workerMcpEndpoint,
  workerMcpTransport,
} from '@/lib/worker-mcp';
import { AlertCircle, Loader2, Pencil, RefreshCw } from '@lucide/vue';

/**
 * MCP 合并视图 + declared 编辑入口（仅 canEdit 时可见）。挂载即拉自注册一路
 * （抽屉折叠卡保证展开才挂载）。
 */
const props = defineProps<{
  canEdit: boolean;
  worker: WorkerResponse;
  workerName: string;
  workerTeam?: string;
}>();

const emit = defineEmits<{
  changed: [];
}>();

const selfReg = ref<null | WorkerMcpResult>(null);
const loading = ref(true);
const loadError = ref('');
const editOpen = ref(false);
const draft = ref<SelectedMcpServer[]>([]);
const saving = ref(false);
const saveError = ref('');

function degradeMessage(reason: string | undefined): string {
  switch (reason) {
    case 'controller_too_old': {
      return '当前 controller 不支持读取 worker 自注册 MCP（需升级 controller）';
    }
    case 'forbidden': {
      return '当前账号无权限读取 worker 自注册 MCP，仅显示 CRD 声明';
    }
    case 'no_token': {
      return '未配置 controller 凭据，暂不能读取 worker 自注册 MCP';
    }
    case 'unsupported': {
      return '当前部署或运行时不支持读取 worker 自注册 MCP，仅显示 CRD 声明';
    }
    default: {
      return `读取 worker 自注册 MCP 失败（${reason || 'unknown'}），仅显示 CRD 声明`;
    }
  }
}

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    selfReg.value = await fetchWorkerMcp(props.workerName);
  } catch (error) {
    loadError.value = shortErrorMessage(error);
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

const rows = computed(() =>
  mergeWorkerMcpRows(props.worker.mcpServers, selfReg.value?.items).map(
    (row) => ({
      row,
      endpoint: workerMcpEndpoint(row),
      transport: workerMcpTransport(row),
      envKeys: row.self?.envKeys ?? [],
      headerKeys: row.self?.headerKeys ?? [],
    }),
  ),
);
const degraded = computed(
  () => selfReg.value !== null && !selfReg.value.available,
);
// 空态只在两路都读成功且真的为空时成立：降级/失败是「读不到」而非「没有」。
const empty = computed(
  () =>
    !loading.value &&
    !loadError.value &&
    !degraded.value &&
    rows.value.length === 0,
);

function openEdit() {
  draft.value = props.worker.mcpServers ?? [];
  saveError.value = '';
  editOpen.value = true;
}

function onEditOpenChange(next: boolean) {
  if (saving.value) return;
  editOpen.value = next;
}

async function handleSave() {
  if (saving.value) return;
  saving.value = true;
  saveError.value = '';
  try {
    // 只提交 mcpServers：PUT /workers 是全字段更新，带整表单会冲掉别人刚
    // 改的 model/env 等字段。
    await agentteamsApi.updateWorker(props.workerName, {
      mcpServers: draft.value,
    });
  } catch (error) {
    // 403/400 的后端 message 原样展示（如控制器 RBAC / 校验失败原因）。
    saveError.value = formatErrorMessage(error);
    saving.value = false;
    return;
  }
  saving.value = false;
  editOpen.value = false;
  emit('changed');
  // declared 由父级 detail 刷新带回；这里先重拉自注册一路，合并视图立即更新。
  void load();
}
</script>

<template>
  <div class="space-y-2 pt-2">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <p class="min-w-0 flex-1 text-xs text-muted-foreground">
        CRD 声明（spec.mcpServers）+ worker 自注册（容器启动时注册进 QwenPaw 的
        MCP）。 env/headers 仅显示键名，值已脱敏。
      </p>
      <div class="flex shrink-0 items-center gap-1">
        <Button
          v-if="props.canEdit"
          variant="outline"
          size="sm"
          class="h-11 px-3 text-sm"
          @click="openEdit"
        >
          <Pencil class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          编辑分配
        </Button>
        <Button
          variant="ghost"
          size="sm"
          class="h-6 shrink-0 px-2 text-xs"
          :disabled="loading"
          @click="load()"
        >
          <RefreshCw
            :class="`mr-1 h-3 w-3 ${loading ? 'animate-spin' : ''}`"
            aria-hidden="true"
          />
          刷新
        </Button>
      </div>
    </div>

    <div
      v-if="degraded && selfReg"
      class="flex items-start gap-2 rounded-md border border-blue-200 bg-blue-50 p-2 text-xs text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200"
    >
      <AlertCircle class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{{ degradeMessage(selfReg.reason) }}</span>
    </div>

    <div
      v-if="loadError"
      class="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <AlertCircle class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span class="min-w-0 flex-1">
        读取 worker 自注册 MCP 失败：{{ loadError }}
      </span>
    </div>

    <p
      v-if="loading && !selfReg"
      class="flex items-center gap-2 text-xs text-muted-foreground"
    >
      <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      自注册 MCP 加载中…
    </p>

    <p v-if="empty" class="text-xs text-muted-foreground">无 MCP server</p>

    <ul v-if="rows.length > 0" class="space-y-1">
      <li
        v-for="item in rows"
        :key="item.row.name"
        class="space-y-1 rounded-md border px-2 py-1.5"
      >
        <div class="flex flex-wrap items-center gap-1.5">
          <span
            class="max-w-full truncate font-mono text-xs font-medium"
            :title="item.row.name"
          >
            {{ item.row.self?.displayName || item.row.name }}
          </span>
          <Badge
            v-if="item.row.declared"
            variant="outline"
            class="h-4 border-blue-500/40 bg-blue-500/10 px-1 text-xs text-blue-700 dark:text-blue-300"
          >
            声明
          </Badge>
          <Badge
            v-if="item.row.self"
            variant="outline"
            class="h-4 border-emerald-500/40 bg-emerald-500/10 px-1 text-xs text-emerald-700 dark:text-emerald-400"
          >
            注册
          </Badge>
          <Badge
            v-if="item.row.self?.enabled === false"
            variant="secondary"
            class="h-4 px-1 text-xs"
          >
            停用
          </Badge>
          <Badge
            v-if="item.transport"
            variant="secondary"
            class="h-4 px-1 font-mono text-xs"
          >
            {{ item.transport }}
          </Badge>
          <span
            class="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground"
            :title="item.endpoint"
          >
            {{ item.endpoint || '（无端点）' }}
          </span>
        </div>
        <p
          v-if="item.envKeys.length > 0"
          class="truncate font-mono text-xs text-muted-foreground"
          title="值已脱敏"
        >
          env: {{ item.envKeys.map((key) => `${key}=***`).join('  ') }}
        </p>
        <p
          v-if="item.headerKeys.length > 0"
          class="truncate font-mono text-xs text-muted-foreground"
          title="值已脱敏"
        >
          headers: {{ item.headerKeys.map((key) => `${key}=***`).join('  ') }}
        </p>
        <p class="text-xs text-muted-foreground">
          {{ item.row.declared ? '可在上方编辑' : '运行时注册，只读' }}
        </p>
      </li>
    </ul>

    <Dialog :open="editOpen" @update:open="onEditOpenChange">
      <DialogContent
        class="max-h-[90vh] max-w-[95vw] overflow-y-auto sm:max-w-[640px]"
      >
        <DialogHeader>
          <DialogTitle>MCP 分配 — {{ props.workerName }}</DialogTitle>
          <DialogDescription class="text-xs">
            只写 Worker 的 spec.mcpServers；self-registered（运行时注册）不在
            spec 内， 不会被动。保存后需 controller reconcile 才会挂到 Worker
            运行时。
            {{ props.workerTeam ? `所属团队：${props.workerTeam}。` : '' }}
          </DialogDescription>
        </DialogHeader>
        <McpSelector v-model:value="draft" />
        <div
          v-if="saveError"
          class="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
        >
          <AlertCircle class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span class="min-w-0 flex-1 break-words">{{ saveError }}</span>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            :disabled="saving"
            @click="editOpen = false"
          >
            取消
          </Button>
          <Button :disabled="saving" @click="handleSave()">
            {{ saving ? '保存中…' : '保存' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
