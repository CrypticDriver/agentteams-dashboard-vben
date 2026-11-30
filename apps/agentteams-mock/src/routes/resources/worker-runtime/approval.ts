import type { MockContext } from '../../../context';
import type { ApprovalRecord } from '../../../state/slices/worker-runtime/types';
import type { Ctx } from '../../../types';

import { proxyAuditPath } from '../../../http/registrar';
import { json, param, readJson } from '../../../http/respond';
import { findWorker } from '../../../state/resource-lookup';
import { recordProxyAudit } from '../../../state/slices/governance';
import {
  ensureWorker,
  isQwenpaw,
} from '../../../state/slices/worker-runtime/store';
import { isRecord } from '../../../types';
import { fail, invalidWorkerName, isValidNameSegment, WORKER } from './shared';

/**
 * 盘点 03 §5.5：工具执行安全级别（`workers/[name]/approval/route.ts`）。
 *
 * 源是「REST 平面优先、Docker 平面兜底」的双平面；mock 只模拟 REST 平面
 * （`AGENTTEAMS_APPROVAL_DOCKER_PLANE` 视为未开启），应答全部是 BFF 自己拼的 JSON。
 */

const ENDPOINT_MISSING_HINT =
  '审批端点未上线（Controller 升级含 #1216 审批端点后自动开放）';
const L2_READ_HINT =
  'L2 账号无权限读取（需 L1 管理员凭据；Controller 升级含 #1216 审批端点后自动开放）';
const DOCKER_PLANE_HINT =
  '；如需旧版通道可启用 AGENTTEAMS_APPROVAL_DOCKER_PLANE=1';
const NOT_VISIBLE = 'Worker 不存在或无权限访问';
const FORBIDDEN = '无权限设置该级别（L2 不能设 OFF；team leader 只读）';
const APPROVAL_LEVELS = ['STRICT', 'SMART', 'AUTO', 'OFF'];

/** 源 `isL1Session`：没有会话，或会话凭据不是 matrix（Human 身份）。 */
function isL1Session(ctx: MockContext, c: Ctx): boolean {
  return ctx.identity(c)?.mode !== 'matrix';
}

type RestResult =
  | { kind: 'missing' }
  | { kind: 'ok'; record: ApprovalRecord }
  | { kind: 'unknown' }
  | { kind: 'unreachable' };

/** Controller 的 `/api/v1/workers/{name}/approval` 会怎么答。 */
function restPlane(ctx: MockContext, name: string): RestResult {
  if (!ctx.state.system.controller.healthy) return { kind: 'unreachable' };
  const worker = findWorker(ctx.state, name);
  if (!worker) return { kind: 'unknown' };
  const record = ensureWorker(ctx.state, worker).approval;
  // 审批面只有 qwenpaw 有；其它 runtime 与「旧 Controller」同样是 404。
  if (!isQwenpaw(worker) || record.mode === 'endpoint-missing') {
    return { kind: 'missing' };
  }
  return { kind: 'ok', record };
}

function getApproval(ctx: MockContext, c: Ctx): Response {
  const name = param(c, 'name');
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  const rest = restPlane(ctx, name);
  switch (rest.kind) {
    case 'missing': {
      return json(
        c,
        { error: ENDPOINT_MISSING_HINT, l2_hint: ENDPOINT_MISSING_HINT },
        403,
      );
    }
    case 'ok': {
      return json(c, {
        approval_level: rest.record.level.toUpperCase(),
        source: 'controller',
      });
    }
    case 'unknown': {
      return fail(c, NOT_VISIBLE, 404);
    }
    case 'unreachable': {
      // Worker 列表也拿不到 → 保守回退：L2 琥珀提示，L1 整节隐藏。
      if (!isL1Session(ctx, c)) {
        return json(c, { error: L2_READ_HINT, l2_hint: L2_READ_HINT }, 403);
      }
      return fail(c, '审批端点不可用', 404);
    }
  }
}

async function putApproval(ctx: MockContext, c: Ctx): Promise<Response> {
  // 入参校验在 BFF 本地结束，没有到 Controller：先标成「不记审计」，过了校验再恢复。
  proxyAuditPath(c, null);
  const name = param(c, 'name');
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  const body = await readJson(c);
  if (body === undefined) return fail(c, '请求体需为 JSON', 400);
  const raw = isRecord(body) ? body.approval_level : undefined;
  const level = (
    typeof raw === 'string' || typeof raw === 'number' ? String(raw) : ''
  )
    .trim()
    .toUpperCase();
  if (!APPROVAL_LEVELS.includes(level)) {
    return fail(
      c,
      `approval_level 必须是 ${APPROVAL_LEVELS.join(' / ')} 之一`,
      400,
    );
  }

  const upstreamPath = `/api/v1/workers/${name}/approval`;
  proxyAuditPath(c, upstreamPath);
  const rest = restPlane(ctx, name);
  switch (rest.kind) {
    case 'missing': {
      const hint = isL1Session(ctx, c)
        ? `${ENDPOINT_MISSING_HINT}${DOCKER_PLANE_HINT}`
        : ENDPOINT_MISSING_HINT;
      return fail(c, hint, 404);
    }
    case 'ok': {
      break;
    }
    case 'unknown': {
      return fail(c, NOT_VISIBLE, 404);
    }
    case 'unreachable': {
      // 这条路由不走 `proxyToAgentTeams`，而是自己 fetch 再无条件调 `auditProxiedMutation`：
      // 连不上 Controller 时 status 是它自己合成的 502，审计照记。公共管线在 Controller
      // 不可达时不记，所以这里直接记，并让管线跳过。
      recordProxyAudit(
        ctx.state,
        ctx.clock.now(),
        ctx.identity(c),
        'PUT',
        upstreamPath,
        502,
      );
      proxyAuditPath(c, null);
      return fail(c, '设置失败（Controller 502）', 502);
    }
  }

  // Controller 侧的权限：只读账号不能写；L2 不能设 OFF（没有 BFF 等级门）。
  const sessionLevel = ctx.identity(c)?.level ?? 1;
  if (sessionLevel < 2 || (sessionLevel < 3 && level === 'OFF')) {
    return fail(c, FORBIDDEN, 403);
  }
  const { record } = rest;
  if (record.mode === 'conflict') {
    return fail(c, 'Worker 更新中（并发冲突），请稍后重试', 409);
  }
  record.level = level;
  return json(c, {
    ok: true,
    level,
    // 写后回读的值；回读失败时为 null（客户端稍后自己重读）。
    verified: record.verifiedNull ? null : level,
    source: 'controller',
  });
}

export function registerApproval(ctx: MockContext): void {
  ctx.api.get(`${WORKER}/approval`, (c) => getApproval(ctx, c), {
    name: 'workerRuntime.approval.get',
  });
  ctx.api.put(`${WORKER}/approval`, (c) => putApproval(ctx, c), {
    name: 'workerRuntime.approval.update',
    audit: 'proxy',
  });
}
