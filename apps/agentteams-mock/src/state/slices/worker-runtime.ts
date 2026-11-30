import type { SeedEnv } from '../seed-env';
import type { WorkerRuntimeState } from './worker-runtime/types';

import { DEFAULT_TOGGLES, seedWorkerRecords } from './worker-runtime/fixtures';

/**
 * B4d：Worker 运行面——channels / chats / checkpoints / mcp / approval / workspace-files /
 * MinIO 对象 / skills / plugins，以及 Team 的 files / modules 和 packages
 * （盘点 03 §5、§6 部分、§9.1；种子见 §11.8 / §11.9）。
 *
 * 结构在 `./worker-runtime/types.ts`，种子在 `./worker-runtime/fixtures.ts`，
 * 读写函数在 `./worker-runtime/store.ts`。说明文档：`docs/b4d-worker-runtime.md`。
 */
export type WorkerRuntimeSlice = WorkerRuntimeState;

export function seedWorkerRuntime(env: SeedEnv): WorkerRuntimeSlice {
  const empty = env.options.seed === 'empty';
  return {
    bootMs: env.bootMs,
    toggles: {
      ...DEFAULT_TOGGLES,
      qrCredentials: { ...DEFAULT_TOGGLES.qrCredentials },
    },
    counters: { qrToken: 0 },
    offline: {},
    probeFailures: {},
    qrSessions: {},
    // `empty`：没有预置记录；Worker 首次被访问时仍按 runtime 懒创建缺省记录。
    workers: empty ? {} : seedWorkerRecords(env.bootMs),
    // 种子对象在平台域的主桶种子里（`assets/seed.ts` 并入 `fixtures.seedObjects`），启动即在桶中。
    // 这里只是控制面的收件箱：`PATCH /__mock/state/workerRuntime { objects }` 写进来的对象
    // 在下一次访问本域文件 / 技能路由时并入主桶。
    objects: {},
  };
}
