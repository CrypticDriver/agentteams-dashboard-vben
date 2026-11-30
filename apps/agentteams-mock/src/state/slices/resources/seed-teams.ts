import type {
  AttentionRecord,
  BoardProject,
  BoardTask,
  TaskBoard,
  TeamRow,
} from './types';

import { roomId, SEED_DIRECTORY, SERVER_NAME } from '../../seed/directory';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** 目录里的团队之外，各自的 spec 字段。 */
const TEAM_SPECS: Record<string, Partial<TeamRow>> = {
  // 全字段：管理员、Human 成员、心跳、子代理模型、团队级 LLM 调优。
  alpha: {
    description: '前端与后端交付小队',
    humanMembers: ['alice'],
    leaderHeartbeat: { enabled: true, every: '10m' },
    workerIdleTimeout: '720m',
    peerMentions: true,
    heartbeatEvery: '10m',
    subagentModel: 'qwen3-max',
    llmMaxConcurrent: '8',
  },
  // 只有负责人、关掉互 @、没有负责人私聊房间。
  beta: {
    workerIdleTimeout: '30m',
    peerMentions: false,
  },
};

function baseTeam(
  name: string,
  teamName: string,
  admin: null | { name: string },
  rooms: { leaderDMRoomID: string; teamRoomID: string },
): TeamRow {
  return {
    name,
    teamName,
    description: '',
    admin,
    humanMembers: [],
    leaderHeartbeat: null,
    workerIdleTimeout: '720m',
    teamRoomID: rooms.teamRoomID,
    leaderDMRoomID: rooms.leaderDMRoomID,
  };
}

export function seedTeamRows(): Record<string, TeamRow> {
  const out: Record<string, TeamRow> = {};
  for (const team of SEED_DIRECTORY.teams) {
    out[team.name] = {
      ...baseTeam(team.name, team.teamName, team.admin, {
        teamRoomID: team.teamRoomID,
        leaderDMRoomID: team.leaderDMRoomID,
      }),
      ...TEAM_SPECS[team.name],
    };
  }
  // 目录之外的两个团队（没有 Matrix 房间）：gamma 有一个 Failed 成员 → Degraded；
  // delta 只有一个 Updating 的负责人 → Failed，且是旧 Controller 的行（不投影 peerMentions）。
  out.gamma = {
    ...baseTeam('gamma', 'Gamma 运维组', null, {
      teamRoomID: '',
      leaderDMRoomID: '',
    }),
    workerIdleTimeout: '30m',
    peerMentions: true,
  };
  out.delta = {
    ...baseTeam('delta', 'Delta 实验组', null, {
      teamRoomID: '',
      leaderDMRoomID: '',
    }),
    description: '只有负责人的实验团队',
  };
  return out;
}

const PROJECT_ID = SEED_DIRECTORY.workflows[0]?.project_id ?? 'proj-login';

export function seedAttention(
  bootMs: number,
): Record<string, AttentionRecord[]> {
  const at = (offsetMs: number): string =>
    new Date(bootMs + offsetMs).toISOString();
  const base = (taskId: string): AttentionRecord => ({
    taskId,
    eventId: `$evt-${taskId.slice(1)}`,
    teamId: 'alpha',
    projectId: PROJECT_ID,
    kind: 'approval',
    question: '',
    options: [],
    requestedAt: at(0),
    timeoutAt: at(0),
    resolved: false,
    resolvedVia: null,
    resolvedBy: null,
    resolvedAt: null,
    resolution: null,
    freeform: false,
    notified: null,
    roomId: `!task-${taskId}:${SERVER_NAME}`,
    url: `/projects/${PROJECT_ID}/tasks/${taskId}`,
  });
  return {
    alpha: [
      // 未解决且已超时。
      {
        ...base('t1'),
        question: '是否允许部署到生产？',
        options: [
          { id: 'yes', label: '允许', description: '' },
          { id: 'no', label: '拒绝', description: '' },
        ],
        requestedAt: at(-50 * MINUTE),
        timeoutAt: at(-20 * MINUTE),
      },
      // 未解决、未超时、自由作答、通知没发全。
      {
        ...base('t2'),
        eventId: null,
        kind: 'decision',
        question: '登录失败次数上限取 5 还是 10？',
        requestedAt: at(-10 * MINUTE),
        timeoutAt: at(20 * MINUTE),
        freeform: true,
        notified: {
          sent: true,
          roomAccepted: true,
          channelAccepted: null,
          recipients: [],
          gaps: ['dm'],
          at: at(-9 * MINUTE),
        },
      },
      // 已解决。
      {
        ...base('t3'),
        kind: 'escalation',
        question: '回归测试连续失败，是否回滚上一版本？',
        options: [
          { id: 'rollback', label: '回滚', description: '回到 v1.4.0' },
          { id: 'wait', label: '继续排查', description: '' },
        ],
        requestedAt: at(-3 * HOUR),
        timeoutAt: at(-150 * MINUTE),
        resolved: true,
        resolvedVia: 'matrix',
        resolvedBy: 'admin',
        resolvedAt: at(-160 * MINUTE),
        resolution: 'approved',
      },
    ],
  };
}

