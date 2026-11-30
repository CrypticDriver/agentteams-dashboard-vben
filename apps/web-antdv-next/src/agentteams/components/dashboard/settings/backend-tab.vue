<script setup lang="ts">
import type { BackendName } from '@/lib/backend-names';

// Settings > 后端 tab (F1b + F1c + F1d): the server-side backend address config.
//
// Plugin parity (F1c, decided 9/9 — deployment model is one instance per
// user, no shared instances): ANY logged-in user (L1 or L2) can view, test
// and SAVE the backend config — exactly like the plugin's config page, which
// is open to whoever uses the host. There is no owner token for saving; the
// first-launch token only gates the PRE-LOGIN setup page (the dashboard's
// install-method difference). SSRF surface of user-supplied addresses stays
// pinned server-side by DASHBOARD_ALLOWED_HOSTS.
//
// - GET /api/agentteams/setup/backends → entries (per-slot address + auth,
//   secrets redacted to '***') + effective (working cache) for the "在生效"
//   badge. `entries` is the authoritative shape; the legacy string-only
//   `config` projection is only a fallback for an older server.
// - Per-slot auth (plugin config_entries.AuthEntry parity): a slot is either
//   the service's own auth (plain URL) or a gateway credential — Basic
//   (public gateway door) / Bearer (API-key door). The saved secret comes
//   back as '***'; leaving the field blank keeps the stored secret, and
//   switching back to 服务自身认证 sends a plain URL (clears it). A slot is
//   NEVER downgraded from {url, auth} to a bare URL string while a
//   credential is selected — that was the F1d defect (saved Basic/Bearer
//   dropped on every save).
// - Per-backend "测试" → POST .../backends/test with the FORM values (draft,
//   INCLUDING the draft credential — otherwise a gateway-fronted address
//   always reports 401): the server probes each address (parallel, one
//   retry) and returns rows in the plugin's two-layer model — ✅ connected &
//   usable (ms) / ⚠️ connected but needs auth (401/403) / ❌ classified error
//   (DNS / refused / timeout / TLS 握手 / TLS 证书 / 连接失败). Draft tests
//   never touch the effective cache; a failed test never clears it.
// - 保存 → POST .../backends (no token). The server re-probes what was saved
//   and returns effective/switched; the tab then reloads `entries` (so the
//   redacted secrets confirm what was kept) and auto-runs a test on the saved
//   list (plugin "保存后自动测一次").
//
// Resolution priority (documented for the user): config file > env vars >
// embedded defaults. The background re-rank loop re-probes backends with
// >= 2 addresses every 30s/120s/300s (adaptive) and latency-elected the
// fastest reachable one (debounce: must be > 100ms AND > 30% faster); the
// request layer additionally walks the candidates with a same-address retry,
// so switching between internal/external networks is automatic.
import type {
  AuthType,
  BackendForm,
  BackendsState,
  DraftAddrs,
  SlotForm,
  SlotName,
  TestRow,
} from './backend-tab';

import { computed, onMounted, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { atFetch } from '@/core/request';
import { apiUrl } from '@/lib/api-base';
import {
  BACKEND_LABELS,
  BACKEND_NAMES,
  EMBEDDED_DEFAULTS,
  REQUIRED_BACKENDS,
} from '@/lib/backend-names';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Save,
  Server,
  XCircle,
} from '@lucide/vue';
import { useQueryClient } from '@tanstack/vue-query';

import {
  AUTH_OPTIONS,
  buildDraft,
  initialFields,
  SLOT_NAMES,
  STORED_HINT,
  validateDraft,
} from './backend-tab';

const queryClient = useQueryClient();
const state = ref<BackendsState | null>(null);
const loading = ref(true);
const fields = ref<Record<string, BackendForm>>({});
const rows = ref<Record<string, TestRow[]>>({});
const testing = ref<Record<string, boolean>>({});
const saving = ref(false);
const saved = ref(false);
const saveError = ref<null | string>(null);
const banner = ref<null | { switched: string[]; unchanged: string[] }>(null);

