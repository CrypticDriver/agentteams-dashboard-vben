<script setup lang="ts">
import { computed, defineAsyncComponent, h, onMounted, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { atFetch } from '@/core/request';
import { useInfrastructure } from '@/hooks/use-agentteams-infrastructure';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { apiUrl } from '@/lib/api-base';
import {
  Clock,
  Cpu,
  Eye,
  EyeOff,
  History,
  Loader2,
  Palette,
  Puzzle,
  RotateCcw,
  Server,
  Sparkles,
  Wifi,
  WifiOff,
} from '@lucide/vue';

import BackendTab from './settings/backend-tab.vue';
import ClientConfigTab from './settings/client-config-tab.vue';
import { navigateFromSettings } from './settings/management-tab';
import ManagementTab from './settings/management-tab.vue';
import PluginsTab from './settings/plugins-tab.vue';
import SpeechSettings from './settings/speech-settings.vue';
import ThemeTab from './settings/theme-tab.vue';
import UpdateTab from './settings/update-tab.vue';

// 原版 `lazy(() => import(…))` + `<Suspense fallback>`：加载期间显示同一句占位。
const PluginGallery = defineAsyncComponent({
  loader: () => import('./sections/plugins/plugin-gallery.vue'),
  loadingComponent: () =>
    h('p', { class: 'text-sm text-muted-foreground' }, '加载插件…'),
  delay: 0,
  suspensible: false,
});

// Empty default means "use the server-side AGENTTEAMS_CONTROLLER_URL" so the same
// image works in embedded (localhost) and Kubernetes (in-cluster) modes.
// 原版前面还有一层 `typeof process !== 'undefined' &&`。这里不能留：构建时只替换
// 完整的 `process.env.NEXT_PUBLIC_*` 成员表达式（见 `@/core/env`），浏览器里没有
// `process`，留着那层判断会让配置的缺省地址（`VITE_AT_CONTROLLER_URL`）永远读不到。
const DEFAULT_URL = process.env.NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL || '';

interface TestResult {
  error: null | string;
  latency: null | number;
  success: boolean;
  timestamp: number;
}

const state = useAgentTeamsStore();
const controllerUrl = computed(() => state.value.controllerUrl);
const isConnected = computed(() => state.value.isConnected);
const isChecking = computed(() => state.value.isChecking);
const connectionError = computed(() => state.value.connectionError);
const settingsOpen = computed(() => state.value.settingsOpen);
const autoReconnect = computed(() => state.value.autoReconnect);
const reconnectInterval = computed(() => state.value.reconnectInterval);
const connectionLatency = computed(() => state.value.connectionLatency);
const lastConnectedAt = computed(() => state.value.lastConnectedAt);
const connectionHistory = computed(() => state.value.connectionHistory);
const taskBoardVisible = computed(() => state.value.taskBoardVisible);
const userLevel = computed(() => state.value.userLevel);

const {
  closeSettings,
  setAutoReconnect,
  setControllerUrl,
  setReconnectInterval,
  setTaskBoardVisible,
} = useAgentTeamsStore.getState();

// F1b: backend address config (settings tab + the per-request controllerUrl
// override in the connection test) is an L1 (level 3) capability. Non-admins
// always hit the deployment-configured controller — the server enforces the
// same rule in proxy-helper.getControllerUrl (the UI gate is cosmetic only).
const isL1 = computed(() => userLevel.value >= 3);

const { data: infrastructure } = useInfrastructure();

const tempUrl = ref(controllerUrl.value);
// F7: the "客户端" tab only exists in stateless deployments (the browser
// credential surface — at_cfg + the Matrix account + device revoke). The
// probe is the public mode endpoint (no session needed).
const isStateless = ref(false);
onMounted(() => {
  atFetch(apiUrl('/api/agentteams/mode'), { credentials: 'same-origin' })
    .then((res) => res.json().catch(() => null))
    .then((data) => {
      isStateless.value = data?.authMode === 'stateless';
    })
    .catch(() => {
      isStateless.value = false;
    });
});
const testResult = ref<null | TestResult>(null);
const isTesting = ref(false);

const homeserverUrl = computed(
  () => infrastructure.value?.matrix?.homeserver || null,
);

function handleOpen(open: boolean) {
  if (open) {
    tempUrl.value = controllerUrl.value;
    testResult.value = null;
  } else {
    closeSettings();
  }
}

function handleSave() {
  setControllerUrl(tempUrl.value);
  closeSettings();
}

// Test connection against tempUrl WITHOUT saving to global state
async function handleTest() {
  isTesting.value = true;
  testResult.value = null;
  const start = performance.now();
  try {
    // Non-admins test the server-configured controller only (their override
    // would be dropped by the server anyway — see proxy-helper.getControllerUrl).
    const testPath =
      isL1.value && tempUrl.value.trim()
        ? `/api/agentteams/healthz/?controllerUrl=${encodeURIComponent(tempUrl.value)}`
        : '/api/agentteams/healthz/';
    const res = await atFetch(apiUrl(testPath));
    const latency = Math.round(performance.now() - start);
    if (res.ok) {
      const text = await res.text();
      testResult.value =
        text.trim() === 'ok'
          ? { success: true, latency, error: null, timestamp: Date.now() }
          : {
              success: false,
              latency,
              error: '响应异常',
              timestamp: Date.now(),
            };
    } else {
      testResult.value = {
        success: false,
        latency,
        error: `HTTP ${res.status}`,
        timestamp: Date.now(),
      };
    }
  } catch (error) {
    const latency = Math.round(performance.now() - start);
    const message = error instanceof Error ? error.message : '连接失败';
    testResult.value = {
      success: false,
      latency,
      error: message,
      timestamp: Date.now(),
    };
  } finally {
    isTesting.value = false;
  }
}

function handleReset() {
  tempUrl.value = DEFAULT_URL;
  testResult.value = null;
}

function onControllerUrlInput(value: string) {
  tempUrl.value = value;
  testResult.value = null;
}

function onReconnectIntervalInput(value: string) {
  const secs = Number.parseInt(value, 10);
  if (!Number.isNaN(secs) && secs >= 5) {
    setReconnectInterval(secs * 1000);
  }
}

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('zh-CN');
}
</script>

