import type { Ctx } from '../../../types';

import { json } from '../../../http/respond';

/** 源 `proxyToAgentTeams` 给每个缓冲响应（含上游错误）加的头。 */
export const PROXY_HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  pragma: 'no-cache',
  expires: '0',
};

/** 流式分支（文件字节读）只加这一个。 */
export const STREAM_HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
};

/** 经 `proxyToAgentTeams` 返回的 JSON（Controller 的响应体原样 + 防缓存头）。 */
export function proxied(
  c: Ctx,
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return json(c, body, status, { ...PROXY_HEADERS, ...headers });
}

/** 上游 204：源直接回一个不带任何头的 204。 */
export function noContent(c: Ctx): Response {
  return c.body(null, 204);
}

/** Controller 的 `{message}` 错误体。 */
export function controllerError(
  c: Ctx,
  status: number,
  message: string,
): Response {
  return proxied(c, { message }, status);
}

/**
 * 源 `isValidNameSegment`（lib/skill-package.ts）：非空、不是 `.` / `..`、
 * 不含分隔符、只有字母数字与 `._-` 且以字母数字开头。
 */
export function isValidNameSegment(value: string): boolean {
  if (value === '' || value === '.' || value === '..') return false;
  if (value.includes('/') || value.includes('\\')) return false;
  return /^[A-Z0-9][\w.-]*$/i.test(value);
}

export function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === 'string');
}