async function load(refill = false) {
  try {
    const res = await atFetch(apiUrl('/api/agentteams/setup/backends/'), {
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as BackendsState;
    state.value = data;
    // refill: 保存成功后按新的 entries 回填（确认凭据仍是 stored 状态）。
    // 首次加载自动预填嵌入式默认；回填不再预填（保持用户清空的槽位）。
    if (refill || Object.keys(fields.value).length === 0) {
      fields.value = initialFields(data, !refill);
    }
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  // 原版 `void load()`：读取失败时停在加载视图（没有错误提示）。
  load().catch(() => {});
});

function clearFeedback(backend: string) {
  saved.value = false;
  saveError.value = null;
  banner.value = null;
  const rest = { ...rows.value };
  Reflect.deleteProperty(rest, backend);
  rows.value = rest;
}

function updateSlot(backend: string, slot: SlotName, patch: Partial<SlotForm>) {
  const form = fields.value[backend];
  if (form) {
    fields.value = {
      ...fields.value,
      [backend]: { ...form, [slot]: { ...form[slot], ...patch } },
    };
  }
  clearFeedback(backend);
}

/**
 * 认证方式切换：切回「服务自身认证」= 清凭据（保存时发纯 URL）；
 * 切到另一种凭据类型时清空秘密输入，且只有同类型的已存秘密才允许
 * 「留空保持」（发 '***'）。
 */
function setAuthType(backend: string, slot: SlotName, authType: AuthType) {
  const current = fields.value[backend]?.[slot];
  if (!current || current.authType === authType) return;
  if (authType === 'none') {
    updateSlot(backend, slot, {
      authType,
      username: '',
      password: '',
      token: '',
      storedType: null,
    });
    return;
  }
  updateSlot(backend, slot, {
    authType,
    password: '',
    token: '',
    storedType: current.storedType === authType ? current.storedType : null,
  });
}

async function runTest(backends: Record<string, DraftAddrs>) {
  if (Object.keys(backends).length === 0) {
    saveError.value = '请先在内部或外部地址栏填写地址，再点「测试」。';
    return;
  }
  testing.value = Object.fromEntries(
    Object.keys(backends).map((n) => [n, true]),
  );
  try {
    const res = await atFetch(apiUrl('/api/agentteams/setup/backends/test/'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ backends }),
    });
    if (!res.ok) {
      saveError.value = `测试失败（HTTP ${res.status}）`;
      return;
    }
    const data = (await res.json().catch(() => null)) as null | {
      results?: Record<string, TestRow[]>;
    };
    if (data?.results) {
      rows.value = { ...rows.value, ...data.results };
      saved.value = true;
      saveError.value = null;
    } else {
      saveError.value = '测试无结果返回';
    }
  } catch {
    saveError.value = '测试请求失败（网络错误）';
  } finally {
    const next = { ...testing.value };
    for (const n of Object.keys(backends)) next[n] = false;
    testing.value = next;
  }
}

function handleTestBackend(name: string) {
  const form = fields.value[name];
  if (!form) {
    saveError.value =
      '该后端没有待测草稿地址——先在内部/外部地址栏填写后再点「测试」。';
    return;
  }
  // 草稿凭据随请求发送：门后的地址不带表单里刚填的 Basic/Bearer 永远 401。
  void runTest(buildDraft({ [name]: form }));
}

async function handleSave() {
  saving.value = true;
  saved.value = false;
  saveError.value = null;
  banner.value = null;
  const draftFields: Record<string, BackendForm> = {};
  for (const name of BACKEND_NAMES) {
    const form = fields.value[name];
    if (form) draftFields[name] = form;
  }
  const invalid = validateDraft(draftFields);
  if (invalid) {
    saving.value = false;
    saveError.value = invalid;
    return;
  }
  const backends = buildDraft(draftFields);
  try {
    const res = await atFetch(apiUrl('/api/agentteams/setup/backends/'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ backends }),
    });
    const data = (await res.json().catch(() => null)) as null | {
      effective?: Record<string, string>;
      error?: string;
      ok?: boolean;
      switched?: Record<string, boolean>;
    };
    if (res.ok && data?.ok) {
      saved.value = true;
      // 重新 GET 回填 entries：确认 Basic/Bearer 凭据仍以 stored（'***'）
      // 形态存在，而不是被降级成纯 URL。
      await load(true);
      // The overview infrastructure panel re-resolves per request; nudge it
      // so the health tiles reflect the new addresses promptly.
      void queryClient.invalidateQueries({
        queryKey: ['agentteams-infrastructure'],
      });
      // Plugin parity: auto-test the saved list once after saving.
      void runTest(backends);
      const switchedNames: string[] = [];
      const unchangedNames: string[] = [];
      for (const name of Object.keys(backends) as BackendName[]) {
        if (data.switched?.[name]) switchedNames.push(BACKEND_LABELS[name]);
        else if (data.effective?.[name]) {
          unchangedNames.push(BACKEND_LABELS[name]);
        }
      }
      banner.value = { switched: switchedNames, unchanged: unchangedNames };
    } else {
      saveError.value = data?.error ?? `保存失败（HTTP ${res.status}）`;
    }
  } catch {
    saveError.value = '保存请求失败';
  } finally {
    saving.value = false;
  }
}

const effective = computed(() => state.value?.effective ?? {});

