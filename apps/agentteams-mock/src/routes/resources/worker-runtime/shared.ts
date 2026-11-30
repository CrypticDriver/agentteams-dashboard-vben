import type { MockContext } from '../../../context';
import type { WorkerLookup } from '../../../state/resource-lookup';
import type { WorkerRuntimeRecord } from '../../../state/slices/worker-runtime/types';
import type { Ctx } from '../../../types';

import { json, param } from '../../../http/respond';
import { findWorker } from '../../../state/resource-lookup';
import { ensureWorker } from '../../../state/slices/worker-runtime/store';

export const BASE = '/api/agentteams';
export const WORKER = `${BASE}/workers/:name`;
export const TEAM = `${BASE}/teams/:name`;

/** `proxyToAgentTeams` 给每个转发响应固定追加的头（盘点 03 §1.5）。 */
const PROXY_HEADERS: Record<string, string> = {
  'cache-control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  pragma: 'no-cache',
  expires: '0',
};

const NAME_PATTERN = /^[A-Z0-9][\w.-]*$/i;

/** 源 `isValidNameSegment`（`src/lib/skill-package.ts`）。 */
export function isValidNameSegment(segment: string): boolean {
  if (!segment) return false;
  if (segment === '.' || segment === '..') return false;
  if (segment.includes('/') || segment.includes('\\')) return false;
  return NAME_PATTERN.test(segment);
}

/** BFF 自生的 `{ error }`（不带代理头）。 */
export function fail(c: Ctx, error: string, status: number): Response {
  return json(c, { error }, status);
}

export function invalidWorkerName(c: Ctx): Response {
  return fail(c, '非法 Worker 名', 400);
}

export function invalidTeamName(c: Ctx): Response {
  return fail(c, '非法 Team 名', 400);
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

export function workerNotFound(c: Ctx): Response {
  return upstream(c, { message: 'worker not found' }, 404);
}

/** 直连 MinIO 的路由在没配桶时的应答。 */
export function minioMissing(c: Ctx): Response {
  return fail(c, 'MinIO 未配置', 503);
}

/** 等价 `searchParams.get(name) ?? ''`：缺失与空串都是 `''`。 */
export function rawQuery(c: Ctx, name: string): string {
  return c.req.query(name) ?? '';
}

export interface WorkerTarget {
  record: WorkerRuntimeRecord;
  worker: WorkerLookup;
}

/**
 * 代理类路由的公共前置：Controller 不可达 → 502；Worker 不存在 → 404；
 * 否则给出 Worker 与它的运行面记录（首次访问时懒创建）。
 */
export function proxyTarget(ctx: MockContext, c: Ctx): Response | WorkerTarget {
  const down = ctx.controllerDown(c);
  if (down) return down;
  const worker = findWorker(ctx.state, param(c, 'name'));
  if (!worker) return workerNotFound(c);
  return { worker, record: ensureWorker(ctx.state, worker) };
}

// ---------------------------------------------------------------------------
// 敏感文件（源 `src/lib/sensitive-files.ts`）
// ---------------------------------------------------------------------------

const SENSITIVE_PATTERNS: readonly RegExp[] = [
  /^\.hermes\/config\.yaml$/,
  /^\.ssh\//,
  /^credentials$/,
  /^credentials\//,
  /^credentials\.ya?ml$/,
  /^(?:worker|service-account)\.token$/,
  /^openclaw\.json$/,
  /\.lock$/,
];

/** `name` = basename，`rel` = 相对工作区 / Worker 根的路径；任一命中即敏感。 */
export function isSensitiveFileName(name: string, rel: string): boolean {
  return SENSITIVE_PATTERNS.some(
    (pattern) => pattern.test(rel) || pattern.test(name),
  );
}

/** 对象键版：basename、全键、以及每一级后缀路径逐个测。 */
export function isSensitiveObjectKey(key: string): boolean {
  const segments = key.split('/');
  const base = segments.at(-1) || key;
  if (isSensitiveFileName(base, key)) return true;
  for (let index = 1; index < segments.length - 1; index += 1) {
    const suffix = segments.slice(index).join('/');
    if (isSensitiveFileName(segments[index] ?? '', suffix)) return true;
  }
  return false;
}
