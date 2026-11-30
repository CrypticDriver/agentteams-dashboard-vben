import type { MockContext } from './context';
import type { ClockMode } from './state/clock';
import type { AutoReplyConfig } from './state/index';
import type { MockApp, MockEnv } from './types';

import { Hono } from 'hono';
import { cors } from 'hono/cors';

import { createContext, DEFAULT_AUTO_REPLY } from './context';
import { registerRoutes } from './routes/index';

export interface CreateMockAppOptions {
  /** 自动回复的缺省配置（reset 后恢复到它）。单测里把两个延迟调小。 */
  autoReply?: Partial<AutoReplyConfig>;
  /** 等价 `NEXT_PUBLIC_BASE_PATH`，如 `/dashboard`。`/__mock/*` 不带前缀。 */
  basePath?: string;
  /** `real`（缺省）或 `fixed`（时间冻结在 2026-01-15T08:00:00Z，响应可逐字节比较）。 */
  clock?: ClockMode;
  /**
   * 在内置路由之后、501 兜底之前追加路由。给单测用（例如临时挂一条走 `ctx.rbac` 的路由）；
   * 正式的业务路由请放进 `src/routes/**` 并在 `routes/index.ts` 汇总。
   */
  extend?: (ctx: MockContext) => void;
}

export interface MockAppInstance {
  /** hono 应用；单测里直接 `app.request('/api/…')`。 */
  app: MockApp;
  /** 路由上下文：单测可以直接读写 `ctx.state`、调 `ctx.reset()`。 */
  ctx: MockContext;
}

function normalizeBasePath(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (trimmed === '') return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/** 组装一个独立的模拟服务实例（每次调用都是一份全新的内存状态）。 */
export function createMockApp(
  options: CreateMockAppOptions = {},
): MockAppInstance {
  // strict: false —— 前端几乎所有请求都带尾斜杠，带不带都要直接应答（不能 308）。
  const app: MockApp = new Hono<MockEnv>({ strict: false });

  // 浏览器直连（不走 Vite 代理）时需要带 cookie 的跨域：回显 Origin + 允许凭据。
  app.use(
    '*',
    cors({
      origin: (origin) => origin,
      credentials: true,
      // 不列 allowHeaders：预检时原样回显浏览器要求的请求头（Authorization、
      // x-agentteams-homeserver、If-Match、If-None-Match … 以及后续域新增的头）。
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      exposeHeaders: [
        'ETag',
        'Content-Disposition',
        'Content-Range',
        'x-agentteams-auth-mode',
        // 渠道保存的「已持久化到对象存储」标记：跨源直连时前端要读得到。
        'x-agentteams-minio-persisted',
        'x-mock-fault',
      ],
      maxAge: 600,
    }),
  );

  const { ctx, installFallback } = createContext(app, {
    autoReply: { ...DEFAULT_AUTO_REPLY, ...options.autoReply },
    basePath: normalizeBasePath(options.basePath),
    clock: options.clock ?? 'real',
  });

  registerRoutes(app, ctx);
  options.extend?.(ctx);
  // 必须在所有路由之后：没人接的 /api/* 统一回 501 并记账。
  installFallback();

  return { app, ctx };
}
