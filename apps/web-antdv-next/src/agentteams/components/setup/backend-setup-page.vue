<script lang="ts">
// First-launch backend setup (F1). Rendered INSTEAD OF the login form when
// the dashboard has no usable backend addresses yet (standalone docker
// install without env configuration).
//
// Pre-login writes are token-gated and repeatable (F1e): the token comes
// from the server log ("one-time backend setup token") or the
// DASHBOARD_SETUP_TOKEN env var — unless the installer disabled the gate
// (DASHBOARD_SETUP_TOKEN_ENFORCE=0, F1f3), in which case the token field
// is hidden and saving is plain. After the config is saved the login page
// appears and this screen can never be reached again from a logged-out
// browser (level-3 session updates go through the settings dialog, F1b).
//
// Per-address credentials (plugin SettingsTabShared parity): every address
// slot carries an auth mode — 服务自身认证 (plain URL entry, no extra header)
// / Basic 认证 / Bearer Token (public-gateway Basic or API-key door). Saved
// secrets are NEVER echoed back into the inputs: a stored credential shows
// as the 「已保存 · 留空保持」placeholder and an empty submit inherits the
// saved value server-side; switching back to 服务自身认证 drops it.
// MinIO is the exception: S3 requests sign with Access Key / Secret Key
// (AGENTTEAMS_FS_ACCESS_KEY / _SECRET_KEY), so its slots show an
// explanatory note instead of the auth selector.
import type { BackendName } from '@/lib/backend-names';

import {
  BACKEND_LABELS,
  BACKEND_NAMES,
  EMBEDDED_DEFAULTS,
  REQUIRED_BACKENDS,
} from '@/lib/backend-names';

// Server address-entry shape (duplicated as TYPES only — the server module is
// never imported into this client bundle). Secrets arrive as '***'.
type ServerAuth =
  | { password: string; type: 'basic'; username: string }
  | { token: string; type: 'bearer' };
type ServerEntry = string | { auth?: ServerAuth; url: string };
interface ServerAddrs {
  external?: ServerEntry;
  internal?: ServerEntry;
}

const REDACTED_SECRET = '***';

/** 保存成功后离开本页，而 setup token 只活在内存 state 里 → 再次打开
 * ?setup=1 时 token 为空；PR-91 之后匿名 GET 只回门形状（不返回已存拓扑），
 * 于是地址全空。把 token 放 sessionStorage（标签页级、关浏览器即失，不做
 * 长期留存），挂载时读回，交给下面 token 驱动的 prefill 重取已存条目。 */
const SETUP_TOKEN_STORAGE_KEY = 'agentteams.setupToken';

