<script setup lang="ts">
import type { McpServerConfig } from '@/lib/agentteams-api';

import { computed, ref } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
import SectionEmptyState from '@/components/dashboard/section-empty-state.vue';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useDeleteMcpServer, useMcpServers } from '@/hooks/use-agentteams-mcps';
import { useMcpCatalog } from '@/hooks/use-mcp-catalog';
import {
  AlertCircle,
  Edit,
  Plus,
  RefreshCw,
  Search,
  TestTube,
  Trash2,
  Wifi,
} from '@lucide/vue';

import McpOnboardingPanel from './mcp-onboarding-panel.vue';
import McpServerDialog from './mcp-server-dialog.vue';

const search = ref('');
const dialogOpen = ref(false);
const editingServer = ref<McpServerConfig | undefined>();
const deleteTarget = ref<null | string>(null);
const testingServer = ref<null | string>(null);
const testResults = ref<Record<string, { message: string; success: boolean }>>(
  {},
);

const { data, refetch, isRefetching } = useMcpServers();
const servers = computed(() => data.value ?? []);
const deleteMutation = useDeleteMcpServer();
// 「谁接了它」列（上游 #1250 部署目录，Controller 只读）——MinIO 注册表不带
// 接线关系，此目录是权威源。旧 Controller 404 → catalog.off=true → 隐藏列。
const catalog = useMcpCatalog();

function handleRefresh() {
  refetch();
}

const filteredServers = computed(() => {
  const q = search.value.toLowerCase();
  if (!q) return servers.value;
  return servers.value.filter(
    (s) =>
      (s.name || '').toLowerCase().includes(q) ||
      (s.url || '').toLowerCase().includes(q) ||
      (s.description || '').toLowerCase().includes(q),
  );
});

const dialogServer = computed(() =>
  editingServer.value
    ? {
        name: editingServer.value.name,
        url: editingServer.value.url,
        transport: editingServer.value.transport,
        type: editingServer.value.type,
        timeout: editingServer.value.timeout,
        headers: editingServer.value.headers,
        description: editingServer.value.description,
      }
    : undefined,
);

const affectedWorkers = computed(() =>
  deleteTarget.value
    ? (catalog.value.workersByServer.get(deleteTarget.value) ?? [])
        .map((worker) => worker.name)
        .join('、') || '未查询到，请核对 Worker 配置'
    : '',
);

function openCreateDialog() {
  editingServer.value = undefined;
  dialogOpen.value = true;
}

function openEditDialog(server: McpServerConfig) {
  editingServer.value = server;
  dialogOpen.value = true;
}

function onDialogOpenChange(open: boolean) {
  dialogOpen.value = open;
  if (!open) {
    editingServer.value = undefined;
  }
}

function onDialogSuccess() {
  handleRefresh();
  dialogOpen.value = false;
  editingServer.value = undefined;
}

function onDeleteOpenChange(open: boolean) {
  if (!open) deleteTarget.value = null;
}

async function handleDelete() {
  const target = deleteTarget.value;
  if (!target) return;
  await deleteMutation.mutateAsync(target);
  deleteTarget.value = null;
}