export function emptyTaskBoard(): TaskBoard {
  return {
    tasks: [],
    projects: [],
    scannedKeys: [],
    matchedPrefixes: [],
    bucket: 'agentteams',
    error: '',
  };
}

export function seedTaskBoard(bootMs: number): TaskBoard {
  const alphaRoom = roomId('alpha-team');
  const betaRoom = roomId('beta-team');
  const task = (
    runId: string,
    scope: string,
    fields: Omit<BoardTask, 'dependsOn' | 'runId' | 'source'> &
      Partial<Pick<BoardTask, 'dependsOn'>>,
  ): BoardTask => ({
    runId,
    dependsOn: [],
    source: `${scope}shared/tasks/${runId}`,
    ...fields,
  });
  const tasks: BoardTask[] = [
    task('t-1001', 'teams/alpha/', {
      title: '重构登录页表单校验',
      status: 'in_progress',
      assignedTo: 'alpha-lead',
      projectId: PROJECT_ID,
      roomId: alphaRoom,
      createdAt: bootMs - 2 * HOUR,
      outcome: null,
      spec: '把校验逻辑迁到 zod schema。',
    }),
    task('t-1002', 'teams/alpha/', {
      title: '回归测试登录流程',
      status: 'completed',
      assignedTo: 'coder',
      projectId: PROJECT_ID,
      roomId: alphaRoom,
      dependsOn: ['t-1001'],
      createdAt: bootMs - 5 * HOUR,
      completedAt: bootMs - 3 * MINUTE,
      outcome: 'SUCCESS',
    }),
    task('t-1003', 'teams/alpha/', {
      title: '补充告警规则',
      status: 'blocked',
      assignedTo: 'reviewer',
      roomId: alphaRoom,
      createdAt: bootMs - DAY,
      outcome: 'BLOCKED',
    }),
    task('t-1004', '', {
      title: '整理发布说明',
      status: 'pending',
      assignedTo: '',
      roomId: '',
      dependsOn: ['t-1002'],
      createdAt: bootMs - 30 * MINUTE,
      outcome: null,
    }),
    task('t-1005', 'teams/gamma/', {
      title: '修复镜像拉取失败',
      status: 'failed',
      assignedTo: 'deployer',
      roomId: '',
      createdAt: bootMs - 3 * HOUR,
      completedAt: bootMs - 25 * MINUTE,
      outcome: null,
    }),
    task('t-1006', 'teams/beta/', {
      title: '告警规则评审意见修订',
      status: 'revision',
      assignedTo: 'beta-lead',
      roomId: betaRoom,
      createdAt: bootMs - 4 * HOUR,
      outcome: 'REVISION_NEEDED',
    }),
    task('t-1007', 'teams/alpha/', {
      title: '更新接口文档',
      status: 'assigned',
      assignedTo: 'coder',
      projectId: PROJECT_ID,
      roomId: alphaRoom,
      createdAt: bootMs - 20 * MINUTE,
      outcome: 'SUCCESS_WITH_NOTES',
    }),
  ];
  const item = (
    marker: string,
    text: string,
    taskId?: string,
    owner?: string,
  ) => ({
    marker,
    ...(taskId === undefined ? {} : { taskId }),
    ...(owner === undefined ? {} : { owner }),
    text,
    inProgress: marker === '[~]',
    done: marker === '[x]',
    blocked: marker === '[!]',
  });
  const projects: BoardProject[] = [
    {
      runId: PROJECT_ID,
      name: '登录页改版',
      status: 'active',
      roomId: alphaRoom,
      teamId: 'alpha',
      leader: 'alpha-lead',
      workers: ['coder', 'reviewer'],
      phases: [
        {
          heading: '阶段一：重构',
          items: [
            item('[x]', '拆分表单组件', 't-1000', 'alpha-lead'),
            item('[~]', '重构表单校验', 't-1001', 'alpha-lead'),
          ],
        },
        {
          heading: '阶段二：验证与发布',
          items: [
            item('[→]', '回归测试', 't-1002', 'coder'),
            item('[!]', '补充告警规则', 't-1003', 'reviewer'),
            item('[ ]', '整理发布说明'),
          ],
        },
      ],
      createdAt: bootMs - 2 * DAY,
      source: `teams/alpha/shared/projects/${PROJECT_ID}`,
    },
  ];
  return {
    tasks,
    projects,
    scannedKeys: [
      ...tasks.map((entry) => `${entry.source}/meta.json`),
      `teams/alpha/shared/projects/${PROJECT_ID}/plan.md`,
    ],
    matchedPrefixes: [
      'teams/*/shared/tasks/ (team-scoped)',
      'shared/tasks/',
      'teams/*/shared/projects/ (team-scoped)',
    ],
    bucket: 'agentteams',
    error: '',
  };
}
