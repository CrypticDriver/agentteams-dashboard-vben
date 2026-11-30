import type { MockContext } from '../../context';

import { dropTeam, dropWorker } from '../../state/slices/worker-runtime/store';
import { registerApproval } from './worker-runtime/approval';
import { registerChannels } from './worker-runtime/channels';
import { registerObjectFiles } from './worker-runtime/object-files';
import { registerPlugins } from './worker-runtime/plugins';
import { registerSessions } from './worker-runtime/sessions';
import { registerSkills } from './worker-runtime/skills';
import { registerWorkspaceFiles } from './worker-runtime/workspace-files';

/**
 * B4d：Worker 运行面、Team files / modules、packages（盘点 03 §5、§6 部分、§9.1）。
 *
 * 本文件是该任务的唯一入口（`../index.ts` 已接好）；路由按域拆在 `./worker-runtime/`，
 * 数据在 `state.workerRuntime`（对象存储部分落在平台域的主桶里）。说明见
 * `docs/b4d-worker-runtime.md`。
 */
export function register(ctx: MockContext): void {
  registerChannels(ctx);
  registerSessions(ctx);
  registerApproval(ctx);
  registerWorkspaceFiles(ctx);
  registerObjectFiles(ctx);
  registerSkills(ctx);
  registerPlugins(ctx);

  // 生命周期联动：回调里现取 `ctx.state`（reset 之后引用会换）。
  ctx.events.on('worker.deleted', ({ name }) => {
    dropWorker(ctx.state, name);
  });
  ctx.events.on('team.deleted', ({ name }) => {
    dropTeam(ctx.state, name);
  });
}
