import type { MockContext } from '../../context';

import { findWorker } from '../../state/resource-lookup';
import {
  dropWorkerConfig,
  ensureMemberConfig,
} from '../../state/slices/worker-config/store';
import { registerCodingCli } from './worker-config/coding-cli';
import { registerLoops } from './worker-config/loops';
import { registerMemberConfig } from './worker-config/member-config';
import { registerRuntimeConfig } from './worker-config/runtime-config';
import { registerTools } from './worker-config/tools';

/**
 * B4b —— 盘点 03 §4：Worker 配置面（22 条 route+method，源里全部是 `proxyToAgentTeams` 薄代理）。
 *
 *   §4.1 runtime-config（QwenPaw，ETag 锁）+ restart   → worker-config/runtime-config.ts
 *   §4.2 member-config（openclaw / hermes，rev 锁 + 回滚）、§4.3 surface → worker-config/member-config.ts
 *   §4.4 loops                                          → worker-config/loops.ts
 *   §4.5 tools                                          → worker-config/tools.ts
 *   §4.6 coding-cli                                     → worker-config/coding-cli.ts
 *
 * Worker 是否存在 / runtime 一律问 `resource-lookup.findWorker`；数据在 `state.workerConfig`。
 */
export function register(ctx: MockContext): void {
  registerRuntimeConfig(ctx);
  registerMemberConfig(ctx);
  registerLoops(ctx);
  registerTools(ctx);
  registerCodingCli(ctx);

  // Worker 被删 → 清它名下的配置面数据；同名重建 → 从缺省值重新开始。
  // 回调里现取 ctx.state（reset 会换 slice）。
  ctx.events.on('worker.deleted', ({ name }) => {
    const slice = ctx.state.workerConfig;
    dropWorkerConfig(slice, name);
    // 按名字点名的故障开关也一并摘掉，同名重建不带着上一个 Worker 的故障。
    const { switches } = slice;
    switches.codingCliUnavailable = switches.codingCliUnavailable.filter(
      (worker) => worker !== name,
    );
    switches.restartConflict = switches.restartConflict.filter(
      (worker) => worker !== name,
    );
  });
  ctx.events.on('worker.created', ({ name }) => {
    dropWorkerConfig(ctx.state.workerConfig, name);
  });
  // 换了 runtime 等于换了一个容器：旧 runtime 的配置面数据作废，新 runtime 从缺省值开始。
  ctx.events.on('worker.runtime-changed', ({ name }) => {
    dropWorkerConfig(ctx.state.workerConfig, name);
  });
  // Worker 进程重新起来（两条重启路由、唤醒、换镜像落地）：磁盘上的配置全部生效，
  // 运行快照追平、待重启清空。
  ctx.events.on('worker.restarted', ({ name }) => {
    const worker = findWorker(ctx.state, name);
    if (!worker) return;
    const member = ensureMemberConfig(
      ctx.state.workerConfig,
      name,
      worker.runtime,
    );
    if (!member) return;
    member.running = structuredClone(member.values);
    member.pendingRestart = [];
    member.applied = 'applied';
  });
}