function readStoredSetupToken(): string {
  try {
    return window.sessionStorage.getItem(SETUP_TOKEN_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function rememberSetupToken(value: string): void {
  try {
    if (value) window.sessionStorage.setItem(SETUP_TOKEN_STORAGE_KEY, value);
  } catch {
    /* 隐私模式 / storage 不可用：退化成手输 token */
  }
}

function forgetSetupToken(): void {
  try {
    window.sessionStorage.removeItem(SETUP_TOKEN_STORAGE_KEY);
  } catch {
    /* 同上 */
  }
}

interface BackendStatus {
  candidates: string[];
  configured: boolean;
}

type AddressMode = 'auto' | 'lan' | 'wan';

interface SetupStatusResponse {
  /** 地址模式（对齐工作台插件）：auto/lan/wan；老响应缺省 = auto。 */
  addressMode?: AddressMode;
  /** PR-91 review: absent in the anonymous (pre-login, no token) response —
   * the saved topology is only served to a session or ?token= holder. */
  backends?: Partial<Record<BackendName, BackendStatus>>;
  /** 旧字符串投影（仅 session 响应返回）：{ name: { internal?, external? } }。
   * 没有 entries 的老响应/匿名响应只能靠它回填槽位。 */
  config?: Record<string, { external?: string; internal?: string }>;
  configured: boolean;
  /** 工作缓存里当前生效的地址（「当前生效」徽标）。 */
  effective?: Partial<Record<BackendName, string>>;
  embedded?: {
    defaults: Partial<Record<BackendName, string | undefined>>;
    healthy: null | Partial<Record<BackendName, boolean>>;
  };
  /** 逐地址条目（已脱敏；秘密 '***'）——回填认证方式与「已保存」占位。 */
  entries?: Partial<Record<BackendName, ServerAddrs>>;
  /** F1f3: false when the installer disabled the pre-login token gate
   * (DASHBOARD_SETUP_TOKEN_ENFORCE=0) — the token field is hidden. */
  setupTokenRequired?: boolean;
}

type TestState =
  | { detail: string; status: 'auth' }
  | { detail: string; status: 'fail' }
  | { detail: string; status: 'ok' }
  | { status: 'idle' }
  | { status: 'testing' };

const EMPTY_TEST: TestState = { status: 'idle' };

/** 认证方式草稿。stored = 该地址该类型已有服务端凭据（秘密不回显，输入框
 * 留空 = 保持不变）；换类型时清零（防止把 A 类型的 stored 误带到 B 类型）。 */
type AuthType = 'basic' | 'bearer' | 'none';

interface SlotDraft {
  password: string;
  stored: boolean;
  token: string;
  type: AuthType;
  url: string;
  username: string;
}

const EMPTY_SLOT: SlotDraft = {
  url: '',
  type: 'none',
  username: '',
  password: '',
  token: '',
  stored: false,
};

type SlotName = 'external' | 'internal';

const SLOTS: readonly SlotName[] = ['internal', 'external'];

interface BackendForm {
  external: SlotDraft;
  internal: SlotDraft;
}

type FormState = Record<BackendName, BackendForm>;

function emptyForm(): FormState {
  return Object.fromEntries(
    BACKEND_NAMES.map((name) => [
      name,
      { internal: { ...EMPTY_SLOT }, external: { ...EMPTY_SLOT } },
    ]),
  ) as FormState;
}

function embeddedDefaultsForm(): FormState {
  return Object.fromEntries(
    BACKEND_NAMES.map((name) => [
      name,
      {
        internal: { ...EMPTY_SLOT, url: EMBEDDED_DEFAULTS[name] ?? '' },
        external: { ...EMPTY_SLOT },
      },
    ]),
  ) as FormState;
}

/** 服务端条目 → 编辑草稿。脱敏值 '***' 不进输入框（只置 stored 标记）。 */
function entryToDraft(entry: ServerEntry | undefined): SlotDraft {
  if (entry && typeof entry === 'object') {
    const auth = entry.auth;
    if (auth?.type === 'basic') {
      return {
        ...EMPTY_SLOT,
        url: entry.url,
        type: 'basic',
        username: auth.username ?? '',
        stored: true,
      };
    }
    if (auth?.type === 'bearer') {
      return { ...EMPTY_SLOT, url: entry.url, type: 'bearer', stored: true };
    }
    return { ...EMPTY_SLOT, url: entry.url };
  }
  return { ...EMPTY_SLOT, url: typeof entry === 'string' ? entry : '' };
}

/** 草稿 → 提交条目（插件 buildAuthEntry 语义）：
 * - 秘密已填 → 显式凭据；
 * - 秘密留空且已存 → 发 '***' 占位，服务端按槽位继承旧秘密；
 * - 凭据不完整 → 降级纯 URL 条目（诚实：不装半个凭据）。 */
function draftToEntry(draft: SlotDraft): ServerEntry | undefined {
  const url = draft.url.trim();
  if (!url) return undefined;
  if (draft.type === 'basic' && draft.username.trim()) {
    const password = draft.password.trim();
    if (password) {
      return {
        url,
        auth: { type: 'basic', username: draft.username.trim(), password },
      };
    }
    if (draft.stored) {
      return {
        url,
        auth: {
          type: 'basic',
          username: draft.username.trim(),
          password: REDACTED_SECRET,
        },
      };
    }
  }
  if (draft.type === 'bearer') {
    const token = draft.token.trim();
    if (token) return { url, auth: { type: 'bearer', token } };
    if (draft.stored) {
      return { url, auth: { type: 'bearer', token: REDACTED_SECRET } };
    }
  }
  return url;
}

/** 服务端响应 → 表单预填：只填空槽，绝不覆盖用户已输入的地址。
 *
 * 槽位身份只能来自按槽位给出的数据：`entries` 存在时**只用 entries**，
 * 空槽保持空。`candidates` 是去掉空槽后的紧凑列表（只存外网时
 * candidates[0] = 外网地址），按下标回填会把外网地址猜进内网
 * （2026-11-07 实测缺陷）。
 *
 * `entries` 缺失（老响应 / 匿名响应）时才退回 legacy：先按槽位读
 * `data.config[name][slot]`，最后才在两个槽都空时按位置用 candidates。 */
function applyPrefill(data: SetupStatusResponse, prev: FormState): FormState {
  return Object.fromEntries(
    BACKEND_NAMES.map((name) => {
      const entries = data.entries?.[name];
      const legacy = data.config?.[name];
      const candidates = data.backends?.[name]?.candidates ?? [];
      const next: BackendForm = {
        internal: { ...prev[name].internal },
        external: { ...prev[name].external },
      };
      for (const slot of SLOTS) {
        if (next[slot].url.trim()) continue;
        if (entries) {
          const entry = entries[slot];
          if (entry) next[slot] = entryToDraft(entry);
          continue;
        }
        const legacyUrl = legacy?.[slot];
        if (legacyUrl) next[slot] = { ...EMPTY_SLOT, url: legacyUrl };
      }
      // 位置回填只作为最后的兜底，且两个槽都空时才用 —— 只要有任一槽已有
      // 地址（用户输入 / entries / legacy），位置对应关系就不再可信。
      if (!entries && !next.internal.url.trim() && !next.external.url.trim()) {
        SLOTS.forEach((slot, idx) => {
          const url = candidates[idx] ?? '';
          if (url) next[slot] = { ...EMPTY_SLOT, url };
        });
      }
      return [name, next];
    }),
  ) as FormState;
}

interface TestRow {
  detail: string;
  httpOk: boolean;
  ms: null | number;
  ok: boolean;
  /** 无协议输入的原始值（服务端解析出确定协议后回填输入框）。 */
  resolvedFrom?: string;
  url: string;
}

interface SaveResponse {
  error?: string;
  ok?: boolean;
  /** 服务端协议解析结果（后端 → 槽位 → 带协议的地址）。 */
  resolved?: Record<string, { external?: string; internal?: string }>;
  /** 两路探测都不通、按 https 落地时的告知。 */
  warnings?: Array<{
    backend?: string;
    slot?: SlotName;
    warning?: string;
  }>;
}

const SAVE_ERROR_MESSAGES: Record<string, string> = {
  'token-required': '缺少首次启动 token',
  'invalid-token':
    '首次启动 token 不正确（见服务器日志 docker logs <容器>，或 env DASHBOARD_SETUP_TOKEN）',
  'already-configured': '后端已配置过；请刷新页面（或让管理员在设置里修改）',
};

// 原版这两段写在 JSX 的字符串表达式里，`&lt;` / `&gt;` 不会被转义还原，
// 界面上显示的就是字面的 `&lt;容器&gt;`；这里保持原样。
const TOKEN_HINT_RECONFIGURE =
  '登录前修改配置需要 setup token（与首启同一个）：docker logs &lt;容器&gt; 搜 setup token，或 env DASHBOARD_SETUP_TOKEN。找不到 token = docker volume rm 数据卷 出厂重置（配置与 token 一并重建）。';
const TOKEN_HINT_FIRST =
  '首启保存需要；之后登录前修改配置（?setup=1）仍是同一个 token（可重复使用，直到数据卷出厂重置）。token 在服务器日志里（docker logs &lt;容器&gt;，搜 setup token），也可用 env DASHBOARD_SETUP_TOKEN 预先指定。';

function isAddressMode(value: unknown): value is AddressMode {
  return value === 'auto' || value === 'lan' || value === 'wan';
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { atFetch } from '@/core/request';
import { apiUrl } from '@/lib/api-base';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  XCircle,
} from '@lucide/vue';

const props = withDefaults(defineProps<{ reconfigure?: boolean }>(), {
  reconfigure: false,
});

const emit = defineEmits<{ done: [] }>();

const loading = ref(true);
const loadError = ref<null | string>(null);
const form = ref<FormState>(emptyForm());
const embeddedHealthy = ref(false);
const token = ref('');
const tokenRequired = ref(true);
const addressMode = ref<AddressMode>('auto');
const effective = ref<Partial<Record<BackendName, string>>>({});
const tests = ref<Record<string, TestState>>({});
const saving = ref(false);
const saveError = ref<null | string>(null);
/** 保存成功但协议没探测通的提示（已按 https 落库，需用户确认方向）。 */
const saveNotice = ref<null | string>(null);

let unmounted = false;
onBeforeUnmount(() => {
  unmounted = true;
});

onMounted(() => {
  atFetch(apiUrl('/api/agentteams/setup/backends'), {
    credentials: 'same-origin',
  })
    .then((res) => res.json().catch(() => null))
    .then((data: null | SetupStatusResponse) => {
      if (unmounted || !data) {
        if (!unmounted) {
          loading.value = false;
          loadError.value = '读取后端配置状态失败，请刷新重试';
        }
        return;
      }
      form.value = applyPrefill(data, form.value);
      effective.value = data.effective ?? {};
      const healthy = data.embedded?.healthy;
      embeddedHealthy.value =
        !!healthy && REQUIRED_BACKENDS.every((name) => healthy[name] === true);
      tokenRequired.value = data.setupTokenRequired ?? true;
      if (isAddressMode(data.addressMode)) {
        addressMode.value = data.addressMode;
      }
      loading.value = false;
    })
    .catch(() => {
      if (!unmounted) {
        loading.value = false;
        loadError.value = '读取后端配置状态失败，请刷新重试';
      }
    });

  // 重开 ?setup=1 时把上次保存成功的 setup token 读回 state —— 下面的
  // token 驱动 prefill 会用它带 Authorization 重取已存条目（本页此前只在
  // 用户手输 token 时才回填，重开即空白）。
  const saved = readStoredSetupToken();
  if (saved) token.value = token.value || saved;
});

// PR-91 review: the saved topology is no longer served pre-login. Once
// the operator enters the setup token (reconfigure mode), refetch with
// it — same owner gate as the pre-login write — and prefill the saved
// addresses + auth mode (only empty slots: never overwrite what the user
// typed).
watch(
  [token, () => props.reconfigure, tokenRequired],
  ([currentToken, reconfigure, required], _previous, onCleanup) => {
    if (!reconfigure || !required) return;
    const trimmed = currentToken.trim();
    if (!trimmed) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      // F-7: prefer Authorization Bearer so the token doesn't leak into
      // server access logs / browser history. The server also accepts ?token=
      // (one-cycle compatibility) but new code paths use the header.
      atFetch(apiUrl('/api/agentteams/setup/backends'), {
        credentials: 'same-origin',
        headers: { Authorization: `Bearer ${trimmed}` },
      })
        .then((res) => res.json().catch(() => null))
        .then((data: null | SetupStatusResponse) => {
          if (cancelled || !data) return;
          if (!data.backends && !data.entries) {
            // 服务端不返回拓扑 = token 不认（PR-91：匿名只回门形状）——丢掉
            // 过期 token，下次重开不再白跑一次。
            forgetSetupToken();
            return;
          }
          rememberSetupToken(trimmed);
          form.value = applyPrefill(data, form.value);
          if (data.effective) effective.value = data.effective;
        })
        .catch(() => {
          /* wrong token / transient — the user keeps typing manually */
        });
    }, 400);
    onCleanup(() => {
      cancelled = true;
      clearTimeout(timer);
    });
  },
  { immediate: true },
);

// F-3 / 需求 2.1-2.3: when embedded probes say every REQUIRED_BACKEND is
// healthy, auto-fill the form on first render. Skipped in reconfigure mode
// (the operator has already saved; the token-driven refetch above owns the
// prefill) and skipped if the operator already typed anything (we never
// overwrite a non-empty field with a default).
let autoFilled = false;
watch(
  [embeddedHealthy, () => props.reconfigure],
  ([healthy, reconfigure]) => {
    if (autoFilled || reconfigure) return;
    if (!healthy) return;
    const prev = form.value;
    const anyFilled = BACKEND_NAMES.some(
      (name) =>
        prev[name].internal.url.trim() !== '' ||
        prev[name].external.url.trim() !== '',
    );
    if (!anyFilled) form.value = embeddedDefaultsForm();
    autoFilled = true;
  },
  { immediate: true },
);

function setSlot(name: BackendName, slot: SlotName, patch: Partial<SlotDraft>) {
  const prev = form.value;
  form.value = {
    ...prev,
    [name]: { ...prev[name], [slot]: { ...prev[name][slot], ...patch } },
  };
  tests.value = { ...tests.value, [`${name}:${slot}`]: EMPTY_TEST };
}

function testOf(name: BackendName, slot: SlotName): TestState {
  return tests.value[`${name}:${slot}`] ?? EMPTY_TEST;
}

function testDetail(name: BackendName, slot: SlotName): string {
  const test = testOf(name, slot);
  return 'detail' in test ? test.detail : '';
}

// F1c: one test per backend — probes the filled slots together (plugin
// config_test parity): per-address rows in the two-layer model (✅ usable /
// ⚠️ connected but needs auth / ❌ classified error).
async function runTest(name: BackendName) {
  // 原版闭包里的 form / token / addressMode：点击那一刻的快照。
  const snapshot = form.value;
  const currentToken = token.value;
  const mode = addressMode.value;
  const internal = snapshot[name].internal.url.trim();
  const external = snapshot[name].external.url.trim();
  if (!internal && !external) return;
  const filled = [
    { slot: 'internal' as const, url: internal },
    { slot: 'external' as const, url: external },
  ].filter((e) => e.url !== '');
  tests.value = {
    ...tests.value,
    ...Object.fromEntries(
      filled.map((e) => [`${name}:${e.slot}`, { status: 'testing' as const }]),
    ),
  };
  try {
    const res = await atFetch(apiUrl('/api/agentteams/setup/backends/test'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        // PR-91 review: the probe is token-gated pre-login (same door as
        // the save) — the endpoint is no longer an unauthenticated
        // fetch proxy.
        token: currentToken.trim() || undefined,
        // 草稿凭据一起送探测：门后地址（公网 Basic/API key 门）只有带
        // 上表单里刚填的凭据才量得到真实可达性；已存秘密回显的 '***'
        // 由服务端认定为「沿用已存凭据」，不会当密码发出去。
        backends: {
          [name]: {
            internal: internal
              ? draftToEntry(snapshot[name].internal)
              : undefined,
            external: external
              ? draftToEntry(snapshot[name].external)
              : undefined,
          },
        },
        addressMode: mode,
      }),
    });
    const data = (await res.json().catch(() => null)) as null | {
      results?: Record<string, TestRow[]>;
    };
    const rows = data?.results?.[name] ?? [];
    // 无协议地址（host:port）由服务端按 https 优先解析；把解析结果回填到
    // 输入框，让用户看到实际生效的协议，而不是心里猜。
    const findRow = (url: string) =>
      rows.find((r) => r.url === url || r.resolvedFrom === url);
    const backfilled: FormState = {
      ...snapshot,
      [name]: { ...snapshot[name] },
    };
    let touched = false;
    for (const { slot, url } of filled) {
      const row = findRow(url);
      if (row && row.url !== url) {
        backfilled[name][slot] = { ...backfilled[name][slot], url: row.url };
        touched = true;
      }
    }
    if (touched) form.value = backfilled;
    const next = { ...tests.value };
    for (const { slot, url } of filled) {
      const row = findRow(url);
      if (!row) {
        next[`${name}:${slot}`] = { status: 'fail', detail: '无测试结果' };
        continue;
      }
      if (row.ok && row.httpOk) {
        next[`${name}:${slot}`] = {
          status: 'ok',
          detail: `${row.ms ?? '-'}ms · ${row.detail}`,
        };
      } else if (row.ok) {
        next[`${name}:${slot}`] = {
          status: row.detail.includes('需鉴权') ? 'auth' : 'fail',
          detail: row.detail,
        };
      } else {
        next[`${name}:${slot}`] = { status: 'fail', detail: row.detail };
      }
    }
    tests.value = next;
  } catch (error: unknown) {
    tests.value = {
      ...tests.value,
      ...Object.fromEntries(
        filled.map((e) => [
          `${name}:${e.slot}`,
          {
            status: 'fail' as const,
            detail: error instanceof Error ? error.message : '测试请求失败',
          },
        ]),
      ),
    };
  }
}

