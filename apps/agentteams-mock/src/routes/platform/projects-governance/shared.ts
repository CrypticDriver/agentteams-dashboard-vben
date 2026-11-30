import type { MockContext } from '../../../context';
import type { GovernanceSlice } from '../../../state/slices/governance';
import type { ProjectsSlice } from '../../../state/slices/projects';
import type { Ctx } from '../../../types';

import { json, text } from '../../../http/respond';

export function projectsOf(ctx: MockContext): ProjectsSlice {
  return ctx.state.projects;
}

export function governanceOf(ctx: MockContext): GovernanceSlice {
  return ctx.state.governance;
}

/**
 * 源 `proxyToAgentTeams` 给非流式响应补的头（上游 content-type 与透传头由调用方给）。
 * 流式响应（产物下载）只有第一项。
 */
export const NO_STORE = 'no-store, no-cache, must-revalidate, proxy-revalidate';

export function proxyHeaders(
  extra: Record<string, string> = {},
): Record<string, string> {
  return {
    ...extra,
    'cache-control': NO_STORE,
    pragma: 'no-cache',
    expires: '0',
  };
}

/** 上游（Controller）的 JSON 响应经代理回到浏览器。 */
export function proxied(
  c: Ctx,
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return json(c, body, status, proxyHeaders(headers));
}

/** 上游的纯文本响应经代理回到浏览器（content-type 原样）。 */
export function proxiedText(
  c: Ctx,
  body: string,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return text(c, body, status, proxyHeaders(headers));
}

/** 旧 Controller 没有这个端点：Go mux 的纯文本 404，代理原样透传。 */
export function upstreamNotFound(c: Ctx): Response {
  return proxiedText(c, '404 page not found\n', 404);
}

/** Controller 的错误体（`httputil.ErrorResponse`）。 */
export function upstreamMessage(
  c: Ctx,
  status: number,
  message: string,
): Response {
  return proxied(c, { message }, status);
}

/**
 * 源里各代理路由转发的查询串：去掉内部的 `controllerUrl`，其余原样（`URLSearchParams` 重新序列化）。
 * 返回 `''` 或 `'?a=b'`。
 */
export function forwardedQuery(c: Ctx): string {
  const forwarded = new URLSearchParams();
  for (const [key, value] of new URL(c.req.url).searchParams.entries()) {
    if (key === 'controllerUrl') continue;
    forwarded.append(key, value);
  }
  const qs = forwarded.toString();
  return qs ? `?${qs}` : '';
}

/**
 * 解析整数查询参数：缺省返回 `fallback`；不是十进制整数或越界返回 `undefined`（由路由回 400）。
 */
export function intInRange(
  value: string | undefined,
  min: number,
  max: number,
  fallback: number,
): number | undefined {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) return undefined;
  const parsed = Number(value);
  return parsed >= min && parsed <= max ? parsed : undefined;
}

export function isoNow(ctx: MockContext): string {
  return new Date(ctx.clock.now()).toISOString();
}

export function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function isTruthyFlag(value: string | undefined): boolean {
  return value === '1' || value === 'true';
}
