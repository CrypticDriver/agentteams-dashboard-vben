<script setup lang="ts">
import { onMounted, ref } from 'vue';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { atFetch } from '@/core/request';
import { apiUrl } from '@/lib/api-base';
import { useMatrixStore } from '@/lib/matrix-store';
import logoUrl from '@/shell/assets/agentteams-logo.svg';
import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  Lock,
  LogIn,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Workflow,
} from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    /** The data plane bounced with 401 (`?reason=unauthorized&from=data401`):
     * the login itself succeeded but the Controller/gateway rejected the
     * credential. Show an actionable notice — never retry automatically. */
    dataPlaneRejected?: boolean;
    defaultUsername?: string;
  }>(),
  { dataPlaneRejected: false, defaultUsername: '' },
);

const emit = defineEmits<{ loginSuccess: [] }>();

type MatrixAuth = Parameters<
  ReturnType<typeof useMatrixStore.getState>['setMatrixAuth']
>[0];

interface LoginResponse {
  error?: string;
  matrix?: MatrixAuth;
  success?: boolean;
}

const username = ref(props.defaultUsername);
const password = ref('');
const adminUsername = ref('');
const adminPassword = ref('');
const adminVisible = ref(false);
const tokenOnlyToken = ref('');
const tokenOnlyVisible = ref(false);
const isLoading = ref(false);
const error = ref<null | string>(null);

const passwordInput = ref<InstanceType<typeof Input> | null>(null);

onMounted(() => {
  const installedUsername = new URLSearchParams(window.location.search).get(
    'username',
  );
  if (installedUsername && /^[\w.-]+$/.test(installedUsername)) {
    username.value = installedUsername;
  }
  // 原版密码框带 `autoFocus`。
  passwordInput.value?.focus();
});

async function submitLogin(body: Record<string, string>) {
  isLoading.value = true;
  error.value = null;

  try {
    const res = await atFetch(apiUrl('/api/auth/login'), {
      body: JSON.stringify(body),
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    });
    const data = (await res.json()) as LoginResponse;

    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Login failed');
    }

    // Store Matrix auto-login result if available
    if (data.matrix?.accessToken) {
      useMatrixStore.getState().setMatrixAuth(data.matrix);
    }

    // Small delay to ensure cookie is fully persisted before reload
    setTimeout(() => emit('loginSuccess'), 100);
  } catch (error_: unknown) {
    error.value = error_ instanceof Error ? error_.message : 'Login failed';
  } finally {
    isLoading.value = false;
  }
}

async function handleLogin() {
  if (!username.value || !password.value) return;
  await submitLogin({
    password: password.value,
    username: username.value,
    // Optional L1 administrator verification for the old Controller:
    // sent only when both fields are filled, so the body for ordinary
    // L2/L3 accounts stays exactly {username, password}.
    ...(adminUsername.value && adminPassword.value
      ? {
          adminPassword: adminPassword.value,
          adminUsername: adminUsername.value,
        }
      : {}),
  });
}

// Token-only login: no username/password at all. The Controller admin token
// is admin-grade on its own (single-operator deployments may have neither a
// Console admin nor a Matrix Human account).
async function handleTokenLogin() {
  if (!tokenOnlyToken.value) return;
  await submitLogin({ controllerToken: tokenOnlyToken.value });
}

function openBackendSetup() {
  // 原版 `window.location.assign('/?setup=1')`；转写后登录界面由每个页面里的
  // 鉴权门渲染，没有固定的入口地址，所以留在当前页并带上 `?setup=1`。
  const target = new URL(window.location.href);
  target.searchParams.set('setup', '1');
  window.location.assign(target.toString());
}
</script>