const cards = computed(() => {
  const current = state.value;
  if (!current) return [];
  return BACKEND_NAMES.map((name) => {
    const candidates = current.backends[name]?.candidates ?? [];
    const required = REQUIRED_BACKENDS.includes(name);
    const form = fields.value[name];
    return {
      name,
      label: BACKEND_LABELS[name],
      candidates,
      missingRequired: required && candidates.length === 0,
      isTesting: !!testing.value[name],
      hasAny: !!(form?.internal.url.trim() || form?.external.url.trim()),
      effectiveUrl: effective.value[name],
      rows: rows.value[name] ?? [],
      slots: SLOT_NAMES.flatMap((slot) => {
        const slotForm = form?.[slot];
        if (!slotForm) return [];
        return [
          {
            slot,
            slotForm,
            slotLabel: slot === 'internal' ? '内网' : '外网',
            keptSecret:
              slotForm.authType !== 'none' &&
              slotForm.storedType === slotForm.authType,
            embeddedPrefill:
              slot === 'internal' &&
              !!EMBEDDED_DEFAULTS[name] &&
              slotForm.url.trim() === EMBEDDED_DEFAULTS[name] &&
              !current.entries?.[name]?.internal &&
              !current.config?.[name]?.internal &&
              current.embedded?.healthy?.[name] === true,
          },
        ];
      }),
    };
  });
});

function rowLatency(row: TestRow): string {
  return row.ok && row.httpOk && row.ms !== null && row.ms !== undefined
    ? `${row.ms}ms · `
    : '';
}
</script>

