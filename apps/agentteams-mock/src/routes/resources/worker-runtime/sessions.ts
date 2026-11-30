import type { MockContext } from '../../../context';
import type { Ctx, JsonObject } from '../../../types';
import type { WorkerTarget } from './shared';

import { json, param, query } from '../../../http/respond';
import {
  isOffline,
  isQwenpaw,
} from '../../../state/slices/worker-runtime/store';
import {
  fail,
  invalidWorkerName,
  isValidNameSegment,
  proxyTarget,
  upstream,
  WORKER,
} from './shared';

/**
 * 盘点 03 §5.2–§5.4：会话、检查点、Worker 自注册 MCP。全部只读薄代理，
 * 没有 BFF 等级门、没有审计；数据来自 `workerRuntime.workers[name]`。
 */

const CHAT_ID = /^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?$/;

/** 非 qwenpaw 的 Worker 没有这些端点：Controller 回 FastAPI 风格的 404。 */
function qwenpawTarget(ctx: MockContext, c: Ctx): Response | WorkerTarget {
  const target = proxyTarget(ctx, c);
  if (target instanceof Response) return target;
  if (!isQwenpaw(target.worker)) {
    return upstream(c, { detail: 'Not Found' }, 404);
  }
  return target;
}

function own<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

// ---------------------------------------------------------------------------
// §5.2 Chats
// ---------------------------------------------------------------------------

function listChats(ctx: MockContext, c: Ctx): Response {
  const name = param(c, 'name');
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  const target = qwenpawTarget(ctx, c);
  if (target instanceof Response) return target;
  // Worker 没在运行：没有可见会话。
  if (isOffline(ctx.state, name)) return upstream(c, []);
  return upstream(c, target.record.chats.list);
}

interface ChatTarget {
  chatId: string;
  detail: JsonObject;
  offline: boolean;
}

function chatTarget(ctx: MockContext, c: Ctx): ChatTarget | Response {
  const name = param(c, 'name');
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  const chatId = param(c, 'chatId');
  if (!chatId || !CHAT_ID.test(chatId)) return fail(c, '非法会话 ID', 400);
  const target = qwenpawTarget(ctx, c);
  if (target instanceof Response) return target;
  const detail = own(target.record.chats.detail, chatId);
  if (!detail) {
    return upstream(c, { detail: `Chat not found: ${chatId}` }, 404);
  }
  return { chatId, detail, offline: isOffline(ctx.state, name) };
}

/** Worker 没在运行时，原本 `running` 的会话读成 `idle`。 */
function statusOf(target: ChatTarget): string {
  const status =
    typeof target.detail.status === 'string' ? target.detail.status : 'idle';
  return target.offline ? 'idle' : status;
}

function chatDetail(ctx: MockContext, c: Ctx): Response {
  const target = chatTarget(ctx, c);
  if (target instanceof Response) return target;
  return upstream(c, { ...target.detail, status: statusOf(target) });
}

function chatStatus(ctx: MockContext, c: Ctx): Response {
  const target = chatTarget(ctx, c);
  if (target instanceof Response) return target;
  return upstream(c, { status: statusOf(target) });
}

// ---------------------------------------------------------------------------
// §5.3 Checkpoints
// ---------------------------------------------------------------------------

function checkpoints(ctx: MockContext, c: Ctx, sub: string): Response {
  const name = param(c, 'name');
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  if (sub !== 'graph' && sub !== 'status') {
    return fail(c, `不支持的子路径：${sub}`, 400);
  }
  const target = qwenpawTarget(ctx, c);
  if (target instanceof Response) return target;
  if (isOffline(ctx.state, name)) {
    return upstream(c, { error: 'worker not running' }, 502);
  }
  const record = target.record.checkpoints;
  if (sub === 'status') return upstream(c, record.status);

  const limit = Number.parseInt(query(c, 'limit') ?? '', 10);
  const { nodes, summary } = record.graph;
  if (Number.isInteger(limit) && limit > 0 && nodes.length > limit) {
    return upstream(c, {
      nodes: nodes.slice(0, limit),
      summary,
      truncated: true,
    });
  }
  return upstream(c, { nodes, summary });
}

// ---------------------------------------------------------------------------
// §5.4 MCP
// ---------------------------------------------------------------------------

function workerMcp(ctx: MockContext, c: Ctx): Response {
  const name = param(c, 'name');
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  const target = proxyTarget(ctx, c);
  if (target instanceof Response) return target;
  if (!isQwenpaw(target.worker)) {
    // 上游非 200 原样透传；面板把它当「该运行时不支持自注册 MCP」。
    return upstream(
      c,
      {
        message: `mcp listing is not supported for runtime ${target.worker.runtime}`,
      },
      400,
    );
  }
  const items = isOffline(ctx.state, name) ? [] : target.record.mcp;
  // 200 时 BFF 自己拼装应答（不是透传），所以不带代理头。
  return json(c, { available: true, worker: name, items });
}

export function registerSessions(ctx: MockContext): void {
  ctx.api.get(`${WORKER}/chats`, (c) => listChats(ctx, c), {
    name: 'workerRuntime.chats.list',
  });
  ctx.api.get(`${WORKER}/chats/:chatId/status`, (c) => chatStatus(ctx, c), {
    name: 'workerRuntime.chats.status',
  });
  ctx.api.get(`${WORKER}/chats/:chatId`, (c) => chatDetail(ctx, c), {
    name: 'workerRuntime.chats.get',
  });

  ctx.api.get(
    `${WORKER}/checkpoints/status`,
    (c) => checkpoints(ctx, c, 'status'),
    { name: 'workerRuntime.checkpoints.status' },
  );
  ctx.api.get(
    `${WORKER}/checkpoints/graph`,
    (c) => checkpoints(ctx, c, 'graph'),
    { name: 'workerRuntime.checkpoints.graph' },
  );
  ctx.api.get(
    `${WORKER}/checkpoints/:sub`,
    (c) => checkpoints(ctx, c, param(c, 'sub')),
    { name: 'workerRuntime.checkpoints.unsupported' },
  );

  ctx.api.get(`${WORKER}/mcp`, (c) => workerMcp(ctx, c), {
    name: 'workerRuntime.mcp.list',
  });
}
