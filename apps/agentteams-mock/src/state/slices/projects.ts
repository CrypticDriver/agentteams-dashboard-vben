import type { SeedEnv } from '../seed-env';
import type { ProjectsSlice } from './projects/types';

import { seedProjectsSlice } from './projects/seed';

/**
 * 项目 / 任务 / 编码执行记录（盘点 04 E–F 组，路由 #40–#59）。B5b 维护。
 *
 * 类型在 `./projects/types.ts`，种子在 `./projects/seed.ts`；派生规则（workflow、事件流、
 * 快照 …）与写操作在 `routes/platform/projects-governance/` 下。说明见 docs/b5b-projects-governance.md。
 */
export function seedProjects(env: SeedEnv): ProjectsSlice {
  return seedProjectsSlice(env);
}

export {
  defaultProjectsConfig,
  isoSeconds,
  PROJECT_A,
  PROJECT_B,
  PROJECT_C,
  PROJECT_D,
} from './projects/seed';
export type * from './projects/types';
