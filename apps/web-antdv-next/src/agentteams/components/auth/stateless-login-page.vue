<script setup lang="ts">
import { ref } from 'vue';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { atFetch } from '@/core/request';
import { apiUrl } from '@/lib/api-base';
import {
  loadClientConfig,
  saveClientConfig,
  validateClientAddress,
} from '@/lib/client-config-store';
import { useMatrixStore } from '@/lib/matrix-store';
import { AlertCircle, KeyRound, LogIn, RefreshCw, Server } from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    /** Server-side Matrix homeserver candidates (from /mode, stateless
     *  deployments only) — prefills the address on first-time login so the
     *  user does not have to type a deploy constant. Stored config wins. */
    defaultHomeservers?: readonly string[];
    detail?: string;
    /** `?reason=unauthorized&from=data401`: the login was fine but the data
     *  plane rejected the credential — show the actionable cause, not "expired". */
    fromData401?: boolean;
    /** 'unauthorized' = stored credential expired/revoked (401 bounce);
     * 'invalid' = credential rejected by the controller (re-login). */
    reason?: 'invalid' | 'unauthorized' | null;
  }>(),
  {
    defaultHomeservers: undefined,
    detail: undefined,
    fromData401: false,
    reason: undefined,
  },
);

const emit = defineEmits<{ loginSuccess: [] }>();

interface LoginOutcome {
  accessToken?: string;
  definitive?: boolean;
  deviceId?: string;
  homeserver?: string;
  message: string;
  ok: boolean;
  userId?: string;
}

interface StaticLoginResponse {
  access_token?: string;
  device_id?: string;
  error?: string;
  user_id?: string;
}

/**
 * Walk the configured Matrix homeservers with the plugin's failover
 * semantics: an AUTH error (401/403) is definitive — stop and surface it;
 * a network failure (502/unreachable) walks to the next address.
 */
