import type { SeedEnv } from '../seed-env';
import type {
  FileArea,
  FileObject,
  HumanRecord,
  ManagerLogLine,
  PeopleSlice,
  PeopleSwitches,
  TrashRecord,
} from './people/types';

import {
  DASHBOARD_VERSION,
  mxid,
  roomId,
  SEED_ACCOUNTS,
  SEED_DIRECTORY,
} from '../seed/directory';
import { fromBase64, paddedText, toBase64, utf8Bytes } from './people/bytes';

/**
 * 盘点 03 §7 / §8：Humans（含文件区 / 回收站 / 配额 / 同步）与 Managers。
 *
 * - `humans` / `managers` 以名字为键（`PATCH /__mock/state/people` 可以只改一个人的一个字段）；
 * - 文件内容以 base64 存在 slice 里（slice 必须能 JSON 序列化），大文件不存内容、按大小生成；
 * - 种子目录（`SEED_DIRECTORY`）里的三个人排在最前，其余登录账号与两个夹具人物只在这里补齐。
 */

export type {
  FileArea,
  FileObject,
  HumanRecord,
  HumanSyncRecord,
  ManagerConfig,
  ManagerLogLine,
  ManagerRow,
  ManagerSpec,
  PeopleSlice,
  PeopleSwitches,
  TrashRecord,
} from './people/types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const DEFAULT_MAX_FILE_BYTES = 64 * 1024 * 1024;

export const DEFAULT_MANAGER_CONFIG = {
  heartbeatInterval: '15m',
  workerIdleTimeout: '720m',
  notifyChannel: 'admin-dm',
} as const;

