import type { MockContext } from '../../../context';
import type { ToolEntry } from '../../../state/slices/worker-config';
import type { Ctx } from '../../../types';

import { param, readJson } from '../../../http/respond';
import { findWorker } from '../../../state/resource-lookup';
import { ensureTools } from '../../../state/slices/worker-config/store';
import { isRecord } from '../../../types';
import {
  BASE,
  invalidWorkerName,
  isValidNameSegment,
  localFail,
  upstream,
} from './shared';

/** 盘点 03 §4.5：QwenPaw 内置工具的启用 / 异步开关。 */

const TOOL_PATTERN = /^\w+$/;
const WRITABLE = ['enabled', 'asyncExecution'] as const;

export function registerTools(ctx: MockContext): void {
  const { api, state } = ctx;
  const path = `${BASE}/workers/:name/tools`;

  function toolsOf(c: Ctx, name: string): Response | ToolEntry[] {
    const worker = findWorker(state, name);
    if (!worker) return upstream(c, { error: 'worker not found' }, 404);
    if (worker.runtime !== 'qwenpaw') {
      return upstream(c, { error: 'unsupported runtime' }, 400);
    }
    return ensureTools(state.workerConfig, name);
  }

  api.get(
    path,
    (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) return invalidWorkerName(c);
      const down = ctx.controllerDown(c);
      if (down) return down;
      const tools = toolsOf(c, name);
      if (tools instanceof Response) return tools;
      return upstream(c, { tools, total: tools.length });
    },
    { name: 'workerConfig.tools.list', audit: 'proxy' },
  );

  api.patch(
    `${path}/:tool`,
    async (c) => {
      const name = param(c, 'name');
      const toolName = param(c, 'tool');
      if (!isValidNameSegment(name)) return invalidWorkerName(c);
      if (!toolName || !TOOL_PATTERN.test(toolName)) {
        return localFail(c, '非法工具名');
      }
      const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const tools = toolsOf(c, name);
      if (tools instanceof Response) return tools;

      const body = await readJson(c);
      if (!isRecord(body)) {
        return upstream(c, { error: 'invalid request body' }, 400);
      }
      const keys = Object.keys(body);
      if (keys.some((key) => !(WRITABLE as readonly string[]).includes(key))) {
        return upstream(c, { error: 'unknown field' }, 400);
      }
      if (keys.length === 0) {
        return upstream(c, { error: 'no fields to update' }, 400);
      }
      if (keys.some((key) => typeof body[key] !== 'boolean')) {
        return upstream(c, { error: 'field must be a boolean' }, 400);
      }
      const tool = tools.find((item) => item.name === toolName);
      if (!tool) return upstream(c, { error: 'tool not found' }, 404);
      if (typeof body.enabled === 'boolean') tool.enabled = body.enabled;
      if (typeof body.asyncExecution === 'boolean') {
        tool.asyncExecution = body.asyncExecution;
      }
      return upstream(c, tool);
    },
    { name: 'workerConfig.tools.patch', audit: 'proxy' },
  );
}
