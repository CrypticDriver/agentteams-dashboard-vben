import type { MockContext } from '../../../context';
import type { ReplayBundle } from '../../../state/slices/governance';
import type { Ctx } from '../../../types';

import { createHash } from 'node:crypto';

import { bearerToken, json, query, readJson } from '../../../http/respond';
import { auditForRoom, listAudit } from '../../../state/slices/governance';
import { isRecord } from '../../../types';
import { exportMatrixMessages } from './matrix-collect';
import { governanceOf, isoNow } from './shared';

const REPLAY_ID = /^[a-f0-9]{32}$/;

/** 源里是 16 字节随机数；mock 用计数器的 md5，同一串操作每次得到同一个 id。 */
function nextReplayId(ctx: MockContext): string {
  const replay = governanceOf(ctx).replay;
  replay.counter += 1;
  return createHash('md5')
    .update(`agentteams-mock-replay-${replay.counter}`)
    .digest('hex');
}

// #63 —— 把一个房间的消息导出成脱敏的回放包。
async function exportReplay(ctx: MockContext, c: Ctx): Promise<Response> {
  const identity = ctx.identity(c);
  if (!identity) return json(c, { error: '登录后才能导出会话回放' }, 401);
  const raw = await readJson(c);
  if (raw === undefined) return json(c, { error: 'Invalid JSON body' }, 400);
  const body = isRecord(raw) ? raw : {};
  const homeserver = typeof body.homeserver === 'string' ? body.homeserver : '';
  const room = typeof body.room === 'string' ? body.room : '';
  const sinceEpochSec =
    typeof body.sinceEpochSec === 'number' &&
    Number.isFinite(body.sinceEpochSec)
      ? body.sinceEpochSec
      : 0;
  if (!homeserver || !room) {
    return json(c, { error: 'homeserver and room are required' }, 400);
  }
  const token = bearerToken(c);
  if (!token) return json(c, { error: 'Missing Matrix access token' }, 401);

  const result = exportMatrixMessages(ctx, {
    homeserver,
    token,
    sinceEpochSec,
    redact: true,
    roomFilter: room,
    messagesOnly: true,
  });
  if (result.error || result.messages === 0) {
    return json(
      c,
      {
        error: result.error || 'no messages exported for the given room filter',
      },
      502,
    );
  }

  const bundle: ReplayBundle = {
    replayId: nextReplayId(ctx),
    createdAt: isoNow(ctx),
    room,
    exportedBy: identity.username,
    messages: result.messages,
    files: result.files,
    // 该房间相关的审计快照（HITL / 发布 …）一并存进回放包。
    auditEvents: auditForRoom(listAudit(ctx.state, { limit: 500 }), room),
  };
  governanceOf(ctx).replay.bundles.push(bundle);
  return json(c, {
    replayId: bundle.replayId,
    url: `/replay/${bundle.replayId}`,
    messages: bundle.messages,
  });
}

// #64 —— `?room=` 找该房间最新的回放（审计互查深链）；`?id=` 凭 id 读回放包。
function getReplay(ctx: MockContext, c: Ctx): Response {
  const room = query(c, 'room');
  const { bundles } = governanceOf(ctx).replay;
  if (room !== undefined) {
    const identity = ctx.identity(c);
    if (!identity || (identity.level ?? 0) < 2) {
      return json(
        c,
        { success: false, error: '需要审计权限', requiredLevel: 2 },
        403,
      );
    }
    let latest: ReplayBundle | undefined;
    let latestTime = 0;
    for (const bundle of bundles) {
      if (bundle.room !== room) continue;
      const time = Date.parse(bundle.createdAt) || 0;
      if (time >= latestTime) {
        latestTime = time;
        latest = bundle;
      }
    }
    if (!latest) return json(c, { found: false, room }, 404);
    return json(c, {
      found: true,
      replayId: latest.replayId,
      url: `/replay/${latest.replayId}`,
    });
  }
  // 按 id 读不看等级：id 本身就是凭据（128 位）。
  const id = query(c, 'id') ?? '';
  if (!REPLAY_ID.test(id)) return json(c, { error: 'invalid replay id' }, 400);
  const bundle = bundles.find((item) => item.replayId === id);
  if (!bundle) return json(c, { error: 'replay not found' }, 404);
  return json(c, bundle);
}

/** G 组 #63 / #64。 */
export function registerReplay(ctx: MockContext): void {
  const { api } = ctx;
  api.post('/api/agentteams/replay/export', (c) => exportReplay(ctx, c), {
    name: 'replay.export',
  });
  api.get('/api/agentteams/replay/export', (c) => getReplay(ctx, c), {
    name: 'replay.get',
  });
}
