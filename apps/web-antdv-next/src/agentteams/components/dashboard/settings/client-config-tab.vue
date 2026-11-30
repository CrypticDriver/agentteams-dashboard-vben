<script setup lang="ts">
import { ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { atFetch } from '@/core/request';
import { entryUrl } from '@/core/session';
import { apiUrl } from '@/lib/api-base';
import {
  loadClientConfig,
  updateClientConfig,
  validateClientAddress,
} from '@/lib/client-config-store';
import { useMatrixStore } from '@/lib/matrix-store';
import {
  AlertCircle,
  CheckCircle2,
  LogOut,
  Save,
  ShieldAlert,
} from '@lucide/vue';

/**
 * F7 "客户端" settings tab — visible only in stateless deployments
 * (DASHBOARD_STATELESS=1; the dialog probes /api/agentteams/mode).
 *
 * Holds the browser-side credential surface: the Matrix account (from the
 * persisted matrix-store, plugin config.json 1:1) with the S4
 * "revoke this device" action, and the at_cfg address lists (Matrix
 * homeservers / Controller URLs / optional L1 controller token / SGLang).
 *
 * No test/validate button: the browser cannot probe the backends directly
 * (CORS) and the server refuses ad-hoc SSRF — the login flow and the first
 * data call are the natural validation, with actionable errors.
 */

const SPLIT = (text: string): string[] =>
  text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

const matrix = useMatrixStore();
// Hydrate the form from localStorage synchronously in setup (no empty→value
// flash; the tab remounts on every settings-dialog open, so the initial read
// is always fresh).
const initial = loadClientConfig();
const matrixUrls = ref(initial?.matrix_homeservers.join('\n') ?? '');
const controllerUrls = ref(initial?.controller_urls.join('\n') ?? '');
const controllerToken = ref(initial?.controller_token ?? '');
const sglangEnabled = ref(initial?.sglang.enabled ?? false);
const sglangUrls = ref(initial?.sglang.urls.join('\n') ?? '');
const saved = ref(false);
const error = ref<null | string>(null);
const revoking = ref(false);
const revokeError = ref<null | string>(null);

function handleSave() {
  error.value = null;
  saved.value = false;
  const mUrls = SPLIT(matrixUrls.value);
  const cUrls = SPLIT(controllerUrls.value);
  const sUrls = sglangEnabled.value ? SPLIT(sglangUrls.value) : [];
  for (const url of mUrls) {
    const err = validateClientAddress(url, 'matrix');
    if (err) {
      error.value = `Matrix 地址 ${url}：${err}`;
      return;
    }
  }
  for (const url of [...cUrls, ...sUrls]) {
    const err = validateClientAddress(url, 'controller');
    if (err) {
      error.value = `地址 ${url}：${err}`;
      return;
    }
  }
  updateClientConfig({
    matrix_homeservers: mUrls,
    controller_urls: cUrls,
    controller_token: controllerToken.value.trim(),
    sglang: { enabled: sglangEnabled.value, urls: sUrls },
  });
  saved.value = true;
}

async function handleRevokeDevice() {
  const current = matrix.value;
  if (!current.deviceId) {
    revokeError.value =
      '当前登录会话没有 device_id（旧会话），请重新登录后再撤销';
    return;
  }
  if (
    // oxlint-disable-next-line no-alert -- 原版就是浏览器原生确认框
    !window.confirm(
      '确定撤销此设备？撤销后本浏览器的登录立即失效，需要重新登录。',
    )
  ) {
    return;
  }
  revoking.value = true;
  revokeError.value = null;
  try {
    const res = await atFetch(apiUrl('/api/matrix/delete-devices'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${current.accessToken}`,
      },
      body: JSON.stringify({
        homeserver: current.homeserver,
        deviceId: current.deviceId,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      throw new Error(data.error || `撤销失败 (HTTP ${res.status})`);
    }
    // Token is dead server-side now — wipe the browser credential (the
    // canonical clear also invalidates in-flight /sync loops) and go back
    // to the entry page (stateless login)。原版回到 `/`；嵌入宿主后登录界面由
    // 当前页的鉴权门渲染，所以回到当前地址（与 `@/core/session` 的退出登录一致）。
    current.logout();
    window.location.replace(entryUrl());
  } catch (error_: unknown) {
    revokeError.value = error_ instanceof Error ? error_.message : '撤销失败';
  } finally {
    revoking.value = false;
  }
}
</script>

<template>
  <div class="space-y-6">
    <!-- ── Matrix account (persisted, plugin config.json 1:1) ───────── -->
    <section class="space-y-2">
      <h3 class="text-sm font-medium">Matrix 账号（本浏览器凭据）</h3>
      <div
        v-if="matrix.isLoggedIn && matrix.userId"
        class="space-y-3 rounded-md border p-3"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="space-y-1">
            <div class="text-sm font-mono">{{ matrix.userId }}</div>
            <div class="text-xs text-muted-foreground">
              服务器：{{ matrix.homeserver || '—'
              }}{{ matrix.deviceId ? ` · 设备：${matrix.deviceId}` : '' }}
            </div>
          </div>
          <Badge variant="outline" class="shrink-0">已登录</Badge>
        </div>
        <div class="flex items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            :disabled="revoking || !matrix.deviceId"
            class="text-destructive hover:text-destructive"
            @click="handleRevokeDevice"
          >
            <LogOut class="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
            {{ revoking ? '撤销中…' : '撤销此设备（退出登录）' }}
          </Button>
        </div>
        <div
          v-if="revokeError"
          class="flex items-center gap-2 text-destructive text-xs"
        >
          <ShieldAlert class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{{ revokeError }}</span>
        </div>
      </div>
      <p v-else class="text-xs text-muted-foreground">
        未登录。回到登录页使用无状态登录建立本浏览器凭据。
      </p>
    </section>

    <!-- ── Address lists (at_cfg) ────────────────────────────────────── -->
    <section class="space-y-3">
      <h3 class="text-sm font-medium">服务地址（at_cfg，每行一个）</h3>
      <div class="space-y-1">
        <Label for="cfg-matrix-urls">
          Matrix 服务器地址（登录 failover 顺序 + 身份探针首选）
        </Label>
        <textarea
          id="cfg-matrix-urls"
          v-model="matrixUrls"
          rows="2"
          class="w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
          placeholder="http://<集群IP>:6867"
        ></textarea>
      </div>
      <div class="space-y-1">
        <Label for="cfg-controller-urls">
          Controller 地址（记录用·插件兼容字段——本部署数据面实际使用服务端部署
          env 配置的 Controller 地址，改这里不影响当前数据面）
        </Label>
        <textarea
          id="cfg-controller-urls"
          v-model="controllerUrls"
          rows="2"
          class="w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
          placeholder="http://<集群IP>:8090"
        ></textarea>
      </div>
      <div class="space-y-1">
        <Label for="cfg-controller-token">
          Controller 管理员 token（可选）
        </Label>
        <Input
          id="cfg-controller-token"
          v-model:value="controllerToken"
          type="password"
          placeholder="留空 = 按 Matrix 账号权限；填写 = L1 全量视图"
        />
        <p class="text-xs text-muted-foreground">
          保存后数据面请求立即携带该 token（每请求读取
          localStorage）；身份级别由服务端按 token 重新解析（缓存 5 分钟）。
        </p>
      </div>
      <div class="space-y-1">
        <label class="flex items-center gap-2 text-sm">
          <input
            v-model="sglangEnabled"
            type="checkbox"
            class="rounded border-input"
          />
          SGLang 地址（记录用·插件兼容字段——dashboard 负载监控走服务端探针）
        </label>
        <textarea
          v-if="sglangEnabled"
          v-model="sglangUrls"
          rows="2"
          class="w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
          placeholder="http://<GPU节点IP>:30000（每行一个）"
        ></textarea>
      </div>
      <div
        v-if="error"
        class="flex items-center gap-2 text-destructive text-xs"
      >
        <AlertCircle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{{ error }}</span>
      </div>
      <Button size="sm" @click="handleSave">
        <Save class="w-4 h-4 mr-1.5" aria-hidden="true" />
        保存地址配置
      </Button>
      <div
        v-if="saved"
        class="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-xs"
      >
        <CheckCircle2 class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>已保存（数据面请求立即生效）</span>
      </div>
    </section>
  </div>
</template>
