import type { MockContext } from '../../../context';

import { json } from '../../../http/respond';

interface Dated {
  createdAt?: unknown;
}

/** 源按 `createdAt`（毫秒）倒序；缺失的排最后。 */
function newestFirst<T extends Dated>(rows: readonly T[]): T[] {
  const at = (row: T): number =>
    typeof row.createdAt === 'number' ? row.createdAt : 0;
  return rows.toSorted((a, b) => at(b) - at(a));
}

/**
 * 盘点 03 §6 `GET /team-tasks`：BFF 本地扫对象存储拼出的任务看板快照。
 * 不经 Controller、没有权限门、永远 200（失败写在 `error` 字段里）。
 */
export function registerTeamTasks(ctx: MockContext): void {
  const { state } = ctx;

  ctx.api.get(
    '/api/agentteams/team-tasks',
    (c) => {
      const board = state.resources.taskBoard;
      const scannedAt = ctx.clock.now();
      const bucket =
        typeof board.bucket === 'string' && board.bucket !== ''
          ? board.bucket
          : null;
      if (bucket === null) {
        return json(c, {
          tasks: [],
          projects: [],
          scannedKeys: [],
          matchedPrefixes: [],
          bucket: null,
          scannedAt,
          error:
            'No bucket configured (AGENTTEAMS_FS_BUCKET or AGENTTEAMS_MINIO_BUCKET)',
        });
      }
      // 对象存储客户端起不来：桶名保留，集合全空。
      if (typeof board.error === 'string' && board.error !== '') {
        return json(c, {
          tasks: [],
          projects: [],
          scannedKeys: [],
          matchedPrefixes: [],
          bucket,
          scannedAt,
          error: board.error,
        });
      }
      const listOf = <T>(value: T[]): T[] =>
        Array.isArray(value) ? value : [];
      return json(c, {
        tasks: newestFirst(listOf(board.tasks)),
        projects: newestFirst(listOf(board.projects)),
        scannedKeys: listOf(board.scannedKeys),
        matchedPrefixes: listOf(board.matchedPrefixes),
        bucket,
        scannedAt,
      });
    },
    { name: 'team-tasks.list' },
  );
}
