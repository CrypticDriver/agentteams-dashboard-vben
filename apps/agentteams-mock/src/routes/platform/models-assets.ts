import type { MockContext } from '../../context';

import { registerMcps } from './models-assets/mcps';
import { registerModels } from './models-assets/models';
import { registerSkills } from './models-assets/skills';
import { registerSkillsNacos } from './models-assets/skills-nacos';
import { registerStorage } from './models-assets/storage';

/**
 * B5a：模型与网关 / MCP / 技能中心 / 对象存储（盘点 04 A–D 组，路由 #1–#39）。
 *
 * 本文件是该任务的唯一入口（`../index.ts` 已接好）；一域一文件放在 `./models-assets/`。
 * 注册顺序有讲究：`/skills/nacos/**` 必须先于 `/skills/:name`。
 * 状态、开关与偏差说明见 docs/b5a-models-assets.md。
 */
export function register(ctx: MockContext): void {
  registerModels(ctx);
  registerMcps(ctx);
  registerSkillsNacos(ctx);
  registerSkills(ctx);
  registerStorage(ctx);
}
