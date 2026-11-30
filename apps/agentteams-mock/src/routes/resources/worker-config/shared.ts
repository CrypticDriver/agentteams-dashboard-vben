import type { ContentfulStatusCode } from 'hono/utils/http-status';

import type { Ctx } from '../../../types';

import { proxyAuditPath } from '../../../http/registrar';
import { json } from '../../../http/respond';
import { isRecord } from '../../../types';

export const BASE = '/api/agentteams';

/** `proxyToAgentTeams` 给每个转发响应固定追加的头（盘点 03 §1.5）。 */
const PROXY_HEADERS: Record<string, string> = {
  'cache-control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  pragma: 'no-cache',
  expires: '0',
};

const NAME_PATTERN = /^[A-Z0-9][\w.-]*$/i;

/** 源 `isValidNameSegment`（`src/lib/skill-package.ts:36-48`）。 */
export function isValidNameSegment(segment: string): boolean {
  if (!segment) return false;
  if (segment === '.' || segment === '..') return false;
  if (segment.includes('/') || segment.includes('\\')) return false;
  return NAME_PATTERN.test(segment);
}

/**
 * BFF 自己的 400（名称 / 路径段 / 参数校验）：请求没到 Controller，
 * 所以同时声明「这次不记代理审计」。
 */
export function localFail(c: Ctx, error: string): Response {
  proxyAuditPath(c, null);
  return json(c, { error }, 400);
}

/** BFF 自身的 400（先于等级门）。 */
export function invalidWorkerName(c: Ctx): Response {
  return localFail(c, '非法 Worker 名');
}

/** 「Controller 的应答经 BFF 转发」：JSON 体 + 代理固定头。 */
export function upstream(
  c: Ctx,
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return json(c, body, status, { ...PROXY_HEADERS, ...headers });
}

/** 上游 204：空体。 */
export function upstreamNoContent(c: Ctx): Response {
  return c.body(null, 204 as ContentfulStatusCode, PROXY_HEADERS);
}

export function deepEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length &&
      left.every((item, index) => deepEqual(item, right[index]))
    );
  }
  if (isRecord(left) && isRecord(right)) {
    const keys = Object.keys(left);
    return (
      keys.length === Object.keys(right).length &&
      keys.every(
        (key) => Object.hasOwn(right, key) && deepEqual(left[key], right[key]),
      )
    );
  }
  return false;
}
