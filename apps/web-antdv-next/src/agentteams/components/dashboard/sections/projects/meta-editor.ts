import type { MetaValidationError } from '@/lib/meta-api';

import { META_MAX_BYTES } from '@/lib/meta-api';

export type MetaKind = 'project' | 'task';

export const VALIDATION_TEXT: Record<MetaValidationError, string> = {
  empty: 'meta 不能为空（清空请用空对象 {}）',
  invalid_json: '不是合法 JSON，无法保存',
  not_object: 'meta 必须是 JSON 对象（不接受数组/标量）',
  oversize: `内容超过 ${META_MAX_BYTES / 1024} KiB，已拒绝保存（请精简）`,
};

export interface Notice {
  text: string;
  tone: 'error' | 'ok' | 'warn';
}

export const NOTICE_TONE: Record<Notice['tone'], string> = {
  ok: 'text-status-done',
  warn: 'text-status-waiting',
  error: 'text-status-failed',
};

export type Phase = 'error' | 'loading' | 'ready';

// 405/404 → 该目标本会话内不再渲染入口（组件重挂载也保持隐藏）。
export const unsupportedMetaTargets = new Set<string>();
export const targetKey = (kind: MetaKind, id: string) => `${kind}:${id}`;
