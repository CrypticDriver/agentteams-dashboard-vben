/**
 * 权限等级判断（会话标尺：3 管理员 / 2 团队成员 / 1 观察者——与 Human CRD 的
 * `permissionLevel` 相反）。纯界面便利层：真正的边界由服务端执行，按钮不设门时
 * 403 由调用处 toast 或把面板翻成只读。
 *
 * 原版没有全局 403 处理；这里只把各面板重复的"读/写收到 403 → 只读 + 提示"
 * 收成一个小工具，文案由调用处给（各面板措辞不同）。
 */
import type { ComputedRef, Ref } from 'vue';

import { computed, ref } from 'vue';

import { getSessionAdapter } from '@/core/session';

/** 管理员（L1）：全部 create/update/delete/manage。 */
export function isAdmin(level: null | number | undefined): boolean {
  return (level ?? 0) >= 3;
}

/** 操作者及以上：wake/sleep/ensure-ready、放行等。 */
export function canOperate(level: null | number | undefined): boolean {
  return (level ?? 0) >= 2;
}

export interface AccessState {
  canOperate: ComputedRef<boolean>;
  isAdmin: ComputedRef<boolean>;
  level: Readonly<Ref<number>>;
}

/** 响应式的当前等级与派生判断。 */
export function useAccess(): AccessState {
  const level = getSessionAdapter().useLevel();
  return {
    canOperate: computed(() => canOperate(level.value)),
    isAdmin: computed(() => isAdmin(level.value)),
    level,
  };
}

/** 服务端 403 响应体的几种形状（见盘点 01 §3.5）。 */
export interface ForbiddenBody {
  action?: string;
  detail?: string;
  errcode?: string;
  error?: string;
  l2_hint?: string;
  message?: string;
  observedLevel?: number;
  reason?: string;
  requiredLevel?: number;
  resourceName?: string;
  resourceType?: string;
  success?: boolean;
}

function statusOf(source: unknown): number | undefined {
  if (typeof source === 'number') return source;
  if (typeof source !== 'object' || source === null) return undefined;
  const status = (source as { status?: unknown }).status;
  return typeof status === 'number' ? status : undefined;
}

/** 是否为 403：接受状态码、`Response`、`ApiError` 等带数值 `status` 的对象。 */
export function isForbidden(source: unknown): boolean {
  return statusOf(source) === 403;
}

/** 从 403 响应体取可读文案：`l2_hint` > `error` > `message` > `detail`。 */
export function forbiddenText(body: unknown): null | string {
  if (typeof body === 'string') return body.trim() || null;
  if (typeof body !== 'object' || body === null) return null;
  const data = body as ForbiddenBody;
  for (const value of [data.l2_hint, data.error, data.message, data.detail]) {
    if (typeof value === 'string' && value) return value;
  }
  return null;
}

/** 读 403 的 `Response` 体并取文案；读不到返回 null。不消耗原响应（读克隆）。 */
export async function readForbiddenText(
  response: Response,
): Promise<null | string> {
  try {
    const text = await response.clone().text();
    if (!text) return null;
    try {
      return forbiddenText(JSON.parse(text));
    } catch {
      return text;
    }
  } catch {
    return null;
  }
}

export interface ReadOnlyOn403 {
  /** 403 时翻成只读并返回 true（可附提示文案）；其它状态不动并返回 false。 */
  mark(source: unknown, reason?: null | string): boolean;
  /** 当前是否因 403 处于只读。 */
  readOnly: Ref<boolean>;
  /** 最近一次 403 的提示文案。 */
  reason: Ref<null | string>;
  reset(): void;
}

/** 面板级"接口 403 → 只读"状态。 */
export function useReadOnlyOn403(): ReadOnlyOn403 {
  const readOnly = ref(false);
  const reason = ref<null | string>(null);
  return {
    mark(source, text) {
      if (!isForbidden(source)) return false;
      readOnly.value = true;
      if (text !== undefined) reason.value = text;
      return true;
    },
    readOnly,
    reason,
    reset() {
      readOnly.value = false;
      reason.value = null;
    },
  };
}
