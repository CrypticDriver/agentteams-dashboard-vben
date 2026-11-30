import type { ContentfulStatusCode } from 'hono/utils/http-status';

import type { Ctx } from '../types';

/**
 * 响应助手。路由里统一用它们，而不是直接 `c.json()`：
 * - 状态码可以是普通 number（契约里有 501 / 599 这类 hono 类型不收的值）；
 * - body 可以是 unknown（状态切片里取出来的对象不需要再断言）。
 */
export function json(
  c: Ctx,
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return c.body(JSON.stringify(body), status as ContentfulStatusCode, {
    'content-type': 'application/json',
    ...headers,
  });
}

export function text(
  c: Ctx,
  body: string,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return c.body(body, status as ContentfulStatusCode, {
    'content-type': 'text/plain; charset=utf-8',
    ...headers,
  });
}

export function binary(
  c: Ctx,
  bytes: Uint8Array,
  headers: Record<string, string>,
  status = 200,
): Response {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return c.body(copy.buffer, status as ContentfulStatusCode, headers);
}

/** 读 JSON 请求体；不是合法 JSON 时返回 `undefined`（由路由决定回什么错）。 */
export async function readJson(c: Ctx): Promise<unknown> {
  try {
    const raw = await c.req.text();
    if (raw.trim() === '') return undefined;
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** 取路径参数（hono 已做 decodeURIComponent）；缺失时为空串。 */
export function param(c: Ctx, name: string): string {
  return c.req.param(name) ?? '';
}

/** 取查询参数；缺失或空串返回 `undefined`。 */
export function query(c: Ctx, name: string): string | undefined {
  const value = c.req.query(name);
  return value === undefined || value === '' ? undefined : value;
}

export function bearerToken(c: Ctx): string | undefined {
  const header = c.req.header('authorization');
  if (!header) return undefined;
  const token = header.replace(/^Bearer\s+/i, '').trim();
  return token === '' ? undefined : token;
}

/** `/api/agentteams/*` 与插件接口共用的 401 体（源工程 middleware 原文）。 */
export function unauthorized(c: Ctx): Response {
  return json(c, { error: 'Unauthorized' }, 401);
}