<template>
  <div
    v-if="loading || !state"
    class="flex items-center justify-center py-12 text-muted-foreground"
  >
    <Loader2 class="w-5 h-5 animate-spin mr-2" aria-hidden="true" />
    加载后端配置…
  </div>
  <div v-else class="space-y-5">
    <!-- 这一段不交给格式化：<code> 紧贴中文标点，自动折行会把标签拆开，与 vue/html-closing-bracket-newline 互相改写。 -->
    <!-- prettier-ignore -->
    <p class="text-xs text-muted-foreground leading-relaxed">
      地址保存在服务端配置文件（<code class="font-mono">DASHBOARD_CONFIG_FILE</code>，数据卷上），保存后立即生效。
      解析优先级：本配置 &gt; 环境变量 &gt; 内置默认。
      <span class="block mt-1">
        公网网关后的地址可选「Basic / Bearer」并填网关凭据（只存服务端，回显为已保存）；留空即保持已存凭据，切回「服务自身认证」会清除该槽位凭据。
        有 ≥2 个地址的后端每 2 分钟自动重测、切到最快可达的（防抖：需快 100ms 且快 30% 以上才切）；
        切换内/外网期间请求自动逐候选重试，不会掉。测试未保存的草稿不影响生效地址，测试失败也不会清掉当前生效地址。
      </span>
    </p>

    <div v-if="banner" class="space-y-1 rounded-lg border px-3 py-2 text-xs">
      <div
        v-for="label in banner.switched"
        :key="`s-${label}`"
        class="flex items-center gap-2 text-status-done"
      >
        <RefreshCw class="w-3 h-3" aria-hidden="true" />
        {{ label }}：已切换到最快可达地址
      </div>
      <div
        v-for="label in banner.unchanged"
        :key="`u-${label}`"
        class="flex items-center gap-2 text-muted-foreground"
      >
        <CheckCircle2 class="w-3 h-3" aria-hidden="true" />
        {{ label }}：当前生效地址已是最快，保持不变
      </div>
    </div>

    <div
      v-for="card in cards"
      :key="card.name"
      class="space-y-2 rounded-lg border p-3"
    >
      <div class="flex flex-wrap items-center gap-2">
        <Server class="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
        <Label class="text-sm">{{ card.label }}</Label>
        <Badge
          v-if="card.missingRequired"
          variant="destructive"
          class="text-xs h-4 px-1.5"
        >
          无可用地址（影响登录/数据面）
        </Badge>
        <Button
          variant="outline"
          size="sm"
          class="ml-auto px-3 text-xs"
          :aria-label="`测试 ${card.label}`"
          :disabled="card.isTesting || !card.hasAny"
          @click="handleTestBackend(card.name)"
        >
          <Loader2
            v-if="card.isTesting"
            class="w-3.5 h-3.5 animate-spin"
            aria-hidden="true"
          />
          <template v-else>测试</template>
        </Button>
      </div>
      <div v-for="entry in card.slots" :key="entry.slot" class="space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="w-14 text-xs text-muted-foreground shrink-0">
            {{ entry.slotLabel }}
          </span>
          <Input
            :aria-label="`${card.label} ${entry.slotLabel} 地址`"
            :value="entry.slotForm.url"
            placeholder="http://host:port（可选，留空=用 env/内置）"
            class="min-w-[10rem] flex-1 text-xs"
            spellcheck="false"
            @update:value="updateSlot(card.name, entry.slot, { url: $event })"
          />
          <Select
            :value="entry.slotForm.authType"
            @update:value="
              setAuthType(card.name, entry.slot, $event as AuthType)
            "
          >
            <SelectTrigger
              size="sm"
              class="w-32 text-xs shrink-0"
              :aria-label="`${card.label} ${entry.slotLabel} 认证方式`"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="option in AUTH_OPTIONS"
                :key="option.value"
                :value="option.value"
              >
                {{ option.label }}
              </SelectItem>
            </SelectContent>
          </Select>
          <Badge
            v-if="entry.embeddedPrefill"
            variant="secondary"
            class="shrink-0 text-xs h-4 px-1.5"
          >
            嵌入式探测
          </Badge>
          <Badge
            v-if="entry.keptSecret"
            variant="secondary"
            class="shrink-0 text-xs h-4 px-1.5"
          >
            凭据已保存
          </Badge>
        </div>
        <div
          v-if="entry.slotForm.authType === 'basic'"
          class="flex flex-wrap items-center gap-2 sm:pl-[4.5rem]"
        >
          <Input
            :aria-label="`${card.label} ${entry.slotLabel} 用户名`"
            :value="entry.slotForm.username"
            placeholder="网关用户名"
            class="min-w-[8rem] flex-1 text-xs"
            spellcheck="false"
            @update:value="
              updateSlot(card.name, entry.slot, { username: $event })
            "
          />
          <Input
            type="password"
            :aria-label="`${card.label} ${entry.slotLabel} 密码`"
            :value="entry.slotForm.password"
            :placeholder="entry.keptSecret ? STORED_HINT : '网关密码'"
            class="min-w-[8rem] flex-1 text-xs"
            spellcheck="false"
            @update:value="
              updateSlot(card.name, entry.slot, { password: $event })
            "
          />
        </div>
        <div
          v-if="entry.slotForm.authType === 'bearer'"
          class="flex flex-wrap items-center gap-2 sm:pl-[4.5rem]"
        >
          <Input
            type="password"
            :aria-label="`${card.label} ${entry.slotLabel} Token`"
            :value="entry.slotForm.token"
            :placeholder="entry.keptSecret ? STORED_HINT : '网关 Bearer token'"
            class="min-w-[8rem] flex-1 text-xs"
            spellcheck="false"
            @update:value="updateSlot(card.name, entry.slot, { token: $event })"
          />
        </div>
      </div>
      <div
        v-for="row in card.rows"
        :key="row.url"
        class="flex flex-wrap items-center gap-2 text-xs sm:pl-5"
      >
        <CheckCircle2
          v-if="row.ok && row.httpOk"
          class="w-3 h-3 text-status-done shrink-0"
          aria-hidden="true"
        />
        <AlertTriangle
          v-else-if="row.ok"
          class="w-3 h-3 text-status-waiting shrink-0"
          aria-hidden="true"
        />
        <XCircle
          v-else
          class="w-3 h-3 text-status-failed shrink-0"
          aria-hidden="true"
        />
        <span class="text-muted-foreground shrink-0">
          {{ rowLatency(row) }}{{ row.detail }}
        </span>
        <span
          class="truncate text-muted-foreground/70 max-w-52"
          :title="row.url"
        >
          {{ row.url }}
        </span>
        <Badge
          v-if="card.effectiveUrl === row.url"
          variant="secondary"
          class="text-xs h-4 px-1 shrink-0"
        >
          在生效
        </Badge>
      </div>
      <p
        v-if="card.candidates.length > 0"
        class="pl-5 text-xs text-muted-foreground truncate"
      >
        当前候选顺序：{{ card.candidates.join(' → ')
        }}{{ card.effectiveUrl ? ` · 生效：${card.effectiveUrl}` : '' }}
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <Button :disabled="saving" @click="handleSave">
        <Loader2
          v-if="saving"
          class="w-4 h-4 mr-1 animate-spin"
          aria-hidden="true"
        />
        <Save v-else class="w-4 h-4 mr-1" aria-hidden="true" />
        保存配置
      </Button>
      <span
        v-if="saved"
        class="text-xs text-status-done flex items-center gap-2"
      >
        <CheckCircle2 class="w-3.5 h-3.5" aria-hidden="true" /> 已保存，立即生效
      </span>
      <span v-if="saveError" class="text-xs text-destructive">{{
        saveError
      }}</span>
    </div>
  </div>
</template>
