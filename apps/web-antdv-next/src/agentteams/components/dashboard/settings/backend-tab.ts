// Settings > 后端 tab 的纯数据部分（类型 + 表单 ↔ 请求的换算）。原版写在
// `backend-tab.tsx` 里、不导出；SFC 不能放这些，按约定拆到同名 `.ts`。
import {
  BACKEND_LABELS,
  BACKEND_NAMES,
  EMBEDDED_DEFAULTS,
} from '@/lib/backend-names';

/**
 * 脱敏占位（与服务端 REDACTED_SECRET 同值）：秘密字段留空 + 该槽位已有
 * 同类型凭据 → 发送 '***'，服务端按槽位继承旧秘密。
 */
export const REDACTED_SECRET = '***';
export const STORED_HINT = '已保存 · 留空保持';

export type AuthType = 'basic' | 'bearer' | 'none';
export type SlotName = 'external' | 'internal';

export const SLOT_NAMES = ['internal', 'external'] as const;

interface EntryAuth {
  password?: string;
  token?: string;
  type?: string;
  username?: string;
}

export type AddressEntry = string | { auth?: EntryAuth; url?: string };

export interface SlotForm {
  url: string;
  authType: AuthType;
  username: string;
  password: string;
  token: string;
  /** 该槽位已保存的凭据类型（秘密被服务端脱敏回显，前端只留占位）。 */
  storedType: 'basic' | 'bearer' | null;
}

export interface BackendForm {
  internal: SlotForm;
  external: SlotForm;
}

export interface BackendsState {
  configured: boolean;
  backends: Record<string, { candidates: string[]; configured: boolean }>;
  /** 逐地址条目（服务端 redactBackends）：string 或 {url, auth}（秘密 '***'）。 */
  entries?: Record<
    string,
    { external?: AddressEntry; internal?: AddressEntry }
  >;
  /** 旧字符串投影（仅 session；entries 缺失时的兜底）。 */
  config?: Record<string, { external?: string; internal?: string }>;
  effective?: Record<string, string>;
  embedded?: {
    defaults: Record<string, string | undefined>;
    healthy: null | Record<string, boolean>;
  };
}

export interface TestRow {
  url: string;
  ok: boolean;
  httpOk: boolean;
  ms: null | number;
  detail: string;
}

/** 保存/测试请求里的槽位：纯 URL（服务自身认证）或带凭据的对象。 */
export type DraftAuth =
  | { password: string; type: 'basic'; username: string }
  | { token: string; type: 'bearer' };
export type DraftSlot = string | { auth: DraftAuth; url: string };
export interface DraftAddrs {
  internal?: DraftSlot;
  external?: DraftSlot;
}

export function emptySlot(url = ''): SlotForm {
  return {
    url,
    authType: 'none',
    username: '',
    password: '',
    token: '',
    storedType: null,
  };
}

/**
 * entries 槽位 → 表单：secret 永远不回填（服务端只回 '***'），凭据类型 +
 * 用户名用来还原「认证方式」和占位提示。
 */
export function slotFromEntry(entry: AddressEntry | undefined): SlotForm {
  if (!entry) return emptySlot();
  if (typeof entry === 'string') return emptySlot(entry);
  const url = entry.url ?? '';
  const auth = entry.auth;
  if (auth?.type === 'basic') {
    return {
      url,
      authType: 'basic',
      username: auth.username ?? '',
      password: '',
      token: '',
      storedType: 'basic',
    };
  }
  if (auth?.type === 'bearer') {
    return {
      url,
      authType: 'bearer',
      username: '',
      password: '',
      token: '',
      storedType: 'bearer',
    };
  }
  return emptySlot(url);
}

