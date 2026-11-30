import type { MockContext } from '../../../context';
import type {
  LoopCustomMode,
  LoopModeInfo,
} from '../../../state/slices/worker-config';
import type { Ctx } from '../../../types';

import { param, query, readJson } from '../../../http/respond';
import { findWorker } from '../../../state/resource-lookup';
import {
  ensureLoopCustoms,
  ensureLoopStatus,
} from '../../../state/slices/worker-config/store';
import { isRecord } from '../../../types';
import {
  BASE,
  invalidWorkerName,
  isValidNameSegment,
  localFail,
  upstream,
  upstreamNoContent,
} from './shared';

/**
 * 盘点 03 §4.4：QwenPaw loop 模式（内置目录 + 每个 Worker 的自定义模式 CRUD）与 loop 状态。
 */

const SLUG = /^[a-z0-9_-]+$/;

const GATE_TYPES = new Set([
  'completion_rubric',
  'doom_loop',
  'iteration',
  'qualitative_rubric',
  'timeout',
  'token_budget',
  'tool_call_budget',
]);

function isSlug(value: unknown): value is string {
  return typeof value === 'string' && SLUG.test(value);
}

function invalidGates(gates: unknown): string | undefined {
  if (gates === undefined) return undefined;
  if (!Array.isArray(gates)) return 'gates must be an array';
  for (const gate of gates as unknown[]) {
    if (!isRecord(gate) || typeof gate.id !== 'string' || gate.id === '') {
      return 'every gate needs an id';
    }
    if (typeof gate.type !== 'string' || !GATE_TYPES.has(gate.type)) {
      return `unknown gate type: ${String(gate.type)}`;
    }
  }
  return undefined;
}

/** 管道校验：通过返回要存的模式，否则返回 422 的 detail 文案。 */
function parseMode(body: unknown): LoopCustomMode | string {
  if (!isRecord(body)) return 'body must be a loop mode object';
  const { id, name, slash_command: slash } = body;
  if (!isSlug(id)) return 'id must match ^[a-z0-9_-]+$';
  if (typeof name !== 'string' || name.trim() === '') return 'name is required';
  if (!isSlug(slash)) return 'slash_command must match ^[a-z0-9_-]+$';
  if (body.enabled !== undefined && typeof body.enabled !== 'boolean') {
    return 'enabled must be a boolean';
  }
  const detail = invalidGates(body.gates);
  if (detail !== undefined) return detail;
  return { ...structuredClone(body), id, name, slash_command: slash };
}

function unsupportedRuntime(c: Ctx): Response {
  return upstream(c, { error: 'unsupported runtime' }, 400);
}

function notFound(c: Ctx): Response {
  return upstream(c, { error: 'not found' }, 404);
}

