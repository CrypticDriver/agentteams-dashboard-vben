import type { HttpBindings } from '@hono/node-server';
import type { Context, Hono } from 'hono';

/** 解析出的调用方身份（等价于源工程 middleware 注入的 x-agentteams-user* 头）。 */
export interface Identity {
  /** Dashboard 会话用户名（= Human CR 名 = Matrix localpart）。 */
  username: string;
  /** Dashboard 级别：3 管理员 / 2 可操作 / 1 只读；E8 场景下可能缺失。 */
  level: number | undefined;
  teams: string[];
  mode: 'controller-token' | 'disabled' | 'higress' | 'matrix' | 'stateless';
  matrixUserId?: string;
  sessionId?: string;
  higressSession: boolean;
}

export type IdentityResult =
  | { detail: string; kind: 'invalid' }
  | { detail: string; kind: 'unreachable' }
  | { identity: Identity; kind: 'ok' }
  | { kind: 'none' };

export interface MockVariables {
  /** `/api/agentteams/*` 守卫解析出的身份；其它前缀由路由自己解析。 */
  identity?: Identity;
  /** multipart 等非 JSON 请求由路由写入请求日志的摘要。 */
  logBody?: unknown;
  /** 去掉 base path 之后的路径（守卫与兜底路由用）。 */
  apiPath?: string;
}

export interface MockEnv {
  Bindings: Partial<HttpBindings>;
  Variables: MockVariables;
}

export type MockApp = Hono<MockEnv>;
export type Ctx = Context<MockEnv>;
export type Handler = (c: Ctx) => Promise<Response> | Response;

export type JsonObject = Record<string, unknown>;

export function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
