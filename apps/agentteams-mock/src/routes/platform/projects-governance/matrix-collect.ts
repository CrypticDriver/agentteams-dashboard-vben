import type { MockContext } from '../../../context';

import { HOMESERVER_DOWN } from '../../../state/seed/directory';
import {
  exportFileContent,
  exportFileKey,
} from '../../../state/slices/governance/matrix-export';

export interface MatrixExportOptions {
  homeserver: string;
  messagesOnly: boolean;
  redact: boolean;
  roomFilter: string;
  sinceEpochSec: number;
  token: string;
}

export interface MatrixExportResult {
  error?: string;
  files: Record<string, string>;
  messages: number;
  rooms: number;
}

const UNKNOWN_TOKEN = {
  errcode: 'M_UNKNOWN_TOKEN',
  error: 'Invalid access token',
  soft_logout: false,
};

/**
 * 源 `debug-log/matrix.ts` 的 `exportMatrixMessages`：用浏览器带来的 Matrix token
 * 把「已加入的房间」各导出成一份 JSONL。回放导出（#63）与调试包（#71）共用。
 *
 * mock 的规则：homeserver 只认「不可达」那一个地址（与 `/api/matrix/*` 一致），
 * token 无效时 `joined_rooms` 报 401，其余按 Matrix 引擎里的时间线算。
 */
export function exportMatrixMessages(
  ctx: MockContext,
  options: MatrixExportOptions,
): MatrixExportResult {
  const result: MatrixExportResult = { files: {}, messages: 0, rooms: 0 };
  if (options.homeserver.replace(/\/+$/, '') === HOMESERVER_DOWN) {
    result.error = 'fetch failed';
    return result;
  }
  const token = ctx.matrix.token(options.token);
  if (!token) {
    result.error = `Matrix API 401 on joined_rooms: ${JSON.stringify(UNKNOWN_TOKEN)}`;
    return result;
  }
  const sinceMs = Math.floor(options.sinceEpochSec * 1000);
  for (const roomId of ctx.matrix.joinedRooms(token.user_id)) {
    const room = ctx.matrix.slice.rooms[roomId];
    if (!room) continue;
    const name = room.name ?? '';
    const filter = options.roomFilter;
    if (filter && !roomId.includes(filter) && !name.includes(filter)) continue;
    // 源是从新往旧翻页，碰到第一条早于起点的事件就停。
    const firstOlder = room.timeline.findLastIndex(
      (event) => event.origin_server_ts < sinceMs,
    );
    const events = room.timeline
      .slice(firstOlder + 1)
      .filter(
        (event) => !options.messagesOnly || event.type === 'm.room.message',
      );
    if (events.length === 0) continue;
    result.files[exportFileKey(name, roomId)] = exportFileContent(
      events,
      options.redact,
    );
    result.rooms += 1;
    result.messages += events.length;
  }
  return result;
}