export function registerLoops(ctx: MockContext): void {
  const { api, state } = ctx;
  const path = `${BASE}/workers/:name/loops`;

  // 能力探测（前端 `lib/capability-probe.ts` 的 loopsWrite）：源里没有
  // `app/api/agentteams/loops/status` 这个 route 文件，登录后 Next 回 404，
  // 前端据此判定「loop 写操作未接通」。这里显式登记成 404（空 body），
  // 否则会落到 501 兜底，前端把「不是 404/405」当成「端点存在」。
  api.get(`${BASE}/loops/status`, () => new Response(null, { status: 404 }), {
    name: 'capability.loopsStatus',
  });

  /** 不存在 → 404 `not found`；不是 qwenpaw → `unsupported`；否则 null。 */
  function unavailable(
    c: Ctx,
    name: string,
    unsupported: (c: Ctx) => Response,
  ): null | Response {
    const worker = findWorker(state, name);
    if (!worker) return notFound(c);
    return worker.runtime === 'qwenpaw' ? null : unsupported(c);
  }

  /** id 或 slash_command 与内置模式 / 其它自定义模式相撞。 */
  function conflictOf(
    mode: LoopCustomMode,
    customs: LoopCustomMode[],
    exceptId: string | undefined,
  ): string | undefined {
    const others: (LoopCustomMode | LoopModeInfo)[] = [
      ...state.workerConfig.loopModes,
      ...customs.filter((item) => item.id !== exceptId),
    ];
    if (others.some((item) => item.id === mode.id)) {
      return `loop mode "${mode.id}" already exists`;
    }
    if (others.some((item) => item.slash_command === mode.slash_command)) {
      return `slash command "/${mode.slash_command}" is already in use`;
    }
    return undefined;
  }

  api.get(
    path,
    (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) return invalidWorkerName(c);
      const down = ctx.controllerDown(c);
      if (down) return down;
      const blocked = unavailable(c, name, unsupportedRuntime);
      if (blocked) return blocked;
      const slice = state.workerConfig;
      // 可用模式 = 内置目录 + 该 Worker 已启用的自定义模式。
      const customs: LoopModeInfo[] = ensureLoopCustoms(slice, name)
        .filter((mode) => mode.enabled !== false)
        .map((mode) => ({
          id: mode.id,
          name: mode.name,
          slash_command: mode.slash_command,
          ...(typeof mode.description === 'string'
            ? { description: mode.description }
            : {}),
          source: 'custom',
        }));
      return upstream(c, [...slice.loopModes, ...customs]);
    },
    { name: 'workerConfig.loops.list', audit: 'proxy' },
  );

  api.get(
    `${path}/status`,
    (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) return invalidWorkerName(c);
      if (query(c, 'session_id') === undefined) {
        return localFail(c, 'session_id 必填');
      }
      const down = ctx.controllerDown(c);
      if (down) return down;
      const blocked = unavailable(c, name, notFound);
      if (blocked) return blocked;
      return upstream(c, ensureLoopStatus(state.workerConfig, name));
    },
    { name: 'workerConfig.loops.status', audit: 'proxy' },
  );

  api.get(
    `${path}/custom`,
    (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) return invalidWorkerName(c);
      const down = ctx.controllerDown(c);
      if (down) return down;
      const blocked = unavailable(c, name, unsupportedRuntime);
      if (blocked) return blocked;
      return upstream(c, ensureLoopCustoms(state.workerConfig, name));
    },
    { name: 'workerConfig.loops.custom.list', audit: 'proxy' },
  );

  api.post(
    `${path}/custom`,
    async (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) return invalidWorkerName(c);
      const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const blocked = unavailable(c, name, unsupportedRuntime);
      if (blocked) return blocked;

      const mode = parseMode(await readJson(c));
      if (typeof mode === 'string') {
        return upstream(c, { error: 'invalid loop mode', detail: mode }, 422);
      }
      const customs = ensureLoopCustoms(state.workerConfig, name);
      const conflict = conflictOf(mode, customs, undefined);
      if (conflict !== undefined) return upstream(c, { error: conflict }, 409);
      customs.push(mode);
      return upstream(c, mode, 201);
    },
    { name: 'workerConfig.loops.custom.create', audit: 'proxy' },
  );

  /** PUT / DELETE 共用的前置：名称 → 模式 ID → 等级门（源里两者都是 `update`）。 */
  function guardMode(c: Ctx, name: string, mode: string): null | Response {
    if (!isValidNameSegment(name)) return invalidWorkerName(c);
    if (!isValidNameSegment(mode)) {
      return localFail(c, '非法 loop 模式 ID');
    }
    const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
    if (denied) return denied;
    const down = ctx.controllerDown(c);
    if (down) return down;
    return unavailable(c, name, unsupportedRuntime);
  }

  api.put(
    `${path}/custom/:mode`,
    async (c) => {
      const name = param(c, 'name');
      const modeId = param(c, 'mode');
      const blocked = guardMode(c, name, modeId);
      if (blocked) return blocked;

      const customs = ensureLoopCustoms(state.workerConfig, name);
      const index = customs.findIndex((item) => item.id === modeId);
      if (index === -1) return notFound(c);
      const mode = parseMode(await readJson(c));
      if (typeof mode === 'string') {
        return upstream(c, { error: 'invalid loop mode', detail: mode }, 422);
      }
      if (mode.id !== modeId) {
        return upstream(
          c,
          { error: 'invalid loop mode', detail: 'body.id must equal the path' },
          422,
        );
      }
      const conflict = conflictOf(mode, customs, modeId);
      if (conflict !== undefined) return upstream(c, { error: conflict }, 409);
      customs[index] = mode;
      return upstream(c, mode);
    },
    { name: 'workerConfig.loops.custom.update', audit: 'proxy' },
  );

  api.delete(
    `${path}/custom/:mode`,
    (c) => {
      const name = param(c, 'name');
      const modeId = param(c, 'mode');
      const blocked = guardMode(c, name, modeId);
      if (blocked) return blocked;

      const customs = ensureLoopCustoms(state.workerConfig, name);
      const index = customs.findIndex((item) => item.id === modeId);
      if (index === -1) return notFound(c);
      customs.splice(index, 1);
      return upstreamNoContent(c);
    },
    { name: 'workerConfig.loops.custom.delete', audit: 'proxy' },
  );
}