async function loginWithFailover(
  homeservers: string[],
  loginUsername: string,
  loginPassword: string,
): Promise<LoginOutcome> {
  let lastNetworkError = '所有 Matrix 地址不可达';
  for (const homeserver of homeservers) {
    try {
      const res = await atFetch(apiUrl('/api/matrix/static-login'), {
        body: JSON.stringify({
          homeserver,
          username: loginUsername,
          password: loginPassword,
          device_name: 'dashboard',
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      });
      const data = (await res.json().catch(() => ({}))) as StaticLoginResponse;
      if (res.ok) {
        return {
          accessToken: data.access_token,
          deviceId: data.device_id,
          homeserver,
          message: 'ok',
          ok: true,
          userId: data.user_id,
        };
      }
      // 502 = the dashboard could not reach this homeserver (network
      // failure) — walk to the next configured address (plugin parity).
      if (res.status === 502) {
        lastNetworkError = `${homeserver} 不可达（${data.error || '网络错误'}）`;
        continue;
      }
      // Any other status is an auth/validation answer from (in front of)
      // the homeserver — definitive, do not walk.
      return {
        definitive: true,
        message: data.error || `登录失败 (HTTP ${res.status})`,
        ok: false,
      };
    } catch {
      lastNetworkError = `${homeserver} 不可达`;
      continue;
    }
  }
  return { message: lastNetworkError, ok: false };
}

const stored = typeof window === 'undefined' ? null : loadClientConfig();

function initialHomeserverText(): string {
  if (stored?.matrix_homeservers.length) {
    return stored.matrix_homeservers.join('\n');
  }
  return props.defaultHomeservers?.length
    ? props.defaultHomeservers.join('\n')
    : '';
}

// First-time login: prefill from the deployment's server-side address
// list (a deploy constant — §11.10); an existing stored config always
// wins. With no stored config and no server candidates the section
// stays open so the user must fill the addresses.
const homeserverText = ref(initialHomeserverText());
const controllerText = ref(stored?.controller_urls.join('\n') ?? '');
const controllerToken = ref(stored?.controller_token ?? '');
const addressOpen = ref(
  !stored?.matrix_homeservers.length && !props.defaultHomeservers?.length,
);
const username = ref('');
const password = ref('');
const isLoading = ref(false);
const error = ref<null | string>(null);

function splitLines(text: string): string[] {
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function handleLogin() {
  if (!username.value || !password.value) return;
  error.value = null;

  const matrixHomeservers = splitLines(homeserverText.value);
  if (matrixHomeservers.length === 0) {
    error.value = '请先填写 Matrix 服务器地址';
    return;
  }
  const controllerUrls = splitLines(controllerText.value);
  for (const url of [...matrixHomeservers, ...controllerUrls]) {
    const err = validateClientAddress(
      url,
      matrixHomeservers.includes(url) ? 'matrix' : 'controller',
    );
    if (err) {
      error.value = `${url}：${err}`;
      return;
    }
  }

  isLoading.value = true;
  try {
    // Persist the address config (1:1 with the plugin's config.json shape).
    saveClientConfig({
      matrix_homeservers: matrixHomeservers,
      controller_urls: controllerUrls,
      controller_token: controllerToken.value.trim(),
      sglang: stored?.sglang ?? { enabled: false, urls: [] },
    });

    const outcome = await loginWithFailover(
      matrixHomeservers,
      username.value,
      password.value,
    );
    if (!outcome.ok) {
      error.value = outcome.message;
      return;
    }
    if (!outcome.accessToken || !outcome.userId) {
      error.value = '登录响应缺少凭据字段';
      return;
    }
    useMatrixStore.getState().setMatrixAuth({
      homeserver: outcome.homeserver ?? matrixHomeservers[0] ?? '',
      accessToken: outcome.accessToken,
      userId: outcome.userId,
      deviceId: outcome.deviceId ?? '',
    });
    setTimeout(() => emit('loginSuccess'), 100);
  } catch (error_: unknown) {
    error.value = error_ instanceof Error ? error_.message : '登录失败';
  } finally {
    isLoading.value = false;
  }
}

const TEXTAREA_CLASS =
  'w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50';
</script>

<template>
  <div class="min-h-screen flex items-center justify-center bg-background p-4">
    <Card class="w-full max-w-md">
      <CardHeader class="space-y-1">
        <div class="flex items-center gap-3">
          <div
            class="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center"
          >
            <KeyRound class="w-5 h-5 text-primary" />
          </div>
          <div>
            <CardTitle class="text-lg">
              AgentTeams Dashboard · 无状态模式
            </CardTitle>
            <p class="text-xs text-muted-foreground">
              凭据保存在本浏览器（localStorage），服务端零存储
            </p>
          </div>
        </div>
      </CardHeader>
      <CardContent class="space-y-4">
        <div
          v-if="props.reason === 'unauthorized'"
          class="flex items-start gap-2 text-amber-600 dark:text-amber-400 text-sm"
        >
          <AlertCircle class="w-4 h-4 shrink-0" />
          <span>
            {{
              props.fromData401
                ? '登录成功但数据面凭据被拒绝：请检查 Controller 服务账号 token / 网关认证，或使用 Controller token 登录'
                : '登录已过期或设备被撤销，请重新登录'
            }}
          </span>
        </div>
        <div
          v-if="props.reason === 'invalid'"
          class="flex items-center gap-2 text-destructive text-sm"
        >
          <AlertCircle class="w-4 h-4 shrink-0" />
          <span>{{ props.detail || '凭据无效或已失效，请重新登录' }}</span>
        </div>

        <div class="space-y-1.5">
          <button
            type="button"
            class="text-xs text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1"
            @click="addressOpen = !addressOpen"
          >
            <Server class="w-3.5 h-3.5" />
            {{ addressOpen ? '收起服务地址配置 ▲' : '服务地址配置 ▼' }}
          </button>
          <div v-if="addressOpen" class="space-y-2">
            <div class="space-y-1">
              <Label html-for="sl-matrix-urls">
                Matrix 服务器地址（每行一个，按顺序 failover）
              </Label>
              <textarea
                id="sl-matrix-urls"
                v-model="homeserverText"
                rows="2"
                placeholder="http://<集群IP>:6867"
                :disabled="isLoading"
                :class="TEXTAREA_CLASS"
              ></textarea>
            </div>
            <div class="space-y-1">
              <Label html-for="sl-controller-urls">
                Controller 地址（记录用·插件兼容——数据面走服务端部署配置）
              </Label>
              <textarea
                id="sl-controller-urls"
                v-model="controllerText"
                rows="2"
                placeholder="http://<集群IP>:8090"
                :disabled="isLoading"
                :class="TEXTAREA_CLASS"
              ></textarea>
            </div>
            <div class="space-y-1">
              <Label html-for="sl-controller-token">
                Controller 管理员 token（可选）
              </Label>
              <Input
                id="sl-controller-token"
                v-model:value="controllerToken"
                type="password"
                placeholder="留空 = 按 Matrix 账号权限（L2/L3）；填写 = L1 全量视图"
                :disabled="isLoading"
              />
            </div>
          </div>
        </div>

        <div class="space-y-2">
          <Label html-for="sl-username">用户名</Label>
          <Input
            id="sl-username"
            v-model:value="username"
            placeholder="l1 / l2 / l3"
            :disabled="isLoading"
            @keydown.enter="handleLogin"
          />
        </div>
        <div class="space-y-2">
          <Label html-for="sl-password">密码</Label>
          <Input
            id="sl-password"
            v-model:value="password"
            type="password"
            placeholder="••••••••"
            :disabled="isLoading"
            @keydown.enter="handleLogin"
          />
        </div>

        <div
          v-if="error"
          class="flex items-center gap-2 text-destructive text-sm"
        >
          <AlertCircle class="w-4 h-4 shrink-0" />
          <span>{{ error }}</span>
        </div>
        <Button
          class="w-full"
          :disabled="isLoading || !username || !password"
          @click="handleLogin"
        >
          <template v-if="isLoading">
            <RefreshCw class="w-4 h-4 mr-2 animate-spin" />
            登录中（逐个地址尝试）...
          </template>
          <template v-else>
            <LogIn class="w-4 h-4 mr-2" />
            登录
          </template>
        </Button>
      </CardContent>
    </Card>
  </div>
</template>