function applyEmbeddedDefaults() {
  form.value = embeddedDefaultsForm();
  tests.value = {};
}

/** 保存成功后离开本页：F1g —— 先清掉 ?setup=1 深链再 onDone()（一次
 * reload），否则 reloaded 页面又读到 ?setup=1、forceSetup 仍为真，用户被
 * 困在本页，只能去找「返回登录页」逃生口（install-verify 9/9 验收）。 */
function finishSetup() {
  if (window.location.search) {
    window.history.replaceState(
      null,
      '',
      window.location.pathname + window.location.hash,
    );
  }
  emit('done');
}

async function save() {
  // 原版闭包里的 form / token：点击那一刻的快照。
  const snapshot = form.value;
  const currentToken = token.value;
  saving.value = true;
  saveError.value = null;
  saveNotice.value = null;
  const backends: Record<
    string,
    { external?: ServerEntry; internal?: ServerEntry }
  > = {};
  for (const name of BACKEND_NAMES) {
    const internal = draftToEntry(snapshot[name].internal);
    const external = draftToEntry(snapshot[name].external);
    if (internal || external) {
      backends[name] = {
        ...(internal ? { internal } : {}),
        ...(external ? { external } : {}),
      };
    }
  }
  try {
    const res = await atFetch(apiUrl('/api/agentteams/setup/backends'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: currentToken.trim(), backends }),
    });
    const data = (await res.json().catch(() => ({}))) as SaveResponse;
    if (res.ok && data.ok) {
      // 保存成功 = token 有效：留一份在 sessionStorage，重开 ?setup=1 才能
      // 带 Authorization 取回已存地址（匿名 GET 不返回拓扑）。
      rememberSetupToken(currentToken.trim());
      // 无协议地址（host:port）已被服务端解析成确定的协议：回填输入框，
      // 让用户看到真正落库的地址。
      if (data.resolved) {
        const next = { ...snapshot };
        for (const [name, slots] of Object.entries(data.resolved)) {
          if (!(name in next)) continue;
          const key = name as BackendName;
          next[key] = { ...next[key] };
          for (const slot of SLOTS) {
            const url = slots[slot];
            if (url) next[key][slot] = { ...next[key][slot], url };
          }
        }
        form.value = next;
      }
      if (data.warnings && data.warnings.length > 0) {
        // 服务此刻探测不到：已按安全默认 https 保存（绝不静默存 http），但
        // 直接进登录页大概率仍失败（明文打到 TLS 端口 = 400）。停在本页把
        // 方向说清楚，由用户确认。
        saveNotice.value =
          '未探测到服务，已按 https 保存；若只支持 http，请显式写 http://';
        return;
      }
      finishSetup();
      return;
    }
    const error = data.error ?? '';
    // token 不认 → 丢掉存下的那份，别让下次重开继续用坏 token。
    if (error === 'invalid-token' || error === 'token-required') {
      forgetSetupToken();
    }
    saveError.value =
      SAVE_ERROR_MESSAGES[error] || error || `保存失败（HTTP ${res.status}）`;
  } catch (error: unknown) {
    saveError.value = error instanceof Error ? error.message : '保存失败';
  } finally {
    saving.value = false;
  }
}

