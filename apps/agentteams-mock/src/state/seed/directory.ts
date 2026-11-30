/**
 * 种子目录：账号、Matrix 身份、Controller 侧交叉引用的唯一来源。
 *
 * Matrix 房间与事件来自 `matrix-fixture.json`（由盘点文档 05 §8.5 抽出）；
 * 这里只放「谁是谁」。B4 / B5 的资源夹具必须从这里取 MXID / 房间 ID / runtime，
 * 不要另写一份（05 §8.2 的交叉引用契约）。
 */

export const SERVER_NAME = 'agentteams.local';
export const HOMESERVER = 'http://agentteams-controller:6167';
export const CONTROLLER_TOKEN = 'mock-controller-token';
export const SETUP_TOKEN = 'mock-setup-token';
export const DASHBOARD_VERSION = '1.4.1';

export function mxid(localpart: string): string {
  return `@${localpart}:${SERVER_NAME}`;
}

export function roomId(localpart: string): string {
  return `!${localpart}:${SERVER_NAME}`;
}

export function localpartOf(userId: string): string {
  return userId.replace(/^@/, '').replace(/:.*$/, '');
}

export type AccountTrack = 'console' | 'matrix';
export type AccountScenario = 'legacy' | 'nolevel' | 'timeout';

export interface SeedAccount {
  username: string;
  password: string;
  /** Dashboard 级别（3 管理员 / 2 可操作 / 1 只读）；`nolevel` 场景为 undefined。 */
  level: number | undefined;
  /** 有状态登录走哪条轨：`console` = Higress Console 管理员，`matrix` = Human 身份。 */
  track: AccountTrack;
  /** 无状态模式下 `/api/auth/session` 返回的 teams。 */
  teams: string[];
  displayname: string;
  scenario?: AccountScenario;
  /** 额外加入的房间（localpart）；种子夹具里已有成员关系的账号留空。 */
  extraRooms: string[];
  /** 是否已在 matrix-fixture.json 的 users 里（有种子 token 与房间）。 */
  inFixture: boolean;
}

/**
 * 账号表（盘点 01 §7 + 05 §8.5.1）。
 * 密码校验同时用于 `/api/auth/login`、`/api/matrix/login`、`/api/matrix/static-login`。
 */
export const SEED_ACCOUNTS: readonly SeedAccount[] = [
  {
    username: 'admin',
    password: 'admin123',
    level: 3,
    track: 'console',
    teams: [],
    displayname: 'Admin',
    extraRooms: [],
    inFixture: true,
  },
  {
    username: 'operator',
    password: 'operator123',
    level: 2,
    track: 'matrix',
    teams: ['alpha'],
    displayname: 'Operator',
    extraRooms: ['lobby'],
    inFixture: false,
  },
  {
    username: 'viewer',
    password: 'viewer123',
    level: 1,
    track: 'matrix',
    teams: ['alpha'],
    displayname: 'Viewer',
    extraRooms: ['lobby'],
    inFixture: false,
  },
  {
    username: 'alice',
    password: 'alice123',
    level: 2,
    track: 'matrix',
    teams: ['alpha'],
    displayname: 'Alice',
    extraRooms: [],
    inFixture: true,
  },
  {
    username: 'observer',
    password: 'observer123',
    level: 1,
    track: 'matrix',
    teams: [],
    displayname: 'Observer',
    extraRooms: [],
    inFixture: true,
  },
  {
    username: 'l1',
    password: 'l1pass',
    level: 3,
    track: 'matrix',
    teams: [],
    displayname: 'L1',
    extraRooms: ['lobby'],
    inFixture: false,
  },
  {
    username: 'l2',
    password: 'l2pass',
    level: 2,
    track: 'matrix',
    teams: ['alpha'],
    displayname: 'L2',
    extraRooms: ['lobby'],
    inFixture: false,
  },
  {
    username: 'l3',
    password: 'l3pass',
    level: 1,
    track: 'matrix',
    teams: ['alpha'],
    displayname: 'L3',
    extraRooms: ['lobby'],
    inFixture: false,
  },
  {
    username: 'legacy',
    password: 'legacy123',
    level: 3,
    track: 'matrix',
    teams: [],
    displayname: 'Legacy',
    scenario: 'legacy',
    extraRooms: [],
    inFixture: false,
  },
  {
    username: 'nolevel',
    password: 'nolevel123',
    level: undefined,
    track: 'matrix',
    teams: [],
    displayname: 'NoLevel',
    scenario: 'nolevel',
    extraRooms: [],
    inFixture: false,
  },
  {
    username: 'timeout',
    password: 'timeout123',
    level: 2,
    track: 'matrix',
    teams: [],
    displayname: 'Timeout',
    scenario: 'timeout',
    extraRooms: [],
    inFixture: false,
  },
];

