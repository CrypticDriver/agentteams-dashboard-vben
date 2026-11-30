import type { MockContext } from '../../../context';
import type { RuntimeConfigEntry } from '../../../state/slices/worker-config';
import type { Ctx } from '../../../types';

import { proxyAuditPath } from '../../../http/registrar';
import { param, readJson } from '../../../http/respond';
import { findWorker } from '../../../state/resource-lookup';
import { ensureRuntimeConfig } from '../../../state/slices/worker-config/store';
import { isRecord } from '../../../types';
import {
  isRemoving,
  restartWorker,
  settle,
  workerTable,
} from '../entities/store';
import {
  BASE,
  invalidWorkerName,
  isValidNameSegment,
  upstream,
} from './shared';

/**
 * 盘点 03 §4.1：QwenPaw runtime-config（ETag / If-Match 乐观锁）与「重启使配置生效」。
 *
 * 源路由都是薄代理：BFF 只做名称校验与等级门，其余应答来自 Controller。
 */

function etagOf(entry: RuntimeConfigEntry): string {
  return `"rev-${entry.rev}"`;
}

export function registerRuntimeConfig(ctx: MockContext): void {
  const { api, state } = ctx;
  const path = `${BASE}/workers/:name/runtime-config`;

  /** Worker 不存在 → 404；不是 qwenpaw → 400；否则返回它的配置条目。 */
  function entryOf(c: Ctx, name: string): Response | RuntimeConfigEntry {
    const worker = findWorker(state, name);
    if (!worker) return upstream(c, { message: 'worker not found' }, 404);
    if (worker.runtime !== 'qwenpaw') {
      return upstream(
        c,
        { message: 'runtime-config is only supported for qwenpaw workers' },
        400,
      );
    }
    return ensureRuntimeConfig(state.workerConfig, name);
  }

  api.get(
    path,
    (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) return invalidWorkerName(c);
      const down = ctx.controllerDown(c);
      if (down) return down;
      const entry = entryOf(c, name);
      if (entry instanceof Response) return entry;
      return upstream(c, entry.config, 200, { etag: etagOf(entry) });
    },
    { name: 'workerConfig.runtimeConfig.get', audit: 'proxy' },
  );

  api.put(
    path,
    async (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) return invalidWorkerName(c);
      const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const entry = entryOf(c, name);
      if (entry instanceof Response) return entry;

      const ifMatch = c.req.header('if-match');
      if (!ifMatch) {
        return upstream(
          c,
          {
            code: 'precondition_required',
            message: 'If-Match header is required',
          },
          428,
        );
      }
      const patch = await readJson(c);
      if (!isRecord(patch)) {
        return upstream(c, { message: 'request body must be an object' }, 400);
      }
      if (Object.hasOwn(patch, 'approval_level')) {
        return upstream(
          c,
          { message: 'approval_level is not writable via runtime-config' },
          400,
        );
      }
      if (ifMatch !== etagOf(entry)) {
        return upstream(
          c,
          {
            code: 'conflict',
            message: 'runtime config changed',
            etag: etagOf(entry),
            current: entry.config,
          },
          409,
          { etag: etagOf(entry) },
        );
      }
      // 上游是 read-merge-write：body 只带变更的顶层键，**顶层键浅合并**（盘点 03
      // §runtime-config PUT「状态效应」与 §4 注意事项）——嵌套对象整个被请求里的值替换。
      // 前端 `lib/qwenpaw-runtime-config-model.ts` 正是因此先把嵌套对象在本地合并好再发。
      for (const [key, value] of Object.entries(patch)) {
        // JSON 里的 `__proto__` 是普通自有键，赋值却会改原型：直接跳过。
        if (key === '__proto__') continue;
        entry.config[key] = structuredClone(value);
      }
      entry.rev += 1;
      return upstream(c, entry.config, 200, { etag: etagOf(entry) });
    },
    { name: 'workerConfig.runtimeConfig.put', audit: 'proxy' },
  );

  api.post(
    `${path}/restart`,
    (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) return invalidWorkerName(c);
      const denied = ctx.rbac.serverSide(c, 'wake', 'worker', name);
      if (denied) return denied;
      // 源转发的是 Controller 的 `POST /api/v1/workers/{name}/restart`，审计按它记。
      proxyAuditPath(c, `/api/v1/workers/${encodeURIComponent(name)}/restart`);
      const down = ctx.controllerDown(c);
      if (down) return down;
      settle(ctx);
      const worker = workerTable(state)[name];
      if (!worker) return upstream(c, { message: 'worker not found' }, 404);
      if (isRemoving(state, name)) {
        return upstream(c, { message: `worker ${name} is being deleted` }, 409);
      }
      if (state.workerConfig.switches.restartConflict.includes(name)) {
        return upstream(c, { message: 'conflict' }, 409);
      }
      // 真的重启主表里的 Worker：phase 回到 Running（Failed 的救不回来，原样返回），
      // 并广播 `worker.restarted`——「待重启生效」的配置由订阅方（../worker-config.ts）清空。
      return upstream(c, { name, phase: restartWorker(ctx, worker) });
    },
    { name: 'workerConfig.runtimeConfig.restart', audit: 'proxy' },
  );
}