<template>
  <div class="grid min-h-dvh bg-background lg:grid-cols-2">
    <section
      class="hidden flex-col justify-between bg-primary/5 p-12 lg:flex xl:p-16"
    >
      <div class="flex items-center gap-3">
        <img :src="logoUrl" alt="" width="32" height="32" />
        <span class="text-lg font-semibold tracking-tight">AgentTeams</span>
      </div>
      <div class="max-w-lg py-16">
        <p class="mb-5 text-sm font-medium text-primary">
          你的目标，团队一起完成。
        </p>
        <h1
          class="text-4xl font-semibold leading-tight tracking-tight xl:text-5xl"
        >
          从一句话开始，<br />把工作向前推进。
        </h1>
        <p class="mt-6 max-w-md text-sm leading-7 text-muted-foreground">
          与平台助手管理日常运维，与团队助手协同推进项目。对话、执行过程和交付成果，都在同一个工作区。
        </p>
        <div class="mt-12 space-y-5">
          <div class="flex items-center gap-4">
            <ShieldCheck class="size-5 text-primary" />
            <span class="text-sm">平台管理，直接对话</span>
          </div>
          <div class="flex items-center gap-4">
            <Bot class="size-5 text-primary" />
            <span class="text-sm">团队协作，随时跟进</span>
          </div>
          <div class="flex items-center gap-4">
            <Workflow class="size-5 text-primary" />
            <span class="text-sm">从目标到交付，进展清晰可见</span>
          </div>
        </div>
      </div>
      <p class="text-xs text-muted-foreground">
        AgentTeams · Agents work better together.
      </p>
    </section>
    <div class="flex items-center justify-center px-6 py-12 sm:px-12">
      <Card class="w-full max-w-sm border-0 bg-transparent shadow-none">
        <CardHeader class="space-y-1">
          <div class="flex items-center gap-3">
            <div
              class="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center"
            >
              <Lock class="w-5 h-5 text-primary" />
            </div>
            <div>
              <CardTitle class="text-xl font-semibold tracking-tight">
                欢迎回到 AgentTeams
              </CardTitle>
              <p class="mt-1.5 text-sm text-muted-foreground">
                登录你的工作区，继续和 Agent 协作。
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent class="space-y-4">
          <div
            v-if="props.dataPlaneRejected"
            class="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400"
          >
            <AlertCircle class="mt-0.5 w-4 h-4 shrink-0" />
            <span>
              登录凭据被 Controller
              拒绝，请重新登录。若仍无法访问，请联系管理员检查 Human
              权限和后端配置。
            </span>
          </div>
          <div class="space-y-2">
            <Label html-for="higress-username">用户名</Label>
            <Input
              id="higress-username"
              v-model:value="username"
              autocomplete="username"
              placeholder="admin"
              :disabled="isLoading"
              @keydown.enter="handleLogin"
            />
          </div>
          <div class="space-y-2">
            <Label html-for="higress-password">密码</Label>
            <Input
              id="higress-password"
              ref="passwordInput"
              v-model:value="password"
              type="password"
              autocomplete="current-password"
              placeholder="••••••••"
              :disabled="isLoading"
              @keydown.enter="handleLogin"
            />
          </div>
          <div class="space-y-1.5">
            <button
              type="button"
              class="text-xs text-muted-foreground hover:text-foreground transition-colors"
              @click="adminVisible = !adminVisible"
            >
              {{
                adminVisible
                  ? '收起 L1 账号管理员验证'
                  : 'L1 账号管理员验证（旧 Controller 需要）'
              }}
            </button>
            <div v-if="adminVisible" class="space-y-2">
              <Input
                id="admin-username"
                v-model:value="adminUsername"
                placeholder="管理员账号"
                autocomplete="username"
                :disabled="isLoading"
              />
              <Input
                id="admin-password"
                v-model:value="adminPassword"
                type="password"
                placeholder="管理员密码"
                autocomplete="current-password"
                :disabled="isLoading"
                @keydown.enter="handleLogin"
              />
              <p class="text-xs text-muted-foreground">
                旧 Controller 上使用 Matrix 账号登录 L1 时，必须填写这里的
                Console 管理员账号/密码；admin 账号本身不需要重复填写。
              </p>
            </div>
          </div>
          <div class="space-y-1.5">
            <button
              type="button"
              class="text-xs text-muted-foreground hover:text-foreground transition-colors"
              @click="tokenOnlyVisible = !tokenOnlyVisible"
            >
              {{
                tokenOnlyVisible
                  ? '收起 token 直接登录'
                  : '仅用 Controller 管理员 token 登录'
              }}
            </button>
            <div v-if="tokenOnlyVisible" class="space-y-2">
              <Input
                id="controller-token-only"
                v-model:value="tokenOnlyToken"
                type="password"
                placeholder="Controller 管理员 token"
                :disabled="isLoading"
                @keydown.enter="handleTokenLogin"
              />
              <Button
                type="button"
                variant="outline"
                class="w-full h-10 rounded-xl"
                :disabled="isLoading || !tokenOnlyToken"
                @click="handleTokenLogin"
              >
                <template v-if="isLoading">
                  <RefreshCw class="w-4 h-4 mr-2 animate-spin" />
                  登录中...
                </template>
                <template v-else>
                  <ShieldCheck class="w-4 h-4 mr-2" />
                  Token 登录
                </template>
              </Button>
              <p class="text-xs text-muted-foreground">
                没有 Console / Matrix 账号时使用。该 token
                等同于管理员凭据，请勿在公共设备上保存。
              </p>
            </div>
          </div>
          <div
            v-if="error"
            class="flex items-center gap-2 text-destructive text-sm"
          >
            <AlertCircle class="w-4 h-4 shrink-0" />
            <span>{{ error }}</span>
          </div>
          <Button
            class="w-full h-11 rounded-xl"
            :disabled="isLoading || !username || !password"
            @click="handleLogin"
          >
            <template v-if="isLoading">
              <RefreshCw class="w-4 h-4 mr-2 animate-spin" />
              登录中...
            </template>
            <template v-else>
              <LogIn class="w-4 h-4 mr-2" />
              登录工作区
              <ArrowUpRight class="ml-auto size-4" />
            </template>
          </Button>
          <div class="pt-1 text-center">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="text-xs text-muted-foreground h-9"
              @click="openBackendSetup"
            >
              <Settings2 class="w-3.5 h-3.5 mr-1" />
              配置后端地址
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  </div>
</template>
