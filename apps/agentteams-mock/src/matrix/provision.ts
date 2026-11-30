import type { MockContext } from '../context';
import type { MockState } from '../state/index';
import type { Room } from '../state/slices/matrix';

import { findTeam, findWorker } from '../state/resource-lookup';
import { mxid, roomId } from '../state/seed/directory';

/**
 * 资源 ↔ Matrix 房间的联动：新建 Worker / Team 时建好聊天房间，删除时让成员离开。
 *
 * 源里这件事是 Controller 做的（Dashboard 只读 `roomID` / `teamRoomID` / `leaderDMRoomID`），
 * 没有源码可对；这里的规则是照种子夹具的样子定的（盘点 05 §8.5）：
 *
 * | 房间 | ID | 创建者 | 成员 |
 * | --- | --- | --- | --- |
 * | Worker 房间 | `!<worker>` | `@manager` | `@admin`、Worker（同种子 `!coder`） |
 * | 团队房间 | `!<team>-team`，名字 `<team> 团队房间` | `@manager` | `@manager`、负责人、成员 Worker、团队管理员与 humanMembers；`@admin` 不在其中时由 `@manager` 邀请（同种子 `!beta-team`） |
 * | 负责人私聊 | `!<leader>-dm` | `@manager` | 团队管理员（没有则 `@admin`）、负责人（同种子 `!alpha-lead-dm`） |
 *
 * 房间 ID 由主表所在的域在建行时用下面三个 `*RoomIdFor` 取（只读 Matrix 状态），
 * 本模块订阅事件后按主表里的 ID 建房间——Matrix 状态只在这里写。
 *
 * 不做的事：Team 建好之后的成员增减（`PUT /teams/:name`）不同步到房间；
 * Human / Manager 的创建不建 Matrix 账号与房间。
 */
const MANAGER = mxid('manager');
const ADMIN = mxid('admin');

export function teamRoomName(team: string): string {
  return `${team} 团队房间`;
}

/**
 * 取一个「没被别人占用」的房间 ID：首选 `!<base>`；已存在且不是自己的（`mine` 为假）
 * 就在前面加 `<prefix>-` 再试。已存在且是自己的 = 删了重建，沿用原房间。
 */
function claim(
  state: MockState,
  base: string,
  prefix: string,
  mine: (room: Room) => boolean,
): string {
  let local = base;
  for (;;) {
    const room = state.matrix.rooms[roomId(local)];
    if (!room || mine(room)) return roomId(local);
    local = `${prefix}-${local}`;
  }
}

/** Worker 房间的 ID（如 `!coder:agentteams.local`）。 */
export function workerRoomIdFor(state: MockState, worker: string): string {
  const member = mxid(worker);
  return claim(
    state,
    worker,
    'worker',
    (room) => room.members[member] !== undefined,
  );
}

/** 团队房间的 ID（如 `!alpha-team:agentteams.local`）。 */
export function teamRoomIdFor(state: MockState, team: string): string {
  const name = teamRoomName(team);
  return claim(state, `${team}-team`, 'team', (room) => room.name === name);
}

/** 负责人私聊房间的 ID（如 `!alpha-lead-dm:agentteams.local`）。 */
export function leaderDmRoomIdFor(state: MockState, leader: string): string {
  const member = mxid(leader);
  return claim(
    state,
    `${leader}-dm`,
    'dm',
    (room) => room.members[member] !== undefined,
  );
}

