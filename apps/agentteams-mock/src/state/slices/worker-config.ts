import type { SeedEnv } from '../seed-env';
import type { WorkerConfigSlice } from './worker-config/types';

import { loopModesFixture, surfacesFixture } from './worker-config/fixtures';
import { populateWorker } from './worker-config/store';

/**
 * 盘点 03 §4：Worker 配置面（runtime-config / member-config / surface / loops / tools / coding-cli）。
 *
 * 各张表都以 Worker 名为键。Worker 存不存在、是什么 runtime 由 `resource-lookup.findWorker` 决定，
 * 这里只存配置面自己的数据；没预置的 Worker 第一次被访问时懒创建（见 `worker-config/store.ts`）。
 */

/** 缺省种子里预置的 Worker（= 种子目录的五个；runtime 不同于主表时由懒创建兜底）。 */
const SEEDED_WORKERS: readonly { name: string; runtime: string }[] = [
  { name: 'alpha-lead', runtime: 'qwenpaw' },
  { name: 'coder', runtime: 'openclaw' },
  { name: 'reviewer', runtime: 'copaw' },
  { name: 'tester', runtime: 'hermes' },
  { name: 'beta-lead', runtime: 'openclaw' },
];

export function seedWorkerConfig(env: SeedEnv): WorkerConfigSlice {
  const empty = env.options.seed === 'empty';
  const slice: WorkerConfigSlice = {
    seedMode: empty ? 'empty' : 'default',
    switches: {
      // 覆盖「编码 CLI 管理暂不可用」：copaw 的 reviewer / legacy-bot（主表里的旧 Controller 行），
      // 以及盘点 §11.7 的原名 frank-old。名单里的 Worker 不存在也无妨。
      codingCliUnavailable: empty
        ? []
        : ['reviewer', 'legacy-bot', 'frank-old'],
      historyLimit: 20,
      installDurationMs: 3000,
      installFailVersion: '0.0.0-fail',
      installPollsToDone: 2,
      restartConflict: [],
      unsupportedKeys: {},
    },
    surfaces: surfacesFixture(),
    loopModes: loopModesFixture(),
    runtimeConfig: {},
    memberConfig: {},
    tools: {},
    loopCustoms: {},
    loopStatus: {},
    codingCli: {},
    installTasks: {},
    nextTaskId: 1,
  };
  if (!empty) {
    for (const worker of SEEDED_WORKERS) {
      populateWorker(slice, worker.name, worker.runtime);
    }
  }
  return slice;
}

export type {
  CodingCliEntry,
  CodingCliSettingsDoc,
  CodingCliState,
  InstallTaskEntry,
  LoopCustomMode,
  LoopModeInfo,
  LoopStatus,
  MemberConfigEntry,
  MemberConfigSnapshot,
  RuntimeConfigEntry,
  RuntimeSurface,
  SurfaceFace,
  SurfaceField,
  ToolEntry,
  WorkerConfigSlice,
  WorkerConfigSwitches,
} from './worker-config/types';