function reload() {
  window.location.reload();
}

function backToLogin() {
  // A client-side router.push('/') changes the URL but keeps
  // this same-route component mounted; Home's mount effect
  // (which reads ?setup=1 and forceSetup) never runs again,
  // so the setup screen stays visible. A full replace clears
  // the query and remounts Home as the login gate.
  //
  // 原版 `window.location.replace('/')`。转写后登录界面由每个页面里的鉴权门
  // 渲染，没有固定的入口地址，所以留在当前页、只去掉查询串（reconfigure 为
  // 真时地址上必有 `?setup=1`，替换后必然整页重载）。
  window.location.replace(window.location.pathname + window.location.hash);
}

function onAddressModeChange(event: Event) {
  const v = (event.target as HTMLSelectElement).value;
  if (isAddressMode(v)) addressMode.value = v;
}

function onAuthTypeChange(name: BackendName, slot: SlotName, event: Event) {
  setSlot(name, slot, {
    type: (event.target as HTMLSelectElement).value as AuthType,
    stored: false,
  });
}

function slotLabel(slot: SlotName): string {
  return slot === 'internal' ? '内网地址' : '外网地址（备用）';
}

interface BackendView {
  effectiveUrl: string | undefined;
  hasAny: boolean;
  isTesting: boolean;
  name: BackendName;
  required: boolean;
}

