import type { HttpBindings } from '@hono/node-server';

import type { MockClock } from '../state/clock';
import type { MockState } from '../state/index';
import type { Ctx, Handler, MockApp } from '../types';
import type { FaultRegistry } from './faults';
import type { RequestLog, UnimplementedLog } from './request-log';

import {
  isAuditedMethod,
  recordProxyAudit,
} from '../state/slices/governance/audit';
import { HttpError } from './errors';
import { guardAgentteams, wasRbacDenied } from './guards';
import { probeUserId } from './identity';
import { json } from './respond';

export type HttpMethod = 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT';

export interface RouteOptions {
  /**
   * `'proxy'`：该路由在源工程里经 `proxyToAgentTeams` 转发。写请求（POST / PUT / PATCH / DELETE）
   * 处理完后由管线自动追加一条本地审计（盘点 03 §1.7 / 04 §1.3），路由自己不用记。
   * BFF 本地实现的路由不要标。
   */
  audit?: 'proxy';
  /**
   * 路由名：请求日志的 `route` 字段、故障规则 `match.route` 的匹配对象。
   * 缺省为 `"<METHOD> <路径模式>"`；建议起 `<域>.<资源>.<动作>` 形式的名字（如 `workers.list`）。
   */
  name?: string;
}

export interface RegisteredRoute {
  method: HttpMethod;
  name: string;
  path: string;
}

/**
 * 业务路由注册器。**所有 `/api/*` 路由都必须经它注册**（不要直接 `app.get`），
 * 这样每个请求自动获得：请求日志、故障注入、`/api/agentteams/*` 的登录守卫、统一的异常转换。
 * 路径按 hono 语法写、不带尾斜杠（带 / 不带尾斜杠都会命中）。
 */
export interface ApiRegistrar {
  /**
   * 注册「每个业务请求进 handler 之前」的钩子（在故障注入之后、登录守卫之前，同步执行）。
   * 用途：按模拟时钟到期的延迟迁移（Worker 创建 / 唤醒 / 删除落地）要在**任何域**的请求
   * 读到主表之前落地，而不是只在主表自己的路由里落地。钩子不拿请求、不产生响应。
   */
  beforeEach(hook: () => void): void;
  delete(path: string, handler: Handler, options?: RouteOptions): void;
  get(path: string, handler: Handler, options?: RouteOptions): void;
  patch(path: string, handler: Handler, options?: RouteOptions): void;
  post(path: string, handler: Handler, options?: RouteOptions): void;
  put(path: string, handler: Handler, options?: RouteOptions): void;
  /** 已注册的路由表（`GET /__mock/routes`）。 */
  routes(): RegisteredRoute[];
}

export interface PipelineDeps {
  basePath: string;
  clock: MockClock;
  faults: FaultRegistry;
  requests: RequestLog;
  state: MockState;
  unimplemented: UnimplementedLog;
}

export const UNIMPLEMENTED_ROUTE = 'unimplemented';
export const METHOD_NOT_ALLOWED_ROUTE = 'method-not-allowed';

/**
 * 源（Next.js App Router）里 route 文件存在但没导出这个方法时的应答：405、空 body。
 * 已注册路径上的其它方法由 `installFallback` 统一这样回；个别「静态段压过动态段」的情形
 * （如 `mcps/test` 之于 `mcps/[name]`）由路由自己调它。
 */
export function methodNotAllowed(): Response {
  return new Response(null, { status: 405 });
}

/** 去掉 base path 与尾斜杠之后的路径。 */
function apiPathOf(c: Ctx, basePath: string): string {
  let path = c.req.path;
  if (basePath && path.startsWith(`${basePath}/`)) {
    path = path.slice(basePath.length);
  }
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path;
}

