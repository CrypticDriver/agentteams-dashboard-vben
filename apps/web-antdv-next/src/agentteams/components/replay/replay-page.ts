import type { AuditEvent } from '@/hooks/use-audit-events';
import type { MatrixEvent } from '@/lib/matrix-api';

import { atFetch } from '@/core/request';
import { parseAuditRef } from '@/lib/replay/audit-ref';
import { parseReplayJsonl } from '@/lib/replay/parse-replay';

export interface ReplayBundle {
  replayId: string;
  createdAt: string;
  room: string;
  exportedBy?: string;
  messages?: number;
  files: Record<string, string | { content?: string; path: string }>;
  auditEvents?: AuditEvent[];
}

export const REPLAY_AUDIT_LIMIT = 500;

const REPLAY_ID_PATTERN = /^[a-f0-9]{32}$/;

export function isReplayId(id: string): boolean {
  return REPLAY_ID_PATTERN.test(id);
}

/** 所有 jsonl 文件按文件名排序后合并，再按时间戳升序。 */
export function collectReplayEvents(bundle: ReplayBundle): MatrixEvent[] {
  const allEvents: MatrixEvent[] = [];
  const entries = Object.entries(bundle.files ?? {}).toSorted(([a], [b]) =>
    a.localeCompare(b),
  );

  for (const [, file] of entries) {
    const content = typeof file === 'string' ? file : (file.content ?? '');
    if (content) {
      allEvents.push(...parseReplayJsonl(content));
    }
  }

  return allEvents.toSorted((a, b) => a.origin_server_ts - b.origin_server_ts);
}

/** 回放包里没带审计快照时，从全量审计里筛出该房间的记录（D-2）。 */
export function filterRoomAuditEvents(
  all: readonly AuditEvent[],
  room: string,
): AuditEvent[] {
  return all.filter((ev) => {
    const ref = parseAuditRef(ev);
    return ref.roomId === room || ev.entity_name === room;
  });
}

export type ReplayLoadResult =
  | { bundle: ReplayBundle; status: 'ok' }
  | { status: 'missing' }
  | { status: 'unauthorized' };

/**
 * 原版是服务端读 `<replayDir>/<id>.json`；读不到或不是 JSON 一律当作不存在。
 * 401 单独分出来：原版页面不需要登录，接口没对未登录放开时由外壳转去登录。
 */
export async function fetchReplayBundle(id: string): Promise<ReplayLoadResult> {
  try {
    const res = await atFetch(
      `/api/agentteams/replay/export?id=${encodeURIComponent(id)}`,
    );
    if (res.status === 401) return { status: 'unauthorized' };
    if (!res.ok) return { status: 'missing' };
    return { bundle: (await res.json()) as ReplayBundle, status: 'ok' };
  } catch {
    return { status: 'missing' };
  }
}
