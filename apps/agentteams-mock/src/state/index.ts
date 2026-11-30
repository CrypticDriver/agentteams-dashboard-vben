import type { SeedEnv } from './seed-env';

import { seedAssets } from './slices/assets';
import { seedAuth } from './slices/auth';
import { seedCatalog } from './slices/catalog';
import { seedDashboard } from './slices/dashboard';
import { seedGovernance } from './slices/governance';
import { seedHigress } from './slices/higress';
import { seedMatrix } from './slices/matrix';
import { seedModels } from './slices/models';
import { seedPeople } from './slices/people';
import { seedProjects } from './slices/projects';
import { seedResources } from './slices/resources';
import { seedSystem } from './slices/system';
import { seedWorkerConfig } from './slices/worker-config';
import { seedWorkerRuntime } from './slices/worker-runtime';

/**
 * 状态容器 = 若干 slice。新增一个域：
 *   1. 在 `state/slices/<域>.ts` 写类型与 `seed<域>(env)`（确定性：固定 id、时间取 env.bootMs）；
 *   2. 在下面加一行。
 * `MockState`、`/__mock/state/<域>`、reset 都由这张表推出，不需要改别处。
 *
 * slice 必须能 JSON 序列化（不放 Map / Buffer / 定时器 / 函数）；运行期对象
 * （挂起的 sync、定时器、故障规则、请求日志）放在 MockContext 上，用 `ctx.onReset()` 清理。
 */
export const sliceFactories = {
  auth: seedAuth,
  system: seedSystem,
  matrix: seedMatrix,
  dashboard: seedDashboard,
  higress: seedHigress,
  // 盘点 03（Controller 资源）
  resources: seedResources,
  workerConfig: seedWorkerConfig,
  workerRuntime: seedWorkerRuntime,
  people: seedPeople,
  catalog: seedCatalog,
  // 盘点 04（平台域）
  models: seedModels,
  assets: seedAssets,
  projects: seedProjects,
  governance: seedGovernance,
} satisfies Record<string, (env: SeedEnv) => unknown>;

export type SliceName = keyof typeof sliceFactories;
export type MockState = {
  -readonly [K in SliceName]: ReturnType<(typeof sliceFactories)[K]>;
};

export const SLICE_NAMES = Object.keys(sliceFactories) as SliceName[];

export function isSliceName(name: string): name is SliceName {
  return Object.hasOwn(sliceFactories, name);
}

export function buildState(env: SeedEnv): MockState {
  const out: Record<string, unknown> = {};
  for (const name of SLICE_NAMES) out[name] = sliceFactories[name](env);
  // 逐项由 sliceFactories 生成，键与 MockState 一一对应。
  return out as MockState;
}

/** 原地替换各 slice：`ctx.state` 这个对象引用在 reset 前后保持不变。 */
export function replaceState(target: MockState, next: MockState): void {
  Object.assign(target, next);
}

export type { AutoReplyConfig, ResetOptions, SeedEnv } from './seed-env';
