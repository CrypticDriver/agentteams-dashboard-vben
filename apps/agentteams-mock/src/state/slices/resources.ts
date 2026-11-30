import type { SeedEnv } from '../seed-env';
import type { ResourcesSlice } from './resources/types';

import {
  emptyTaskBoard,
  seedAttention,
  seedTaskBoard,
  seedTeamRows,
} from './resources/seed-teams';
import {
  seedSoulBackups,
  seedSouls,
  seedWorkerRows,
} from './resources/seed-workers';

/**
 * 盘点 03 §3 / §6：workers 与 teams 两张主表（按名字索引的对象），外加 SOUL、spec 版本号、
 * 延迟迁移队列、attention 收件箱与 team-tasks 快照。
 *
 * - 目录里的 5 个 Worker / 2 个团队逐字取自 `SEED_DIRECTORY`；为覆盖 §11.14 的 UI 分支
 *   另加 7 个 Worker / 2 个团队（见 `resources/seed-workers.ts`、`resources/seed-teams.ts`）。
 * - `workers` / `teams` 两个键名不能改：cluster-status 与 state/resource-lookup.ts 按它们读。
 * - 别的域不要直接读这里的内部结构，走 `state/resource-lookup.ts`。
 */
export function seedResources(env: SeedEnv): ResourcesSlice {
  const empty = env.options.seed === 'empty';
  return {
    workers: empty ? {} : seedWorkerRows(env.bootMs),
    teams: empty ? {} : seedTeamRows(),
    souls: empty ? {} : seedSouls(),
    soulBackups: empty ? {} : seedSoulBackups(env.bootMs),
    specVersion: 1,
    nextSeq: 1,
    transitions: [],
    timing: {
      createMs: 4000,
      wakeMs: 4000,
      updateMs: 4000,
      deleteMs: 3000,
      restartMs: 1500,
      teamPendingMs: 4000,
    },
    toggles: { ensureReadyUnsupported: false },
    attention: empty ? {} : seedAttention(env.bootMs),
    taskBoard: empty ? emptyTaskBoard() : seedTaskBoard(env.bootMs),
  };
}

export type {
  AttentionRecord,
  BoardProject,
  BoardTask,
  ExposedPort,
  LlmField,
  LlmTuning,
  McpServerRef,
  PlanItem,
  ResourcesSlice,
  ResourceTiming,
  TaskBoard,
  TeamRow,
  Transition,
  WorkerRow,
} from './resources/types';