export function registerMatrixProvisioning(ctx: MockContext): void {
  const { events, matrix } = ctx;

  /** Worker 的 Matrix 身份（种子里只有 Matrix 夹具用到的那几个 Worker 有）。 */
  const ensureWorkerUser = (name: string): string => {
    const userId = mxid(name);
    const worker = findWorker(ctx.state, name);
    const existing = matrix.slice.users[userId];
    if (existing) {
      if (existing.kind === 'worker' && worker) {
        existing.runtime = worker.runtime;
      }
      return userId;
    }
    matrix.slice.users[userId] = {
      user_id: userId,
      displayname: name,
      kind: 'worker',
      ...(worker ? { runtime: worker.runtime } : {}),
    };
    return userId;
  };

  /** 房间不存在就建；存在（删了重建）就把该在的人补回来。 */
  const ensureRoom = (spec: {
    invites?: string[];
    members: string[];
    name?: string;
    room_id: string;
  }): void => {
    const members = [...new Set(spec.members)];
    const invites = (spec.invites ?? []).filter((id) => !members.includes(id));
    if (!matrix.slice.rooms[spec.room_id]) {
      matrix.createRoom({
        creator: MANAGER,
        invites: invites.map((id) => ({ inviter: MANAGER, user_id: id })),
        members,
        room_id: spec.room_id,
        ...(spec.name === undefined ? {} : { name: spec.name }),
      });
      return;
    }
    for (const userId of members) {
      if (matrix.membership(spec.room_id, userId) !== 'join') {
        matrix.setMembership(spec.room_id, userId, 'join', userId);
      }
    }
    for (const userId of invites) {
      const current = matrix.membership(spec.room_id, userId);
      if (current !== 'join' && current !== 'invite') {
        matrix.setMembership(spec.room_id, userId, 'invite', MANAGER);
      }
    }
  };

  /** 让某人离开一个房间（由 `@manager` 移出）；本来就不在则不动。 */
  const leave = (room: string, userId: string): void => {
    const current = matrix.membership(room, userId);
    if (current === 'join' || current === 'invite') {
      matrix.setMembership(room, userId, 'leave', MANAGER);
    }
  };

  /** 房间关闭：所有成员离开。房间与历史留在状态里，同名资源重建时沿用。 */
  const closeRoom = (room: string | undefined): void => {
    if (!room) return;
    const members = matrix.slice.rooms[room]?.members;
    if (!members) return;
    for (const userId of Object.keys(members)) leave(room, userId);
  };

  /** 有 Matrix 身份的 Human（运行期新建的 Human 没有，跳过）。 */
  const humanIds = (names: readonly string[]): string[] =>
    names
      .filter((name) => name !== '')
      .map((name) => mxid(name))
      .filter((id) => matrix.slice.users[id] !== undefined);

  events.on('worker.created', ({ name }) => {
    const userId = ensureWorkerUser(name);
    const worker = findWorker(ctx.state, name);
    if (!worker) return;
    if (worker.roomID !== '') {
      ensureRoom({ room_id: worker.roomID, members: [ADMIN, userId] });
    }
    // 建出来就在某个团队里（工坊落地到已有团队）：进团队房间。
    const team =
      worker.team === '' ? undefined : findTeam(ctx.state, worker.team);
    if (team && team.teamRoomID !== '' && matrix.slice.rooms[team.teamRoomID]) {
      ensureRoom({ room_id: team.teamRoomID, members: [userId] });
    }
  });

  events.on('worker.deleted', ({ name, roomID }) => {
    const userId = mxid(name);
    for (const room of [...matrix.slice.roomOrder]) leave(room, userId);
    closeRoom(roomID);
  });

  events.on('team.created', ({ name }) => {
    const team = findTeam(ctx.state, name);
    if (!team) return;
    const workers = [team.leaderName, ...team.workerNames]
      .filter((worker) => worker !== '')
      .map((worker) => ensureWorkerUser(worker));
    const humans = humanIds([team.adminName, ...team.humanMembers]);
    if (team.teamRoomID !== '') {
      ensureRoom({
        room_id: team.teamRoomID,
        name: teamRoomName(name),
        members: [MANAGER, ...workers, ...humans],
        invites: [ADMIN],
      });
    }
    if (team.leaderDMRoomID !== '' && team.leaderName !== '') {
      const [owner] = humanIds([team.adminName]);
      ensureRoom({
        room_id: team.leaderDMRoomID,
        members: [owner ?? ADMIN, mxid(team.leaderName)],
      });
    }
  });

  events.on('team.deleted', ({ leaderDMRoomID, teamRoomID }) => {
    closeRoom(teamRoomID);
    closeRoom(leaderDMRoomID);
  });
}
