import type { MockContext } from '../../context';

import { register as registerModelsAssets } from './models-assets';
import { register as registerProjectsGovernance } from './projects-governance';

/**
 * 盘点 04：平台域（模型 / MCP / 技能 / 存储 / 项目 / 任务 / 审计 / tracing …）。
 *
 * 每个并行任务一个入口文件；没注册的 `/api/*` 路径由骨架统一回 501，
 * 并记到 `GET /__mock/unimplemented`。
 */
export function register(ctx: MockContext): void {
  registerModelsAssets(ctx);
  registerProjectsGovernance(ctx);
}
