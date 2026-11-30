import type { MockContext } from '../../context';

import { registerAgentspecs } from './entities/agentspecs';
import { registerInfrastructure } from './entities/infrastructure';
import { registerMillforge } from './entities/millforge';
import { settle } from './entities/store';
import { registerTeamTasks } from './entities/team-tasks';
import { registerTeams } from './entities/teams';
import { registerWorkers } from './entities/workers';

/**
 * B4a —— 盘点 03 §3 Workers 核心、§6 Teams（不含 files / modules）、§9.2–9.4 目录域、
 * §10 的 `GET /infrastructure`。
 *
 *   §3  workers CRUD + wake / sleep / ensure-ready / restart → entities/workers.ts
 *   §6  teams CRUD + attention                              → entities/teams.ts
 *       team-tasks（BFF 本地）                              → entities/team-tasks.ts
 *   §9  agentspecs（Nacos）                                 → entities/agentspecs.ts
 *       millforge 发布索引 + connector 白名单域             → entities/millforge.ts
 *   §10 infrastructure                                      → entities/infrastructure.ts
 *
 * 数据在 `state.resources`（Worker / Team 主表）与 `state.catalog`；说明见 docs/b4a-entities.md。
 */
export function register(ctx: MockContext): void {
  // 到期的延迟迁移（创建 / 唤醒 / 更新 / 删除落地）在**任何**业务请求进 handler 之前落地：
  // 别的域（配置面、运行面、可观测 …）经 resource-lookup 读 phase / 存在性时，
  // 看到的和主表路由看到的是同一份，不用等谁先来请求一次 /workers。
  ctx.api.beforeEach(() => settle(ctx));
  registerWorkers(ctx);
  registerTeams(ctx);
  registerTeamTasks(ctx);
  registerAgentspecs(ctx);
  registerMillforge(ctx);
  registerInfrastructure(ctx);
}
