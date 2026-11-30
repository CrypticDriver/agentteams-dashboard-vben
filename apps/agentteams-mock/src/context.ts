import type { Permission } from './http/guards';
import type { ApiRegistrar } from './http/registrar';
import type { ClockMode } from './state/clock';
import type { AutoReplyConfig, MockState, ResetOptions } from './state/index';
import type { DashSession } from './state/slices/auth';
import type { Ctx, Identity, IdentityResult, MockApp } from './types';

import { FaultRegistry } from './http/faults';
import {
  can,
  enforceLevelOnly,
  enforceServerSide,
  identityOf,
} from './http/guards';
import { resolveIdentity, sessionOf } from './http/identity';
import { createRegistrar } from './http/registrar';
import { RequestLog, UnimplementedLog } from './http/request-log';
import { json } from './http/respond';
import { TimerRegistry } from './http/timers';
import { MatrixBot } from './matrix/bot';
import { MatrixEngine } from './matrix/engine';
import { MockClock } from './state/clock';
import { ResourceEvents } from './state/events';
import { buildState, replaceState } from './state/index';

export interface MockOptions {
  /** 自动回复的缺省配置（reset 后恢复到它）。 */
  autoReply: AutoReplyConfig;
  /** 可选前缀（等价 `NEXT_PUBLIC_BASE_PATH`），如 `/dashboard`；`/__mock/*` 不带前缀。 */
  basePath: string;
  /** `real`：服务进程缺省；`fixed`：单测用，响应可逐字节比较。 */
  clock: ClockMode;
}

export const DEFAULT_AUTO_REPLY: AutoReplyConfig = {
  enabled: true,
  delay_ms: 500,
  interval_ms: 400,
};

export interface Rbac {
  /** 等价 `checkPermissionByLevel`。 */
  can(level: number | undefined, action: Permission): boolean;
  /**
   * 等价 `enforceLevelOnlyRbac(request, action, resourceType, resourceName)`。
   * 通过返回 null；否则返回 403（或未登录 401）响应，路由里 `if (denied) return denied;`。
   */
  levelOnly(
    c: Ctx,
    action: Permission,
    resourceType: string,
    resourceName: string,
  ): null | Response;
  /** 等价 `enforceServerSideRbac(request, action, 'worker' | 'team', name)`。 */
  serverSide(
    c: Ctx,
    action: Permission,
    resourceType: 'team' | 'worker',
    resourceName: string,
  ): null | Response;
}

/**
 * 路由拿到的上下文。约定见 CONTRIBUTING-ROUTES.md。
 *
 * `state` 的对象引用在 reset 前后不变（各 slice 被原地替换），
 * 所以可以放心解构 `ctx.state`，但**不要**在模块级缓存 `ctx.state.xxx` 这个 slice 引用。
 */
export interface MockContext {
  /** 注册业务路由（自动带请求日志 / 故障注入 / 登录守卫）。 */
  readonly api: ApiRegistrar;
  readonly bot: MatrixBot;
  readonly clock: MockClock;
  /**
   * 代理到 Controller 的路由在处理前调用：`state.system.controller.healthy === false`
   * 时返回源工程 `proxyToAgentTeams` 的 502 体，否则返回 null。
   */
  controllerDown(c: Ctx): null | Response;
  /** 资源生命周期事件（跨域联动），见 state/events.ts。 */
  readonly events: ResourceEvents;
  readonly faults: FaultRegistry;
  /** 当前请求的身份（未登录为 undefined）。`/api/agentteams/*` 下守卫已保证非空。 */
  identity(c: Ctx): Identity | undefined;
  readonly matrix: MatrixEngine;
  /** 注册 reset 钩子：清理不在 state 里的运行期对象（定时器句柄、缓存 …）。 */
  onReset(hook: () => void): void;
  readonly options: MockOptions;
  readonly rbac: Rbac;
  readonly requests: RequestLog;
  /** 重新装载全部 slice 的种子，并清空定时器 / 故障规则 / 请求日志。 */
  reset(options?: ResetOptions): void;
  /** 区分「无凭据 / 凭据无效 / 后端不可达」的完整解析结果（无状态模式用）。 */
  resolveIdentity(c: Ctx): IdentityResult;
  /** 有状态模式下的 Dashboard 会话（只看 cookie）。 */
  session(c: Ctx): DashSession | undefined;
  readonly state: MockState;
  /** 受管定时器：reset 时自动清掉。延迟行为一律用它，不要裸 `setTimeout`。 */
  readonly timers: TimerRegistry;
  readonly unimplemented: UnimplementedLog;
}

export function createContext(
  app: MockApp,
  options: MockOptions,
): { ctx: MockContext; installFallback: () => void } {
  const clock = new MockClock(options.clock);
  const timers = new TimerRegistry();
  const faults = new FaultRegistry();
  const events = new ResourceEvents();
  const requests = new RequestLog();
  const unimplemented = new UnimplementedLog();
  const defaults = { autoReply: { ...options.autoReply } };

  const state = buildState({
    bootMs: clock.now(),
    baseSeq: 0,
    resetSeq: 0,
    options: { seed: 'default', dropSessions: false, confirmationSuffix: '' },
    defaults,
  });

  const matrix = new MatrixEngine({ state, clock, timers });
  const bot = new MatrixBot(matrix, timers);
  const { api, installFallback } = createRegistrar(app, {
    basePath: options.basePath,
    clock,
    faults,
    requests,
    state,
    unimplemented,
  });
  const hooks: (() => void)[] = [];

  const reset = (resetOptions: ResetOptions = {}) => {
    timers.clearAll();
    requests.clear();
    bot.reset();
    clock.reset();
    // 真实时钟下 seq 接着递增（05 §9.1：旧 since 得到全量快照）；固定时钟下归零（响应可复现）。
    const keepSeq = resetOptions.keepSeq ?? clock.mode === 'real';
    const base = keepSeq ? state.matrix.seq + 1 : 0;
    const next = buildState({
      bootMs: clock.now(),
      baseSeq: base,
      resetSeq: base,
      options: {
        seed: resetOptions.seed ?? 'default',
        dropSessions: resetOptions.dropSessions ?? false,
        confirmationSuffix: resetOptions.confirmationSuffix ?? '',
      },
      defaults,
      previous: state,
    });
    replaceState(state, next);
    for (const hook of hooks) hook();
    // 放在最后：被 hang 住的请求与挂起的 /sync 醒来时看到的是新状态。
    faults.reset();
    matrix.afterReset();
  };

  const ctx: MockContext = {
    api,
    bot,
    clock,
    controllerDown: (c) =>
      state.system.controller.healthy
        ? null
        : json(
            c,
            {
              error:
                '后端地址全部不可达 (all 1 backend address(es) unreachable)',
              details: [
                { url: state.system.controller.url, error: 'fetch failed' },
              ],
            },
            502,
          ),
    events,
    faults,
    identity: (c) => identityOf(state, c),
    matrix,
    onReset: (hook) => {
      hooks.push(hook);
    },
    options,
    rbac: {
      can,
      levelOnly: (c, action, resourceType, resourceName) =>
        enforceLevelOnly(
          state,
          c,
          action,
          resourceType,
          resourceName,
          clock.now(),
        ),
      serverSide: (c, action, resourceType, resourceName) =>
        enforceServerSide(
          state,
          c,
          action,
          resourceType,
          resourceName,
          clock.now(),
        ),
    },
    requests,
    reset,
    resolveIdentity: (c) => resolveIdentity(state, c),
    session: (c) => sessionOf(state, c),
    state,
    timers,
    unimplemented,
  };
  return { ctx, installFallback };
}