/** 无状态模式的特殊 Bearer（盘点 01 §7.2）。 */
export const STATELESS_TOKEN_EXPIRED = 'mx-expired';
export const STATELESS_TOKEN_UNREACHABLE = 'mx-unreachable';
export const HOMESERVER_DOWN = 'http://down';

export interface SeedManagerRef {
  name: string;
  runtime: string;
  matrixUserID: string;
  roomID: string;
}

export interface SeedWorkerRef {
  name: string;
  runtime: string;
  team: string;
  role: 'team_leader' | 'worker';
  matrixUserID: string;
  roomID: string;
}

export interface SeedTeamRef {
  name: string;
  teamName: string;
  leaderName: string;
  workerNames: string[];
  admin: null | { name: string };
  teamRoomID: string;
  leaderDMRoomID: string;
}

export interface SeedHumanRef {
  name: string;
  displayName: string;
  matrixUserID: string;
  /** Controller CR 的 permissionLevel（与 Dashboard 级别相反：1 管理员 / 3 只读）。 */
  permissionLevel: number;
  rooms: string[];
}

export interface SeedWorkflowRef {
  project_id: string;
  title: string;
  team_id: string;
  source_room_id: string;
}

/**
 * Controller 侧必须与 Matrix 夹具逐字相等的字段（05 §8.2）。
 * B4 / B5 生成 workers / teams / humans / managers / workflows 时以此为基准补齐其余字段。
 */
export const SEED_DIRECTORY: {
  humans: SeedHumanRef[];
  managers: SeedManagerRef[];
  teams: SeedTeamRef[];
  workers: SeedWorkerRef[];
  workflows: SeedWorkflowRef[];
} = {
  managers: [
    {
      name: 'default',
      runtime: 'openclaw',
      matrixUserID: mxid('manager'),
      roomID: roomId('ops'),
    },
  ],
  workers: [
    {
      name: 'alpha-lead',
      runtime: 'qwenpaw',
      team: 'alpha',
      role: 'team_leader',
      matrixUserID: mxid('alpha-lead'),
      roomID: '',
    },
    {
      name: 'coder',
      runtime: 'openclaw',
      team: 'alpha',
      role: 'worker',
      matrixUserID: mxid('coder'),
      roomID: roomId('coder'),
    },
    {
      name: 'reviewer',
      runtime: 'copaw',
      team: 'alpha',
      role: 'worker',
      matrixUserID: mxid('reviewer'),
      roomID: '',
    },
    {
      name: 'tester',
      runtime: 'hermes',
      team: 'alpha',
      role: 'worker',
      matrixUserID: mxid('tester'),
      roomID: '',
    },
    {
      name: 'beta-lead',
      runtime: 'openclaw',
      team: 'beta',
      role: 'team_leader',
      matrixUserID: mxid('beta-lead'),
      roomID: '',
    },
  ],
  teams: [
    {
      name: 'alpha',
      teamName: 'Alpha 团队',
      leaderName: 'alpha-lead',
      workerNames: ['coder', 'reviewer', 'tester'],
      admin: { name: 'admin' },
      teamRoomID: roomId('alpha-team'),
      leaderDMRoomID: roomId('alpha-lead-dm'),
    },
    {
      name: 'beta',
      teamName: 'Beta 团队',
      leaderName: 'beta-lead',
      workerNames: [],
      admin: null,
      teamRoomID: roomId('beta-team'),
      leaderDMRoomID: '',
    },
  ],
  humans: [
    {
      name: 'admin',
      displayName: 'Admin',
      matrixUserID: mxid('admin'),
      permissionLevel: 1,
      rooms: [],
    },
    {
      name: 'alice',
      displayName: 'Alice',
      matrixUserID: mxid('alice'),
      permissionLevel: 2,
      rooms: [roomId('alice-notes')],
    },
    {
      name: 'observer',
      displayName: 'Observer',
      matrixUserID: mxid('observer'),
      permissionLevel: 3,
      rooms: [],
    },
  ],
  workflows: [
    {
      project_id: 'proj-login',
      title: '登录页重构',
      team_id: 'alpha',
      source_room_id: roomId('proj-login'),
    },
  ],
};
