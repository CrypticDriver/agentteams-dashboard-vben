import type { MockContext } from '../../context';

import { register as registerEntities } from './entities';
import { register as registerPeople } from './people';
import { register as registerWorkerConfig } from './worker-config';
import { register as registerWorkerRuntime } from './worker-runtime';

/**
 * 盘点 03：Controller 资源（workers / teams / humans / managers / 目录）。
 *
 * 每个并行任务一个入口文件；没注册的 `/api/*` 路径由骨架统一回 501，
 * 并记到 `GET /__mock/unimplemented`。
 */
export function register(ctx: MockContext): void {
  registerEntities(ctx);
  registerWorkerConfig(ctx);
  registerWorkerRuntime(ctx);
  registerPeople(ctx);
}