export function initialFields(
  state: BackendsState,
  prefillEmbedded: boolean,
): Record<string, BackendForm> {
  const out: Record<string, BackendForm> = {};
  for (const name of BACKEND_NAMES) {
    const entries = state.entries?.[name];
    const legacy = state.config?.[name];
    const internal = slotFromEntry(entries?.internal ?? legacy?.internal);
    const external = slotFromEntry(entries?.external ?? legacy?.external);
    // F-3 / 需求 2.4: an empty `internal` slot paired with a healthy embedded
    // probe gets prefilled with EMBEDDED_DEFAULTS — editable (the operator can
    // overwrite before saving). Required backends always get the default so
    // the slot never stays blank in the standard embedded install. `external`
    // stays empty (no auto-fallback for the operator's wide-area address).
    // A reload after saving never re-prefills: a deliberately cleared slot
    // must stay cleared.
    if (
      prefillEmbedded &&
      !internal.url.trim() &&
      state.embedded?.healthy?.[name] === true &&
      EMBEDDED_DEFAULTS[name]
    ) {
      internal.url = EMBEDDED_DEFAULTS[name] ?? '';
    }
    out[name] = { internal, external };
  }
  return out;
}

/**
 * 表单槽位 → 请求槽位。认证方式为「服务自身认证」= 纯 URL 字符串（服务端
 * 据此清除该槽位旧凭据）；Basic/Bearer 保留对象形态。秘密留空且该槽位已有
 * 同类型凭据时发 '***'（保留旧值）。
 */
export function slotPayload(slot: SlotForm): DraftSlot | null {
  const url = slot.url.trim();
  if (!url) return null;
  if (slot.authType === 'basic') {
    const password =
      slot.password || (slot.storedType === 'basic' ? REDACTED_SECRET : '');
    return {
      url,
      auth: { type: 'basic', username: slot.username.trim(), password },
    };
  }
  if (slot.authType === 'bearer') {
    const token =
      slot.token || (slot.storedType === 'bearer' ? REDACTED_SECRET : '');
    return { url, auth: { type: 'bearer', token } };
  }
  return url;
}

export function buildDraft(
  fields: Record<string, BackendForm>,
): Record<string, DraftAddrs> {
  const out: Record<string, DraftAddrs> = {};
  for (const [name, form] of Object.entries(fields)) {
    const internal = slotPayload(form.internal);
    const external = slotPayload(form.external);
    if (internal || external) {
      out[name] = {
        ...(internal ? { internal } : {}),
        ...(external ? { external } : {}),
      };
    }
  }
  return out;
}

/**
 * 保存前的可读校验：选了 Basic/Bearer 但秘密和已存凭据都没有时，服务端只会
 * 把该槽位静默降级成纯 URL（凭据丢失的旧缺陷换了个入口）。这里先拦住。
 * 返回第一条错误文案，null = 通过。
 */
export function validateDraft(
  fields: Record<string, BackendForm>,
): null | string {
  for (const name of BACKEND_NAMES) {
    const form = fields[name];
    if (!form) continue;
    for (const slot of SLOT_NAMES) {
      const slotForm = form[slot];
      const label = `${BACKEND_LABELS[name]} ${slot === 'internal' ? '内网' : '外网'}`;
      if (slotForm.authType === 'basic') {
        if (!slotForm.username.trim()) {
          return `${label}：Basic 认证需要填写用户名。`;
        }
        if (!slotForm.password && slotForm.storedType !== 'basic') {
          return `${label}：请填写网关密码（或切回「服务自身认证」）。`;
        }
      }
      if (
        slotForm.authType === 'bearer' &&
        !slotForm.token &&
        slotForm.storedType !== 'bearer'
      ) {
        return `${label}：请填写网关 Bearer token（或切回「服务自身认证」）。`;
      }
    }
  }
  return null;
}

export const AUTH_OPTIONS: Array<{ label: string; value: AuthType }> = [
  { value: 'none', label: '服务自身认证' },
  { value: 'basic', label: 'Basic' },
  { value: 'bearer', label: 'Bearer' },
];