const backendViews = computed<BackendView[]>(() =>
  BACKEND_NAMES.map((name) => ({
    effectiveUrl: effective.value[name],
    hasAny: !!(
      form.value[name].internal.url.trim() ||
      form.value[name].external.url.trim()
    ),
    isTesting: SLOTS.some((slot) => testOf(name, slot).status === 'testing'),
    name,
    required: REQUIRED_BACKENDS.includes(name),
  })),
);

const description = computed(() => {
  if (!props.reconfigure) {
    return 'Dashboard 还没有可用的后端地址。填写后保存即可登录；配置保存在挂载卷中，重启不丢失。';
  }
  const gate = tokenRequired.value
    ? '（登录前保存需要 setup token）'
    : '（本实例已关闭登录前 token 验证，直接保存即可）';
  return `覆盖现有后端配置${gate}。保存后回到登录页；配置在挂载卷中，重启不丢失。登录前默认看不到已保存的具体值；token 在本标签页内记住（关闭浏览器即失效），再次打开本页会自动带它取回已存地址。`;
});
</script>

<template>
  <div v-if="loading" class="flex min-h-screen items-center justify-center">
    <Loader2 class="size-6 animate-spin text-muted-foreground" />
  </div>

  <div
    v-else-if="loadError"
    class="flex min-h-screen items-center justify-center p-4"
  >
    <Card class="max-w-md">
      <CardHeader>
        <CardTitle>后端配置</CardTitle>
        <CardDescription>{{ loadError }}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" @click="reload">
          <RefreshCw class="mr-2 size-4" />
          刷新
        </Button>
      </CardContent>
    </Card>
  </div>

  <div
    v-else
    class="flex min-h-screen items-start justify-center bg-muted/30 p-4 md:p-8"
  >
    <Card class="w-full max-w-2xl">
      <CardHeader>
        <CardTitle class="text-lg">
          {{ props.reconfigure ? '后端配置' : '后端配置（首次启动）' }}
        </CardTitle>
        <CardDescription>
          {{ description }}每个后端可只填一个地址；「内网」=
          容器/集群网络，「外网」= 跨网段备用（自动切换）。
          「测试」一次验证该后端填写的全部地址（✅ 可用 / ⚠️ 已连通需鉴权 / ❌
          不可达，含原因分类）。 「认证方式」：服务自身认证 = 不额外加头；Basic
          / Bearer 用于地址前面的公网网关门（Basic 门 / API key 门）。 MinIO
          例外：用 Access Key / Secret Key 签名，不走该认证方式。 已保存的密码或
          token 不回显，留空即保持不变；切回「服务自身认证」=
          清除该地址已存凭据。
        </CardDescription>
        <button
          v-if="props.reconfigure"
          type="button"
          class="self-start text-xs text-muted-foreground transition-colors hover:text-foreground"
          @click="backToLogin"
        >
          ← 返回登录页
        </button>
      </CardHeader>
      <CardContent class="space-y-6">
        <!-- 地址模式（对齐工作台插件）：自动=内网优先失败切外网；固定档失败不切换。 -->
        <div class="flex flex-wrap items-center gap-2">
          <label for="address-mode" class="text-sm font-medium">
            地址模式
          </label>
          <select
            id="address-mode"
            :value="addressMode"
            class="h-9 rounded-md border bg-background px-2 text-sm"
            @change="onAddressModeChange"
          >
            <option value="auto">自动（内网优先，失败切外网）</option>
            <option value="lan">固定内网（失败不切换）</option>
            <option value="wan">固定外网（失败不切换）</option>
          </select>
        </div>
        <div
          v-if="embeddedHealthy"
          class="flex items-center justify-between rounded-md border bg-muted/50 px-3 py-2"
        >
          <span class="text-sm">检测到嵌入式部署（内置地址可用）</span>
          <Button size="sm" variant="outline" @click="applyEmbeddedDefaults">
            使用内置默认地址
          </Button>
        </div>

        <div class="space-y-4">
          <div
            v-for="view in backendViews"
            :key="view.name"
            class="rounded-md border p-3"
          >
            <div
              class="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium"
            >
              {{ BACKEND_LABELS[view.name] }}
              <span
                v-if="view.required"
                class="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"
              >
                必需
              </span>
              <span
                v-if="view.effectiveUrl"
                class="max-w-64 truncate rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-normal text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                :title="`当前生效：${view.effectiveUrl}`"
              >
                当前生效：{{ view.effectiveUrl }}
              </span>
              <Button
                size="sm"
                variant="outline"
                class="ml-auto h-7 text-xs"
                :disabled="!view.hasAny || view.isTesting"
                @click="runTest(view.name)"
              >
                <Loader2 v-if="view.isTesting" class="size-3.5 animate-spin" />
                <template v-else>测试</template>
              </Button>
            </div>
            <div class="grid gap-3 md:grid-cols-2">
              <div v-for="slot in SLOTS" :key="slot" class="space-y-1">
                <div
                  class="flex items-center justify-between gap-2 text-xs text-muted-foreground"
                >
                  <span class="shrink-0">{{ slotLabel(slot) }}</span>
                  <span class="inline-flex items-center gap-1 min-w-0">
                    <template v-if="testOf(view.name, slot).status === 'ok'">
                      <CheckCircle2 class="size-3.5 text-green-600 shrink-0" />
                      <span class="truncate">
                        {{ testDetail(view.name, slot) }}
                      </span>
                    </template>
                    <template v-if="testOf(view.name, slot).status === 'auth'">
                      <AlertTriangle class="size-3.5 text-amber-500 shrink-0" />
                      <span class="truncate">
                        {{ testDetail(view.name, slot) }}
                      </span>
                    </template>
                    <template v-if="testOf(view.name, slot).status === 'fail'">
                      <XCircle class="size-3.5 text-red-600 shrink-0" />
                      <span
                        class="truncate max-w-56"
                        :title="testDetail(view.name, slot)"
                      >
                        {{ testDetail(view.name, slot) }}
                      </span>
                    </template>
                  </span>
                </div>
                <Input
                  :value="form[view.name][slot].url"
                  placeholder="host:port（自动识别 https / http）"
                  spellcheck="false"
                  @update:value="
                    (value: string) => setSlot(view.name, slot, { url: value })
                  "
                />
                <!-- 认证方式 + 凭据（秘密永不回显：已存时占位提示，留空保持）。
                     MinIO 例外：S3 用 Access Key/Secret Key 签名，不提供 Basic/Bearer。 -->
                <p
                  v-if="view.name === 'minio'"
                  class="text-xs text-muted-foreground"
                >
                  MinIO 用 Access Key / Secret Key
                  签名（AGENTTEAMS_FS_ACCESS_KEY /
                  AGENTTEAMS_FS_SECRET_KEY），不走 Basic/Bearer ——
                  这里只填地址。
                </p>
                <div v-else class="flex flex-wrap items-center gap-2">
                  <select
                    :aria-label="`${slotLabel(slot)}认证方式`"
                    :value="form[view.name][slot].type"
                    class="h-8 rounded-md border bg-background px-2 text-xs"
                    @change="onAuthTypeChange(view.name, slot, $event)"
                  >
                    <option value="none">服务自身认证</option>
                    <option value="basic">Basic 认证</option>
                    <option value="bearer">Bearer Token</option>
                  </select>
                  <template v-if="form[view.name][slot].type === 'basic'">
                    <Input
                      class="h-8 min-w-24 flex-1 text-xs"
                      :value="form[view.name][slot].username"
                      placeholder="用户名"
                      spellcheck="false"
                      autocomplete="off"
                      @update:value="
                        (value: string) =>
                          setSlot(view.name, slot, { username: value })
                      "
                    />
                    <Input
                      class="h-8 min-w-24 flex-1 text-xs"
                      type="password"
                      :value="form[view.name][slot].password"
                      :placeholder="
                        form[view.name][slot].stored
                          ? '密码（已保存 · 留空保持）'
                          : '密码'
                      "
                      spellcheck="false"
                      autocomplete="new-password"
                      @update:value="
                        (value: string) =>
                          setSlot(view.name, slot, { password: value })
                      "
                    />
                  </template>
                  <Input
                    v-if="form[view.name][slot].type === 'bearer'"
                    class="h-8 min-w-24 flex-1 text-xs"
                    type="password"
                    :value="form[view.name][slot].token"
                    :placeholder="
                      form[view.name][slot].stored
                        ? 'Token（已保存 · 留空保持）'
                        : 'Bearer token'
                    "
                    spellcheck="false"
                    autocomplete="new-password"
                    @update:value="
                      (value: string) =>
                        setSlot(view.name, slot, { token: value })
                    "
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div v-if="tokenRequired" class="space-y-1">
          <div class="text-sm font-medium">
            {{ props.reconfigure ? 'Setup token' : '首次启动 token' }}
          </div>
          <Input
            v-model:value="token"
            placeholder="见服务器日志或 DASHBOARD_SETUP_TOKEN"
            spellcheck="false"
          />
          <p class="text-xs text-muted-foreground">
            {{ props.reconfigure ? TOKEN_HINT_RECONFIGURE : TOKEN_HINT_FIRST }}
          </p>
        </div>

        <p v-if="saveError" class="text-sm text-red-600">{{ saveError }}</p>

        <div
          v-if="saveNotice"
          class="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
        >
          <span>{{ saveNotice }}</span>
          <button type="button" class="ml-2 underline" @click="finishSetup">
            仍要进入登录页
          </button>
        </div>

        <div class="flex justify-end gap-2">
          <Button :disabled="saving" @click="save">
            <Loader2 v-if="saving" class="mr-2 size-4 animate-spin" />
            保存并进入登录
          </Button>
        </div>
      </CardContent>
    </Card>
  </div>
</template>