/** Controller 风格的秒级时间戳（`2026-01-15T08:00:00Z`）。 */
export function controllerTime(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Docker `timestamps=1` 风格的纳秒时间戳。 */
export function dockerTime(ms: number): string {
  return new Date(ms).toISOString().replace('Z', '000000Z');
}

/** 回收站条目 id 的时间前缀（`20260115T080000Z`）。 */
export function trashStamp(ms: number): string {
  return controllerTime(ms).replaceAll(/[-:]/g, '');
}

function defaultSwitches(): PeopleSwitches {
  return {
    humanPutStatus: 200,
    syncMissing: 'zero',
    transitionDelayMs: 1500,
    probeFailuresAfterModelChange: 0,
    storageUnavailable: false,
    maxFileBytes: DEFAULT_MAX_FILE_BYTES,
  };
}

export function emptyFileArea(): FileArea {
  return { objects: {}, trash: [], quotaBytes: null, sync: null };
}

/** Dashboard 级别（3 管理员）→ Controller CR 级别（1 管理员）。 */
function crLevel(dashboardLevel: number): number {
  return 4 - dashboardLevel;
}

function seedHumans(): Record<string, HumanRecord> {
  const humans: Record<string, HumanRecord> = {};
  for (const ref of SEED_DIRECTORY.humans) {
    humans[ref.name] = {
      name: ref.name,
      displayName: ref.displayName,
      phase: 'Active',
      permissionLevel: ref.permissionLevel,
      matrixUserID: ref.matrixUserID,
      initialPassword: '',
      rooms: [...ref.rooms],
      message: '',
      accessibleTeams: [],
      accessibleWorkers: [],
    };
  }

  // admin：系统管理员行（humans 分区列表会过滤掉它，cluster-status 仍计数）。
  const admin = humans.admin;
  if (admin) {
    Reflect.deleteProperty(admin, 'accessibleTeams');
    Reflect.deleteProperty(admin, 'accessibleWorkers');
    admin.systemAdmin = true;
  }

  // alice：文件区 / 回收站 / 配额 / 同步 / 模型授权 / 工作区授权的主测对象（盘点 li-member）。
  const alice = humans.alice;
  if (alice) {
    alice.initialPassword = 'Al1ce-Init-7f3a9c';
    alice.accessibleTeams = ['alpha'];
    alice.accessibleWorkers = ['coder'];
    alice.email = 'alice@example.test';
    alice.note = 'alpha 团队业务对接人';
    alice.modelAccess = {
      scopes: [
        {
          role: '',
          main: { entries: [{ provider: 'higress', model: 'gpt-5' }] },
          spawn: { entries: [{ provider: 'higress', model: 'gpt-5-mini' }] },
          codingCli: [{ cli: 'qwen-code', inherit: true }],
        },
        { role: 'team_leader', table: 'shared-grants' },
      ],
    };
    alice.workspaceAccess = {
      grants: [{ team: 'alpha', paths: ['files/shared/**'], mode: 'read' }],
      restrictions: [
        { team: 'beta', paths: ['files/private/**'], mode: 'none' },
      ],
    };
  }

  const observer = humans.observer;
  if (observer) observer.accessibleWorkers = ['tester'];

  // 其余能登录的 Matrix 轨账号：登录名 = Human CR 名，文件区按「本人」可用。
  for (const account of SEED_ACCOUNTS) {
    if (humans[account.username] || account.track !== 'matrix') continue;
    humans[account.username] = {
      name: account.username,
      displayName: account.displayname,
      phase: 'Active',
      ...(account.level === undefined
        ? {}
        : { permissionLevel: crLevel(account.level) }),
      matrixUserID: mxid(account.username),
      initialPassword: '',
      rooms: account.extraRooms.map((room) => roomId(room)),
      message: '',
      accessibleTeams: [...account.teams],
      accessibleWorkers: [],
    };
  }
  // l1：非系统管理员的 CR 1 级（盘点 zhang-admin），详情里带初始密码。
  const l1 = humans.l1;
  if (l1) {
    l1.initialPassword = 'L1-Init-0001';
    l1.email = 'l1@example.test';
  }

  // 两个只为覆盖 phase 的夹具人物（不能登录）。
  humans['wang-pending'] = {
    name: 'wang-pending',
    displayName: '王待定',
    phase: 'Pending',
    permissionLevel: 3,
    matrixUserID: mxid('wang-pending'),
    initialPassword: 'W4ng-Init-22b1',
    rooms: [],
    message: '',
    accessibleTeams: [],
    accessibleWorkers: ['reviewer'],
  };
  humans['zhao-failed'] = {
    name: 'zhao-failed',
    displayName: '赵旧版',
    phase: 'Failed',
    matrixUserID: mxid('zhao-failed'),
    initialPassword: '',
    rooms: [],
    message: 'matrix account provisioning failed: M_USER_IN_USE',
  };
  return humans;
}

function textObject(body: string, etag: string, updatedAt: string): FileObject {
  const bytes = utf8Bytes(body);
  return {
    size: bytes.byteLength,
    etag,
    updatedAt,
    content: toBase64(bytes),
  };
}

function base64Object(
  content: string,
  etag: string,
  updatedAt: string,
): FileObject {
  return { size: fromBase64(content).byteLength, etag, updatedAt, content };
}

function paddedObject(
  head: string,
  size: number,
  etag: string,
  updatedAt: string,
): FileObject {
  return { size, etag, updatedAt, content: toBase64(paddedText(head, size)) };
}

function trashEntry(
  deletedMs: number,
  suffix: string,
  path: string,
  size: number,
  extra: Pick<TrashRecord, 'caller' | 'role'>,
): TrashRecord {
  return {
    id: `${trashStamp(deletedMs)}-${suffix}`,
    path,
    size,
    etag: `"t-${suffix}"`,
    updatedAt: controllerTime(deletedMs - DAY),
    deletedAt: controllerTime(deletedMs),
    ...extra,
  };
}

/** alice：盘点 03 §11.10 的 li-member。 */
function aliceArea(now: number): FileArea {
  return {
    objects: {
      'readme.md': paddedObject(
        '# Alice 的文件区\n\n',
        2048,
        '"h1"',
        controllerTime(now - 3 * DAY),
      ),
      'docs/guide.md': paddedObject(
        '# 使用指南\n\n',
        5120,
        '"h2"',
        controllerTime(now - DAY),
      ),
      'docs/.keep': {
        size: 0,
        etag: '"h3"',
        updatedAt: controllerTime(now - 3 * DAY),
        content: '',
      },
      'empty-dir/.keep': {
        size: 0,
        etag: '"h4"',
        updatedAt: controllerTime(now - 2 * DAY),
        content: '',
      },
      // ≥ 8MiB：客户端先问预签名（404）再回落直下；字节按需生成。
      'big/dataset.bin': {
        size: 9_437_184,
        etag: '"h5"',
        updatedAt: controllerTime(now - 6 * HOUR),
      },
    },
    trash: [
      // 可直接恢复。
      trashEntry(now - 14 * DAY, 'aaaa', 'docs/a.md', 2048, {
        caller: 'admin',
        role: 'admin',
      }),
      // 原路径现已存在 → 恢复 409 → 「覆盖恢复」。
      trashEntry(now - 7 * DAY, 'bbbb', 'readme.md', 10, {}),
    ],
    quotaBytes: 1_000_000_000,
    sync: {
      status: {
        entries: 12,
        tombstones: 2,
        generation: 7,
        updatedAt: controllerTime(now - 90 * MINUTE),
        updatedBy: 'alice',
      },
      manifest: {
        version: 1,
        generation: 7,
        entries: {},
        tombstones: [],
        updatedAt: controllerTime(now - 90 * MINUTE),
        updatedBy: 'alice',
      },
      etag: 'W/"etag-1"',
    },
  };
}

/** admin：盘点 04 §4.6 的文件树（三层目录、空目录、文本 / 图片 / 二进制）。 */
function adminArea(now: number): FileArea {
  return {
    objects: {
      'README.md': textObject(
        '# 我的文件\n',
        '"a1"',
        controllerTime(now - 20 * DAY),
      ),
      'docs/设计方案.md': textObject(
        '# 设计方案\n\n登录链路改造。\n',
        '"a2"',
        controllerTime(now - 18 * DAY),
      ),
      'docs/api/openapi.json': textObject(
        '{"openapi":"3.0.0"}\n',
        '"a3"',
        controllerTime(now - 17 * DAY),
      ),
      'docs/api/v2/changes.txt': textObject(
        'v2: 新增 /login\n',
        '"a4"',
        controllerTime(now - 17 * DAY + HOUR),
      ),
      'images/logo.png': base64Object(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        '"a5"',
        controllerTime(now - 16 * DAY),
      ),
      'bin/model.bin': base64Object(
        'AAECA/8AEAA=',
        '"a6"',
        controllerTime(now - 15 * DAY),
      ),
      'drafts/.keep': {
        size: 0,
        etag: '"a7"',
        updatedAt: controllerTime(now - 15 * DAY),
        content: '',
      },
    },
    trash: [
      trashEntry(now - 2 * DAY, '0001', 'docs/旧方案.md', 2048, {
        caller: 'admin',
        role: 'human',
      }),
      trashEntry(now - DAY, '0002', 'images/banner-old.png', 70, {
        caller: 'coder',
        role: 'worker',
      }),
    ],
    quotaBytes: 1_073_741_824,
    quotaFiles: 1000,
    sync: null,
  };
}

function seedFileAreas(
  humans: Record<string, HumanRecord>,
  now: number,
): Record<string, FileArea> {
  const areas: Record<string, FileArea> = {};
  for (const name of Object.keys(humans)) areas[name] = emptyFileArea();
  areas.admin = adminArea(now);
  areas.alice = aliceArea(now);
  // 零额度：任何非空写入 413 quota_exceeded。
  const observer = areas.observer;
  if (observer) observer.quotaBytes = 0;
  return areas;
}

function seedManagerLogs(now: number): ManagerLogLine[] {
  // 源的解析器（parseManagerLogText）只产出 level:'info'，这里不造 warn / error。
  const lines: [number, string][] = [
    [120 * MINUTE, 'manager booted'],
    [119 * MINUTE, `matrix sync started as ${mxid('manager')}`],
    [40 * MINUTE, 'worker tester not ready: ImagePullBackOff'],
    [12 * MINUTE, 'dispatch failed: team beta has no ready leader'],
    [MINUTE, 'heartbeat ok (2 teams, 5 workers)'],
  ];
  return lines.map(([ago, message]) => ({
    timestamp: dockerTime(now - ago),
    level: 'info',
    component: 'default',
    message,
  }));
}

export function seedPeople(env: SeedEnv): PeopleSlice {
  const slice: PeopleSlice = {
    humans: {},
    fileAreas: {},
    managers: {},
    managerSpecs: {},
    managerLogs: {},
    managerPlugins: {},
    probeFailuresLeft: {},
    counters: { etag: 0, human: 0, trash: 0 },
    switches: defaultSwitches(),
  };
  if (env.options.seed === 'empty') return slice;

  const now = env.bootMs;
  slice.humans = seedHumans();
  slice.fileAreas = seedFileAreas(slice.humans, now);

  for (const ref of SEED_DIRECTORY.managers) {
    slice.managers[ref.name] = {
      name: ref.name,
      phase: 'Running',
      state: 'Running',
      model: 'qwen3-max',
      modelProvider: 'qwen',
      runtime: ref.runtime,
      image: `agentteams/manager:${DASHBOARD_VERSION}`,
      matrixUserID: ref.matrixUserID,
      roomID: ref.roomID,
      version: DASHBOARD_VERSION,
      message: 'ready',
      welcomeSent: true,
    };
  }
  slice.managerSpecs.default = {
    soul: '你是 AgentTeams 的 Manager，负责把人类的需求派发给合适的团队。',
    agents: '# AGENTS\n- 每 15 分钟巡检一次空闲 Worker',
    skills: ['team-dispatch'],
    mcpServers: [{ name: 'ctx7', url: 'http://mcp', transport: 'http' }],
    env: { A: '1' },
    config: { ...DEFAULT_MANAGER_CONFIG },
  };
  slice.managerLogs.default = seedManagerLogs(now);
  slice.managerPlugins.default = [
    { id: 'teamharness', version: '0.1.0', enabled: true, loaded: true },
  ];

  // legacy-mgr：copaw（「升级」按钮）、未配模型、Failed、spec 不回显、无日志 / 插件读端点。
  slice.managers['legacy-mgr'] = {
    name: 'legacy-mgr',
    phase: 'Failed',
    state: 'Stopped',
    model: '',
    runtime: 'copaw',
    image: 'agentteams/manager-copaw:1.2.0',
    matrixUserID: mxid('manager-legacy-mgr'),
    roomID: '',
    version: '1.2.0',
    message: 'container exited with code 137',
    welcomeSent: false,
  };
  return slice;
}