async function loggedBody(c: Ctx): Promise<unknown> {
  if (c.req.method === 'GET' || c.req.method === 'HEAD') return undefined;
  const contentType = c.req.header('content-type') ?? '';
  if (!contentType.includes('application/json')) return undefined;
  // hono 会缓存请求体，路由里再读一次 `c.req.json()` / `text()` 不受影响。
  const raw = await c.req.text();
  if (raw === '') return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

/**
 * 断开连接而不写响应（`drop` / `lost-response` 故障）。
 * 只有在 @hono/node-server 下才拿得到底层 socket；`app.request()`（单测）里退化为
 * `599` + `x-mock-fault: drop`，测试按这个标记断言。
 */
function dropConnection(c: Ctx): Response {
  const bindings = c.env as Partial<HttpBindings> | undefined;
  bindings?.incoming?.socket.destroy();
  return new Response(null, {
    status: 599,
    headers: { 'x-mock-fault': 'drop' },
  });
}

/** `{ audit: 'proxy' }` 路由对「记到审计里的上游路径」的改写；null = 这次请求没到上游。 */
const proxyAuditOverrides = new WeakMap<Request, null | string>();

/**
 * `{ audit: 'proxy' }` 路由用：声明这次请求实际转发到的上游路径。
 * - 缺省（不调用）：BFF 路径把 `/api/agentteams/` 换成 `/api/v1/`，不带查询串；
 * - 传字符串：源里上游路径与 BFF 路径不同、或带着转发的查询串时用（审计的
 *   `entity_name` / `details` 取的就是这条路径）；
 * - 传 `null`：请求在 BFF 本地就结束了（校验 400 等），没有到上游，不记审计。
 */
export function proxyAuditPath(c: Ctx, upstreamPath: null | string): void {
  proxyAuditOverrides.set(c.req.raw, upstreamPath);
}

function defaultUpstreamPath(path: string): string {
  const prefix = '/api/agentteams/';
  return path.startsWith(prefix)
    ? `/api/v1/${path.slice(prefix.length)}`
    : path;
}

/**
 * 代理写请求的自动审计（盘点 03 §1.7 / 04 §1.3）：拿到上游响应（任何状态码）之后记一条。
 * 不记的情况：非写方法、被等级权限拒绝、Controller 不可达（没有上游响应）、
 * 路由声明没到上游、没有身份、上游路径在免记名单里。
 */
function auditProxied(
  deps: PipelineDeps,
  c: Ctx,
  path: string,
  status: number,
): void {
  const method = c.req.method;
  if (!isAuditedMethod(method) || wasRbacDenied(c)) return;
  if (!deps.state.system.controller.healthy) return;
  const override = proxyAuditOverrides.get(c.req.raw);
  if (override === null) return;
  recordProxyAudit(
    deps.state,
    deps.clock.now(),
    c.get('identity'),
    method,
    override ?? defaultUpstreamPath(path),
    status,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function createRegistrar(
  app: MockApp,
  deps: PipelineDeps,
): {
  api: ApiRegistrar;
  /**
   * 在所有业务路由之后调用：已注册路径上的其它方法回 405，
   * 剩下的 `/api/*`（mock 里根本没有这条路径）回 501 兜底并记账。
   */
  installFallback(): void;
} {
  const registered: RegisteredRoute[] = [];
  const beforeHooks: (() => void)[] = [];

  const pipeline =
    (
      name: string,
      handler: Handler,
      unimplemented: boolean,
      audit: RouteOptions['audit'] = undefined,
    ) =>
    async (c: Ctx): Promise<Response> => {
      const path = apiPathOf(c, deps.basePath);
      c.set('apiPath', path);
      const method = c.req.method;
      const userId = probeUserId(deps.state, c);
      const roomId = c.req.param('roomId');
      const body = await loggedBody(c);
      const entry = deps.requests.begin({
        ts: deps.clock.now(),
        method,
        route: name,
        path,
        ...(roomId ? { room_id: roomId } : {}),
        ...(userId === undefined ? {} : { user_id: userId }),
        query: c.req.query(),
        ...(body === undefined ? {} : { body }),
      });
      const done = (response: Response): Response => {
        const summary = c.get('logBody');
        if (summary !== undefined && entry.body === undefined) {
          entry.body = summary;
        }
        entry.status = response.status;
        return response;
      };

      try {
        const rule = deps.faults.hit({
          route: name,
          path,
          method,
          ...(roomId ? { room_id: roomId } : {}),
          ...(userId === undefined ? {} : { user_id: userId }),
        });
        let loseResponse = false;
        if (rule) {
          entry.fault = rule.id;
          switch (rule.action) {
            case 'delay': {
              await sleep(rule.delay_ms);
              break;
            }
            case 'drop': {
              return done(dropConnection(c));
            }
            case 'hang': {
              await deps.faults.waitRelease(rule, c.req.raw.signal);
              break;
            }
            case 'lost-response': {
              loseResponse = true;
              break;
            }
            case 'status': {
              return done(json(c, rule.body, rule.status));
            }
          }
        }

        for (const hook of beforeHooks) hook();

        // 未实现的路径直接 501（先于登录守卫，方便一眼看出「是 mock 没做」而不是「没登录」）。
        const denied =
          !unimplemented &&
          (path === '/api/agentteams' || path.startsWith('/api/agentteams/'))
            ? guardAgentteams(deps.state, c, path)
            : null;
        const response = denied ?? (await handler(c));
        if (audit === 'proxy' && !denied) {
          auditProxied(deps, c, path, response.status);
        }
        const identity = c.get('identity');
        if (identity?.mode === 'disabled' || identity?.mode === 'stateless') {
          response.headers.set('x-agentteams-auth-mode', identity.mode);
        }
        if (loseResponse) {
          done(response);
          return dropConnection(c);
        }
        return done(response);
      } catch (error) {
        if (error instanceof HttpError) {
          if (audit === 'proxy') auditProxied(deps, c, path, error.status);
          return done(json(c, error.body, error.status));
        }
        const detail = error instanceof Error ? error.message : String(error);
        return done(json(c, { error: 'mock internal error', detail }, 500));
      }
    };

  const register = (
    method: HttpMethod,
    path: string,
    handler: Handler,
    options: RouteOptions = {},
  ) => {
    const name = options.name ?? `${method} ${path}`;
    registered.push({ method, path, name });
    const wrapped = pipeline(name, handler, false, options.audit);
    app.on(method, path, wrapped);
    if (deps.basePath) app.on(method, `${deps.basePath}${path}`, wrapped);
  };

  const api: ApiRegistrar = {
    beforeEach: (hook) => {
      beforeHooks.push(hook);
    },
    delete: (path, handler, options) =>
      register('DELETE', path, handler, options),
    get: (path, handler, options) => register('GET', path, handler, options),
    patch: (path, handler, options) =>
      register('PATCH', path, handler, options),
    post: (path, handler, options) => register('POST', path, handler, options),
    put: (path, handler, options) => register('PUT', path, handler, options),
    routes: () => registered.map((route) => ({ ...route })),
  };

  const installFallback = () => {
    // 已注册路径上没注册的方法：源里 route 文件在、方法没导出 → 405 空 body（不算「mock 没做」，
    // 不进 /__mock/unimplemented）。登录守卫照常先行（源的 middleware 先于路由）。
    // 排在所有业务路由之后注册，所以只有没人接的方法才会落到这里；
    // OPTIONS 到不了这里（全局 CORS 中间件统一回 204）。
    const notAllowed = pipeline(
      METHOD_NOT_ALLOWED_ROUTE,
      () => methodNotAllowed(),
      false,
    );
    for (const path of new Set(registered.map((route) => route.path))) {
      app.all(path, notAllowed);
      if (deps.basePath) app.all(`${deps.basePath}${path}`, notAllowed);
    }

    const fallback = pipeline(
      UNIMPLEMENTED_ROUTE,
      (c) => {
        const path = c.get('apiPath') ?? c.req.path;
        deps.unimplemented.record(c.req.method, path, deps.clock.now());
        return json(
          c,
          {
            error: `mock: ${c.req.method} ${path} is not implemented`,
            code: 'MOCK_UNIMPLEMENTED',
            method: c.req.method,
            path,
          },
          501,
        );
      },
      true,
    );
    app.all('/api/*', fallback);
    if (deps.basePath) app.all(`${deps.basePath}/api/*`, fallback);
  };

  return { api, installFallback };
}
