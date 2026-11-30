import type { MockContext } from '../../../context';
import type { MockState } from '../../../state/index';
import type { TeamRow } from '../../../state/slices/resources';
import type { JsonObject } from '../../../types';

import { param, query, readJson } from '../../../http/respond';
import { leaderDmRoomIdFor, teamRoomIdFor } from '../../../matrix/provision';
import { LLM_FIELDS } from '../../../state/slices/resources/types';
import { isRecord } from '../../../types';
import {
  bumpSpec,
  cancelPending,
  delayOf,
  isRemoving,
  membersOf,
  noContent,
  proxied,
  schedule,
  settle,
  teamTable,
  teamView,
  upstreamError,
  workerTable,
} from './store';

const NAME_PATTERN = /^[A-Z0-9][\w.-]*$/i;
const ATTENTION_STATUSES: ReadonlySet<string> = new Set([
  'all',
  'open',
  'overdue',
  'resolved',
]);

interface Member {
  name: string;
  role: string;
}

interface Failure {
  message: string;
  status: number;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** `workerMembers` → 去空白、按名字去重；不是数组返回 `undefined`。 */
function parseMembers(value: unknown): Member[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: Member[] = [];
  for (const item of value as unknown[]) {
    if (!isRecord(item)) continue;
    const name = textOf(item.name).trim();
    if (name === '' || out.some((member) => member.name === name)) continue;
    out.push({ name, role: textOf(item.role).trim() || 'worker' });
  }
  return out;
}

/** 成员表校验（docs/INTERFACES.md：恰好一个 team_leader；引用的 Worker 必须存在）。 */
function membersError(
  state: MockState,
  team: string,
  members: Member[],
): Failure | null {
  const leaders = members.filter((member) => member.role === 'team_leader');
  if (leaders.length !== 1) {
    return {
      status: 400,
      message: 'workerMembers must contain exactly one team_leader',
    };
  }
  const workers = workerTable(state);
  for (const member of members) {
    const worker = workers[member.name];
    if (!worker || isRemoving(state, member.name)) {
      return {
        status: 400,
        message: `referenced Worker ${member.name} does not exist`,
      };
    }
    if (worker.team !== '' && worker.team !== team) {
      return {
        status: 409,
        message: `worker ${member.name} is already a member of team ${worker.team}`,
      };
    }
  }
  return null;
}

/** 整表替换成员：名单外的旧成员脱队，名单内的写上团队与角色。 */
function replaceMembers(
  state: MockState,
  team: string,
  members: Member[],
): void {
  const workers = workerTable(state);
  for (const worker of membersOf(state, team)) {
    if (members.some((member) => member.name === worker.name)) continue;
    worker.team = '';
    worker.role = '';
  }
  for (const member of members) {
    const worker = workers[member.name];
    if (!worker) continue;
    worker.team = team;
    worker.role = member.role;
  }
  bumpSpec(state);
}

/** 可清空的字符串字段：`null` 或空串 = 清除（盘点 03 §6 PUT）。 */
function applyClearable(
  team: TeamRow,
  key: 'heartbeatEvery' | 'subagentModel',
  value: unknown,
): void {
  if (value === null || value === '') Reflect.deleteProperty(team, key);
  else if (typeof value === 'string') team[key] = value;
}

/** Team spec 的合并写入：缺省键不改。创建与更新共用。 */
function applySpec(team: TeamRow, body: JsonObject): void {
  const teamName = textOf(body.teamName).trim();
  if (teamName !== '') team.teamName = teamName;
  if (typeof body.description === 'string') team.description = body.description;
  if (typeof body.workerIdleTimeout === 'string' && body.workerIdleTimeout) {
    team.workerIdleTimeout = body.workerIdleTimeout;
  }
  if (typeof body.peerMentions === 'boolean') {
    team.peerMentions = body.peerMentions;
  }
  if (body.admin === null) team.admin = null;
  else if (isRecord(body.admin) && typeof body.admin.name === 'string') {
    team.admin = body.admin.name === '' ? null : { name: body.admin.name };
  }
  if (Array.isArray(body.humanMembers)) {
    team.humanMembers = (body.humanMembers as unknown[]).filter(
      (item): item is string => typeof item === 'string',
    );
  }
  applyClearable(team, 'heartbeatEvery', body.heartbeatEvery);
  applyClearable(team, 'subagentModel', body.subagentModel);
  for (const key of LLM_FIELDS) {
    const value = body[key];
    if (typeof value !== 'string') continue;
    if (value === '') Reflect.deleteProperty(team, key);
    else team[key] = value;
  }
}

export function registerTeams(ctx: MockContext): void {
  const { state } = ctx;

  ctx.api.get(
    '/api/agentteams/teams',
    (c) => {
      const down = ctx.controllerDown(c);
      if (down) return down;
      settle(ctx);
      return proxied(
        c,
        Object.values(teamTable(state)).map((team) => teamView(state, team)),
      );
    },
    { name: 'teams.list', audit: 'proxy' },
  );

  ctx.api.post(
    '/api/agentteams/teams',
    async (c) => {
      const denied = ctx.rbac.serverSide(c, 'create', 'team', '*');
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      settle(ctx);

      const body = await readJson(c);
      if (!isRecord(body)) return upstreamError(c, 400, 'invalid request body');
      const name = textOf(body.name).trim();
      if (name === '') return upstreamError(c, 400, 'name is required');
      if (!NAME_PATTERN.test(name)) {
        return upstreamError(c, 400, `invalid team name: ${name}`);
      }
      const teams = teamTable(state);
      if (teams[name]) {
        return upstreamError(c, 409, `team ${name} already exists`);
      }
      const members = parseMembers(body.workerMembers) ?? [];
      const failure = membersError(state, name, members);
      if (failure) return upstreamError(c, failure.status, failure.message);

      const team: TeamRow = {
        name,
        teamName: name,
        description: '',
        admin: null,
        humanMembers: [],
        leaderHeartbeat: null,
        workerIdleTimeout: '720m',
        // 房间由 Matrix 侧订阅 `team.created` 后按这两个 ID 建（matrix/provision.ts）。
        teamRoomID: teamRoomIdFor(state, name),
        leaderDMRoomID: leaderDmRoomIdFor(
          state,
          members.find((member) => member.role === 'team_leader')?.name ?? '',
        ),
        // 创建窗口内 phase 报 Pending，到点转正。
        pending: true,
      };
      applySpec(team, body);
      teams[name] = team;
      replaceMembers(state, name, members);
      ctx.events.emit('team.created', { name });
      schedule(ctx, 'team', name, 'unpend', delayOf(state, 'teamPendingMs', 0));
      return proxied(c, teamView(state, team), 201);
    },
    { name: 'teams.create', audit: 'proxy' },
  );

  ctx.api.put(
    '/api/agentteams/teams/:name',
    async (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.serverSide(c, 'update', 'team', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      settle(ctx);

      const body = await readJson(c);
      if (!isRecord(body)) return upstreamError(c, 400, 'invalid request body');
      const team = teamTable(state)[name];
      if (!team) return upstreamError(c, 404, 'team not found');
      // 带 workerMembers 才动成员（整表替换）；先校验，失败时什么都不改。
      const members = parseMembers(body.workerMembers);
      if (members) {
        const failure = membersError(state, name, members);
        if (failure) return upstreamError(c, failure.status, failure.message);
      }
      applySpec(team, body);
      if (members) replaceMembers(state, name, members);
      return proxied(c, teamView(state, team));
    },
    { name: 'teams.update', audit: 'proxy' },
  );

  ctx.api.delete(
    '/api/agentteams/teams/:name',
    (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.serverSide(c, 'delete', 'team', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      settle(ctx);

      const teams = teamTable(state);
      const team = teams[name];
      if (!team) return upstreamError(c, 404, 'team not found');
      const { leaderDMRoomID, teamRoomID } = team;
      // 立即移除；成员 Worker 保留，变为未归属。
      replaceMembers(state, name, []);
      Reflect.deleteProperty(teams, name);
      Reflect.deleteProperty(state.resources.attention, name);
      cancelPending(state, 'team', name);
      ctx.events.emit('team.deleted', { name, leaderDMRoomID, teamRoomID });
      return noContent(c);
    },
    { name: 'teams.delete', audit: 'proxy' },
  );

  ctx.api.get(
    '/api/agentteams/teams/:name/attention',
    (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.serverSide(c, 'view', 'team', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      settle(ctx);

      const status = query(c, 'status') ?? 'open';
      if (!ATTENTION_STATUSES.has(status)) {
        return upstreamError(c, 400, `invalid status: ${status}`);
      }
      const rawLimit = query(c, 'limit');
      const limit = rawLimit === undefined ? 200 : Number(rawLimit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
        return upstreamError(c, 400, 'limit must be between 1 and 1000');
      }
      if (!teamTable(state)[name]) {
        return upstreamError(c, 404, 'team not found');
      }

      const now = ctx.clock.now();
      const records = state.resources.attention[name];
      const rows = (Array.isArray(records) ? records : [])
        .map((record) => ({
          ...record,
          overdue: !record.resolved && now > Date.parse(record.timeoutAt),
        }))
        .filter((item) => {
          if (status === 'all') return true;
          if (status === 'resolved') return item.resolved;
          if (status === 'overdue') return item.overdue;
          return !item.resolved;
        });
      const items = rows.slice(0, limit);
      const truncated = rows.length > items.length;
      const headers: Record<string, string> = {};
      if (truncated) headers['x-attention-truncated'] = 'true';
      return proxied(
        c,
        { team_id: name, items, count: items.length, truncated },
        200,
        headers,
      );
    },
    { name: 'teams.attention', audit: 'proxy' },
  );
}