<template>
  <Dialog :open="settingsOpen" @update:open="handleOpen">
    <DialogContent class="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>设置</DialogTitle>
      </DialogHeader>

      <Tabs default-value="management" class="w-full">
        <TabsList
          class="h-auto w-full flex-wrap justify-start gap-1 [&_[data-slot=tabs-trigger]]:h-9"
        >
          <TabsTrigger value="management">管理</TabsTrigger>
          <TabsTrigger value="connection">连接</TabsTrigger>
          <TabsTrigger v-if="isStateless" value="client">
            <Cpu class="w-3.5 h-3.5 mr-1" aria-hidden="true" />
            客户端
          </TabsTrigger>
          <TabsTrigger value="backends">
            <Server class="w-3.5 h-3.5 mr-1" aria-hidden="true" />
            后端
          </TabsTrigger>
          <TabsTrigger value="theme">
            <Palette class="w-3.5 h-3.5 mr-1" aria-hidden="true" />
            外观
          </TabsTrigger>
          <TabsTrigger value="beta">
            <Sparkles class="w-3.5 h-3.5 mr-1" aria-hidden="true" />
            Beta功能
          </TabsTrigger>
          <TabsTrigger value="plugins">
            <Puzzle class="w-3.5 h-3.5 mr-1" aria-hidden="true" />
            插件
          </TabsTrigger>
          <TabsTrigger value="updates">
            <History class="w-3.5 h-3.5 mr-1" aria-hidden="true" />
            更新
          </TabsTrigger>
        </TabsList>

        <TabsContent value="management" class="py-4">
          <ManagementTab />
        </TabsContent>

        <TabsContent value="updates" class="py-4">
          <UpdateTab />
        </TabsContent>

        <TabsContent v-if="isStateless" value="client" class="py-4">
          <ClientConfigTab />
        </TabsContent>

        <TabsContent value="connection" class="space-y-5 py-4">
          <!-- Controller URL — L1 only (F1b): the per-request ?controllerUrl=
               override is ignored server-side for non-admin sessions, so the
               field is hidden for them instead of silently mis-tested. -->
          <div v-if="isL1" class="space-y-2">
            <Label html-for="controller-url">Controller 地址</Label>
            <div class="flex gap-2">
              <Input
                id="controller-url"
                :value="tempUrl"
                placeholder="留空以使用服务端配置 (AGENTTEAMS_CONTROLLER_URL)"
                class="flex-1"
                @update:value="onControllerUrlInput"
              />
              <Button
                variant="outline"
                size="icon"
                title="重置为默认"
                @click="handleReset"
              >
                <RotateCcw class="w-4 h-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
          <p v-else class="text-xs text-muted-foreground">
            后端地址由管理员（L1）在「后端」页统一配置；当前身份不支持按请求覆盖
            Controller 地址。
          </p>

          <!-- Connection Status -->
          <div class="flex items-center gap-2">
            <span class="text-sm text-muted-foreground">连接状态：</span>
            <Badge v-if="isConnected" variant="default" class="gap-1">
              <Wifi class="w-3 h-3" aria-hidden="true" />
              已连接
            </Badge>
            <Badge v-else variant="destructive" class="gap-1">
              <WifiOff class="w-3 h-3" aria-hidden="true" />
              未连接
            </Badge>
            <Loader2
              v-if="isChecking"
              class="w-4 h-4 animate-spin text-muted-foreground"
              aria-hidden="true"
            />
          </div>

          <p v-if="connectionError" class="text-sm text-destructive">
            {{ connectionError }}
          </p>

          <!-- Connection Latency -->
          <div
            v-if="isConnected && connectionLatency !== null"
            class="flex items-center gap-2"
          >
            <span class="text-sm text-muted-foreground">连接延迟：</span>
            <Badge variant="outline" class="text-xs">
              {{ connectionLatency }}ms
            </Badge>
          </div>

          <!-- Last Connected At -->
          <div v-if="lastConnectedAt" class="flex items-center gap-2">
            <Clock
              class="w-3.5 h-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <span class="text-xs text-muted-foreground">
              上次连接: {{ formatTime(lastConnectedAt) }}
            </span>
          </div>

          <!-- Matrix Homeserver URL -->
          <div class="space-y-2">
            <Label class="flex items-center gap-2">
              <Server class="w-3.5 h-3.5" aria-hidden="true" />
              Matrix Homeserver
            </Label>
            <Input
              v-if="homeserverUrl"
              :value="homeserverUrl"
              readonly
              class="bg-muted text-muted-foreground"
            />
            <p v-else class="text-xs text-muted-foreground">
              {{
                isConnected
                  ? '未从基础设施 API 获取到 Homeserver 地址'
                  : '连接 Controller 后自动获取'
              }}
            </p>
          </div>

          <!-- Auto Reconnect -->
          <div class="flex items-center justify-between">
            <div>
              <Label>自动重连</Label>
              <p class="text-xs text-muted-foreground">
                断开连接时自动尝试重连（全局生效）
              </p>
            </div>
            <Switch
              :checked="autoReconnect"
              @update:checked="setAutoReconnect"
            />
          </div>

          <!-- Reconnect Interval -->
          <div v-if="autoReconnect" class="space-y-2 pl-1">
            <Label class="text-xs text-muted-foreground">重连间隔 (秒)</Label>
            <Input
              type="number"
              :min="5"
              :max="120"
              :value="Math.round(reconnectInterval / 1000)"
              class="w-24"
              @update:value="onReconnectIntervalInput"
            />
          </div>

          <!-- Connection History -->
          <div v-if="connectionHistory.length > 0" class="space-y-2">
            <div class="flex items-center gap-2">
              <History
                class="w-3.5 h-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <Label class="text-sm">连接历史</Label>
            </div>
            <div class="space-y-1.5 max-h-48 overflow-y-auto">
              <div
                v-for="(attempt, i) in connectionHistory"
                :key="i"
                class="flex items-center gap-2 text-xs p-2 rounded-lg bg-muted/50"
              >
                <span
                  :class="`w-2 h-2 rounded-full shrink-0 ${
                    attempt.success ? 'bg-emerald-500' : 'bg-red-500'
                  }`"
                ></span>
                <span class="text-muted-foreground shrink-0">
                  {{ formatTime(attempt.timestamp) }}
                </span>
                <span class="truncate flex-1">{{ attempt.url }}</span>
                <Badge
                  v-if="attempt.latency !== null"
                  variant="outline"
                  class="text-xs shrink-0"
                >
                  {{ attempt.latency }}ms
                </Badge>
                <span
                  v-if="attempt.error"
                  class="text-destructive truncate shrink-0"
                >
                  {{ attempt.error }}
                </span>
              </div>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="beta" class="space-y-4 py-4">
          <!-- Task board visibility -->
          <div class="flex items-center justify-between">
            <div class="space-y-0.5">
              <Label class="flex items-center gap-2">
                <Eye
                  v-if="taskBoardVisible"
                  class="w-3.5 h-3.5"
                  aria-hidden="true"
                />
                <EyeOff
                  v-else
                  class="w-3.5 h-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
                任务看板
              </Label>
              <p class="text-xs text-muted-foreground">
                关闭后工作台的任务与产物分类会隐藏，原有直接链接仍然可用
              </p>
            </div>
            <Switch
              :checked="taskBoardVisible"
              @update:checked="setTaskBoardVisible"
            />
          </div>
        </TabsContent>

        <TabsContent value="backends" class="space-y-6 py-4">
          <BackendTab />
          <SpeechSettings :can-manage="isL1" />
        </TabsContent>

        <TabsContent value="theme" class="py-4">
          <ThemeTab />
        </TabsContent>

        <TabsContent value="plugins" class="py-4">
          <div class="space-y-6">
            <PluginGallery @navigate="navigateFromSettings" />
            <PluginsTab />
          </div>
        </TabsContent>
      </Tabs>

      <!-- Test Result -->
      <div v-if="testResult" class="rounded-lg border p-3 space-y-1">
        <div class="flex items-center gap-2">
          <Badge v-if="testResult.success" variant="default" class="gap-1">
            <Wifi class="w-3 h-3" aria-hidden="true" />
            测试成功
          </Badge>
          <Badge v-else variant="destructive" class="gap-1">
            <WifiOff class="w-3 h-3" aria-hidden="true" />
            测试失败
          </Badge>
          <Badge
            v-if="testResult.latency !== null"
            variant="outline"
            class="text-xs"
          >
            {{ testResult.latency }}ms
          </Badge>
        </div>
        <p v-if="testResult.error" class="text-xs text-destructive">
          {{ testResult.error }}
        </p>
        <p class="text-xs text-muted-foreground">
          测试地址: {{ tempUrl }} · {{ formatTime(testResult.timestamp) }}
        </p>
      </div>

      <DialogFooter class="gap-2">
        <Button variant="outline" :disabled="isTesting" @click="handleTest">
          <Loader2
            v-if="isTesting"
            class="w-4 h-4 mr-1 animate-spin"
            aria-hidden="true"
          />
          <Wifi v-else class="w-4 h-4 mr-1" aria-hidden="true" />
          测试连接
        </Button>
        <Button @click="handleSave">保存</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
