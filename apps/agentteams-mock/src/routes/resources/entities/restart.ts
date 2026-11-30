import type { MockContext } from '../../../context';
import type { Ctx } from '../../../types';

import { recordProxyAudit } from '../../../state/slices/governance';
import {
  delayOf,
  isRemoving,
  restartWorker,
  settle,
  sleepWorker,
  wakeWorker,
  workerTable,
} from './store';

/**
 * 源 `lib/worker-restart.ts` 的 `restartWorkerForSkillReload`：BFF 本地编排的
 * sleep → 等一会 → wake（最多 3 次）→ ensure-ready →（都失败再 wake 一次）→ 轮询到醒来。
 *
 * 两处用它：`POST /workers/:name/restart`，以及 Worker 技能上传成功后的自动重启。
 * 每一步在源里都是一次 `proxyToAgentTeams`，所以**每一步各记一条代理审计**
 * （`POST /api/v1/workers/<name>/sleep|wake|ensure-ready`），而不是给整条路由记一条。
 *
 * 与源的差别（简化）：
 * - 源的固定等待（sleep 后 2s、wake 重试间隔、轮询间隔）合成一次 `timing.restartMs`；
 * - 源在 phase 为 pending 时就算醒来并返回；这里直接把 Worker 落到 Running 再返回，
 *   所以成功时 `phase` 恒为 `Running`；
 * - 轮询超时（Worker 是 Failed）不真的等 30s，等完 `restartMs` 就回。
 */
export interface RestartOutcome {
  error?: string;
  ok: boolean;
  phase: null | string;
}

export type RestartRunner = (c: Ctx, name: string) => Promise<RestartOutcome>;

type Step = 'ensure-ready' | 'sleep' | 'wake';

const runners = new WeakMap<MockContext, RestartRunner>();

function ok(status: number): boolean {
  return status >= 200 && status < 300;
}

function createRunner(ctx: MockContext): RestartRunner {
  const { state } = ctx;

  // 等待用受管定时器；reset 会清定时器，所以挂起的请求得在 reset 时放行。
  let generation = 0;
  const waiters = new Set<() => void>();
  ctx.onReset(() => {
    generation += 1;
    for (const release of waiters) release();
    waiters.clear();
  });
  const pause = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      const release = () => {
        waiters.delete(release);
        resolve();
      };
      waiters.add(release);
      ctx.timers.set(release, ms);
    });

  /** 一次上游调用：返回上游状态码；Controller 不可达时是代理自己的 502，不记审计。 */
  const step = (c: Ctx, name: string, action: Step): number => {
    if (!state.system.controller.healthy) return 502;
    settle(ctx);
    const worker = workerTable(state)[name];
    let status = 200;
    if (!worker) status = 404;
    else if (isRemoving(state, name)) status = 409;
    else if (
      action === 'ensure-ready' &&
      state.resources.toggles.ensureReadyUnsupported
    ) {
      // 旧 Controller 没有这个端点。
      status = 404;
    } else if (action === 'sleep') sleepWorker(ctx, worker);
    else wakeWorker(ctx, worker);
    recordProxyAudit(
      state,
      ctx.clock.now(),
      ctx.identity(c),
      'POST',
      `/api/v1/workers/${encodeURIComponent(name)}/${action}`,
      status,
    );
    return status;
  };

  return async (c, name) => {
    step(c, name, 'sleep');

    const started = generation;
    await pause(delayOf(state, 'restartMs', 0));
    // 等待期间被 reset：状态已经换了一份，不再继续。
    if (started !== generation) {
      return { ok: false, error: 'Worker 重启失败', phase: null };
    }

    let wake = 0;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      wake = step(c, name, 'wake');
      if (ok(wake)) break;
    }
    const ensure = step(c, name, 'ensure-ready');
    if (!ok(ensure) && !ok(wake)) {
      const final = step(c, name, 'wake');
      if (!ok(final)) {
        return {
          ok: false,
          error: `重启后未能唤醒 Worker: wake 失败 HTTP ${wake}; ensure-ready: ensure-ready 失败 HTTP ${ensure}; final-wake: wake 失败 HTTP ${final}`,
          phase: null,
        };
      }
    }

    // 轮询：醒来就成功；Failed（如镜像拉不下来）是粘性的，等到超时。
    settle(ctx);
    const worker = workerTable(state)[name];
    if (!worker || isRemoving(state, name)) {
      return {
        ok: false,
        error: 'Worker 重启后仍未就绪 (phase=unknown)',
        phase: null,
      };
    }
    const phase = restartWorker(ctx, worker);
    if (phase !== 'Running') {
      return {
        ok: false,
        error: `Worker 重启后仍未就绪 (phase=${phase})`,
        phase,
      };
    }
    return { ok: true, phase };
  };
}

/** 每个 mock 实例一份（等待队列要跟着 `ctx` 走）。 */
export function restartRunner(ctx: MockContext): RestartRunner {
  let runner = runners.get(ctx);
  if (!runner) {
    runner = createRunner(ctx);
    runners.set(ctx, runner);
  }
  return runner;
}
