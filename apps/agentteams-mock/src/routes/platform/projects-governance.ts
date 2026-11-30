import type { MockContext } from '../../context';

import { registerAudit } from './projects-governance/audit';
import { registerCodingRuns } from './projects-governance/coding-runs';
import { registerDiagnostics } from './projects-governance/diagnostics';
import { registerProjectMeta } from './projects-governance/project-meta';
import { registerProjects } from './projects-governance/projects';
import { registerReplay } from './projects-governance/replay';
import { registerSpeech } from './projects-governance/speech';
import { registerTracing } from './projects-governance/tracing';

/**
 * B5b：项目与任务 / 编码执行 / 审计与回放 / tracing / 日志 / 语音（盘点 04 E–J 组，#40–#76）。
 *
 * 本文件是该任务的唯一入口（`../index.ts` 已接好）；一域一文件放在 `./projects-governance/`，
 * 在这里按顺序调用。说明见 docs/b5b-projects-governance.md。
 */
export function register(ctx: MockContext): void {
  registerProjects(ctx);
  registerProjectMeta(ctx);
  registerCodingRuns(ctx);
  registerAudit(ctx);
  registerReplay(ctx);
  registerTracing(ctx);
  registerDiagnostics(ctx);
  registerSpeech(ctx);
}