async function handleTest(server: McpServerConfig) {
  testingServer.value = server.name;
  try {
    const { agentteamsApi } = await import('@/lib/agentteams-api');
    const result = await agentteamsApi.testMcpServer({
      url: server.url,
      transport: server.transport,
      headers: server.headers,
      timeout: server.timeout,
    });
    testResults.value = {
      ...testResults.value,
      [server.name]: { success: result.success, message: result.message },
    };
  } catch (error) {
    testResults.value = {
      ...testResults.value,
      [server.name]: {
        success: false,
        message:
          error instanceof Error ? error.message || '测试失败' : '测试失败',
      },
    };
  } finally {
    testingServer.value = null;
  }
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-center gap-1.5 text-sm text-muted-foreground">
      <span>登记已接入的 MCP 地址</span>
      <InfoTip label="MCP 登记说明">
        <span class="block">
          这里只登记已有地址，不会在网关创建服务。请先通过 Manager 或 Higress
          接入并授权 Worker，再登记网关地址。
        </span>
        <span class="mt-1 block">
          「已配置 Worker」只表示配置关系；实际可用性请在 Worker
          编辑页验证。修改或删除登记不会同步修改已有 Worker 或撤销网关授权。
        </span>
      </InfoTip>
    </div>
    <McpOnboardingPanel />
    <div class="flex items-center justify-between">
      <div class="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          :disabled="isRefetching"
          @click="handleRefresh"
        >
          <RefreshCw
            :class="`h-4 w-4 mr-1 ${isRefetching ? 'animate-spin' : ''}`"
            aria-hidden="true"
          />
          刷新
        </Button>
      </div>
      <Button @click="openCreateDialog">
        <Plus class="h-4 w-4 mr-1" aria-hidden="true" />
        登记 MCP 地址
      </Button>
    </div>

    <div class="relative">
      <Search
        class="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        v-model:value="search"
        placeholder="搜索 MCP 服务器..."
        class="pl-9"
      />
    </div>

    <Card v-if="filteredServers.length === 0">
      <CardContent class="p-0">
        <SectionEmptyState
          :icon="Wifi"
          :title="
            servers.length === 0
              ? '暂无 MCP 服务器配置'
              : '没有匹配的 MCP 服务器'
          "
          :description="
            servers.length === 0
              ? '登记一条网关上的 MCP 地址，Worker 才能引用它'
              : undefined
          "
          :action="
            servers.length === 0
              ? { label: '登记 MCP 地址', onClick: openCreateDialog }
              : undefined
          "
        />
      </CardContent>
    </Card>
    <div v-else class="space-y-2">
      <Card
        v-for="server in filteredServers"
        :key="server.name"
        class="glass-card"
      >
        <CardContent class="p-4">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-3 min-w-0 flex-1">
              <div
                class="w-10 h-10 rounded-lg bg-muted flex items-center justify-center shrink-0"
                title="已在目录登记；网关接入、授权与可用性需在 Worker 编辑页验证"
              >
                <Wifi
                  class="w-5 h-5 text-muted-foreground"
                  aria-hidden="true"
                />
              </div>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="font-medium text-sm">{{ server.name }}</span>
                  <Badge variant="outline" class="text-xs">
                    {{ server.transport }}
                  </Badge>
                  <Badge v-if="server.type" variant="secondary" class="text-xs">
                    {{ server.type }}
                  </Badge>
                </div>
                <p
                  class="text-xs text-muted-foreground font-mono truncate max-w-[400px]"
                  :title="server.url"
                >
                  {{ server.url }}
                </p>
                <p
                  v-if="server.description"
                  class="text-xs text-muted-foreground mt-0.5 truncate max-w-[400px]"
                >
                  {{ server.description }}
                </p>
                <div
                  v-if="
                    !catalog.off &&
                    (catalog.workersByServer.get(server.name) ?? []).length > 0
                  "
                  class="mt-1.5 flex items-center gap-1.5 flex-wrap"
                >
                  <span class="text-xs text-muted-foreground shrink-0">
                    已配置 Worker（未验证）：
                  </span>
                  <Badge
                    v-for="(w, wi) in catalog.workersByServer.get(
                      server.name,
                    ) ?? []"
                    :key="`${server.name}-w-${w.name}-${w.team ?? ''}-${wi}`"
                    variant="secondary"
                    class="text-xs"
                  >
                    {{ w.name }}{{ w.team ? ` · ${w.team}` : '' }}
                  </Badge>
                </div>
              </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <Button
                variant="ghost"
                size="sm"
                class="h-8 w-8 p-0"
                :disabled="testingServer === server.name"
                title="测试连接"
                @click="handleTest(server)"
              >
                <RefreshCw
                  v-if="testingServer === server.name"
                  class="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
                <TestTube v-else class="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                class="h-8 w-8 p-0"
                title="编辑"
                @click="openEditDialog(server)"
              >
                <Edit class="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                class="h-8 w-8 p-0 text-destructive hover:text-destructive"
                title="删除"
                @click="deleteTarget = server.name"
              >
                <Trash2 class="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
          <div
            v-if="testResults[server.name]"
            :class="`mt-3 text-xs flex items-center gap-1 ${
              testResults[server.name]?.success
                ? 'text-emerald-600'
                : 'text-red-600'
            }`"
          >
            <span v-if="testResults[server.name]?.success">
              连接成功: {{ testResults[server.name]?.message }}
            </span>
            <template v-else>
              <AlertCircle class="h-3 w-3" aria-hidden="true" />
              <span>连接失败: {{ testResults[server.name]?.message }}</span>
            </template>
          </div>
        </CardContent>
      </Card>
    </div>

    <McpServerDialog
      :key="dialogOpen ? (editingServer?.name ?? 'new') : 'closed'"
      :open="dialogOpen"
      :server="dialogServer"
      @update:open="onDialogOpenChange"
      @success="onDialogSuccess"
    />

    <AlertDialog :open="!!deleteTarget" @update:open="onDeleteOpenChange">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确认删除</AlertDialogTitle>
          <AlertDialogDescription>
            仅删除目录登记，不撤销网关授权，也不修改 Worker 配置。受影响
            Worker：{{ affectedWorkers }}。 确定要删除 MCP 服务器"{{
              deleteTarget
            }}"吗？此操作不可撤销。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction
            class="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            @click="handleDelete"
          >
            删除
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
