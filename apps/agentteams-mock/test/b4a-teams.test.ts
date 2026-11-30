import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  bodyOf,
  createTestApp,
  list,
  loginAs,
  roomId,
  statusOf,
  text,
  waitFor,
} from './helpers';

const TEAMS = '/api/agentteams/teams/';
const TASKS = '/api/agentteams/team-tasks/';
const team = (name: string, tail = ''): string =>
  `/api/agentteams/teams/${name}/${tail}`;
const worker = (name: string): string => `/api/agentteams/workers/${name}/`;

const PROXY_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';
const BOOT_MS = Date.UTC(2026, 0, 15, 8, 0, 0);

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

function denied(level: number, action: string, name: string) {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "${action}" 操作`,
    action,
    resourceType: 'team',
    resourceName: name,
  };
}

async function control(path: string, body: unknown): Promise<void> {
  const reply = await admin.post(path, { body });
  expect(reply.status).toBe(200);
}

async function patchResources(body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/resources', { body });
  expect(reply.status).toBe(200);
}

const advance = (ms: number): Promise<void> =>
  control('/__mock/clock', { advance_ms: ms });

async function teams(client: Client = admin): Promise<unknown[]> {
  const body = await bodyOf(client.get(TEAMS));
  return Array.isArray(body) ? (body as unknown[]) : [];
}

async function teamOf(name: string): Promise<unknown> {
  const rows = await teams();
  return rows.find((row) => text(row, 'name') === name);
}

async function membership(name: string): Promise<unknown> {
  const body = await bodyOf(admin.get(worker(name)));
  return { team: at(body, 'team'), role: at(body, 'role') };
}

async function clusterTeams(): Promise<unknown> {
  return at(
    await bodyOf(admin.get('/api/agentteams/cluster-status/')),
    'totalTeams',
  );
}

function auditDetails(): string[] {
  return mock.ctx.state.governance.audit.events
    .filter((event) => !event.id.startsWith('audit-seed-'))
    .map((event) => `${event.action} | ${event.details}`);
}

const NEW_TEAM = {
  name: 'omega',
  teamName: 'Omega 团队',
  description: '新团队',
  workerMembers: [
    { name: 'scout', role: 'team_leader' },
    { name: 'night-owl', role: 'worker' },
  ],
};

describe('teams：列表（03 §6）', () => {
  it('裸数组、4 个种子团队、代理防缓存头；派生字段来自成员 Worker', async () => {
    const reply = await admin.get(TEAMS);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(Array.isArray(reply.body)).toBe(true);
    const rows = reply.body as unknown[];
    expect(rows.map((row) => text(row, 'name'))).toEqual([
      'alpha',
      'beta',
      'gamma',
      'delta',
    ]);

    expect(rows[0]).toEqual({
      name: 'alpha',
      teamName: 'Alpha 团队',
      phase: 'Active',
      description: '前端与后端交付小队',
      admin: { name: 'admin' },
      humanMembers: ['alice'],
      leaderName: 'alpha-lead',
      leaderHeartbeat: { enabled: true, every: '10m' },
      workerIdleTimeout: '720m',
      teamRoomID: roomId('alpha-team'),
      leaderDMRoomID: roomId('alpha-lead-dm'),
      leaderReady: true,
      readyWorkers: 3,
      totalWorkers: 4,
      message: '',
      peerMentions: true,
      workerNames: ['coder', 'reviewer', 'tester'],
      workerExposedPorts: {
        'alpha-lead': [
          { port: 3000, domain: 'alpha-lead-3000.local.agentteams.io' },
        ],
      },
      heartbeatEvery: '10m',
      subagentModel: 'qwen3-max',
      llmMaxConcurrent: '8',
    });
    // 只有负责人、关掉互 @、没有负责人私聊房间。
    expect(rows[1]).toMatchObject({
      name: 'beta',
      phase: 'Active',
      admin: null,
      leaderName: 'beta-lead',
      leaderDMRoomID: '',
      workerIdleTimeout: '30m',
      peerMentions: false,
      workerNames: [],
      readyWorkers: 1,
      totalWorkers: 1,
    });
    // 有成员 Failed → Degraded；只剩一个没就绪的负责人 → Failed。
    expect(rows[2]).toMatchObject({
      name: 'gamma',
      phase: 'Degraded',
      leaderReady: true,
      readyWorkers: 1,
      totalWorkers: 2,
      message: 'worker deployer is not ready: ImagePullBackOff',
    });
    expect(rows[3]).toMatchObject({
      name: 'delta',
      phase: 'Failed',
      leaderName: 'delta-lead',
      leaderReady: false,
      readyWorkers: 0,
      totalWorkers: 1,
      message: 'leader delta-lead is not ready',
    });
    // 旧 Controller 的行不投影 peerMentions。
    expect(at(rows[3], 'peerMentions')).toBeUndefined();
  });

  it('派生字段跟着 Worker 状态走：成员休眠不算未就绪，负责人换镜像期间团队 Failed', async () => {
    await admin.post('/api/agentteams/workers/tester/sleep/');
    expect(await teamOf('alpha')).toMatchObject({
      phase: 'Active',
      readyWorkers: 2,
      totalWorkers: 4,
    });

    await admin.put(worker('beta-lead'), {
      body: { image: 'agentteams/openclaw-worker:1.5.0' },
    });
    expect(await teamOf('beta')).toMatchObject({
      phase: 'Failed',
      leaderReady: false,
      message: 'leader beta-lead is not ready',
    });
    await advance(4000);
    expect(await teamOf('beta')).toMatchObject({
      phase: 'Active',
      leaderReady: true,
      message: '',
    });
  });

  it('没有 GET /teams/:name（源的 route.ts 只导出 PUT / DELETE）→ 405；1 级可读列表', async () => {
    expect(await statusOf(admin.get(team('alpha')))).toBe(405);
    const observer = await loginAs(mock.app, 'observer');
    expect(await teams(observer)).toHaveLength(4);
  });

  it('controller 不可达 502；seed=empty → []', async () => {
    await control('/__mock/deployment', { controllerHealthy: false });
    const down = await admin.get(TEAMS);
    expect(down.status).toBe(502);
    expect(at(down.body, 'error')).toBe(
      '后端地址全部不可达 (all 1 backend address(es) unreachable)',
    );
    expect(await statusOf(admin.post(TEAMS, { body: { name: 'omega' } }))).toBe(
      502,
    );
    expect(await statusOf(admin.delete(team('beta')))).toBe(502);
    expect(await statusOf(admin.get(team('alpha', 'attention/')))).toBe(502);

    await control('/__mock/deployment', { controllerHealthy: true });
    expect(await teams()).toHaveLength(4);
    await control('/__mock/reset', { seed: 'empty' });
    expect(await bodyOf(admin.get(TEAMS))).toEqual([]);
  });
});

describe('teams：创建（POST /teams）', () => {
  it('201 → Pending，成员 Worker 立刻带上团队与角色；到点转 Active；广播 team.created', async () => {
    const created: unknown[] = [];
    mock.ctx.events.on('team.created', (payload) => created.push(payload));

    const reply = await admin.post(TEAMS, {
      body: {
        ...NEW_TEAM,
        admin: { name: 'alice' },
        humanMembers: ['alice', 7],
        peerMentions: false,
        heartbeatEvery: '15m',
        llmMaxQpm: '120',
      },
    });
    expect(reply.status).toBe(201);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.body).toEqual({
      name: 'omega',
      teamName: 'Omega 团队',
      phase: 'Pending',
      description: '新团队',
      admin: { name: 'alice' },
      humanMembers: ['alice'],
      leaderName: 'scout',
      leaderHeartbeat: null,
      workerIdleTimeout: '720m',
      teamRoomID: roomId('omega-team'),
      leaderDMRoomID: roomId('scout-dm'),
      leaderReady: true,
      readyWorkers: 1,
      totalWorkers: 2,
      message: '',
      peerMentions: false,
      workerNames: ['night-owl'],
      workerExposedPorts: {},
      heartbeatEvery: '15m',
      llmMaxQpm: '120',
    });
    expect(created).toEqual([{ name: 'omega' }]);

    expect(await membership('scout')).toEqual({
      team: 'omega',
      role: 'team_leader',
    });
    expect(await membership('night-owl')).toEqual({
      team: 'omega',
      role: 'worker',
    });
    const filtered = await bodyOf(
      admin.get('/api/agentteams/workers/?team=omega'),
    );
    expect(at(filtered, 'total')).toBe(2);
    expect(await clusterTeams()).toBe(5);
    expect(await teams()).toHaveLength(5);

    await advance(3999);
    expect(await teamOf('omega')).toMatchObject({ phase: 'Pending' });
    await advance(1);
    expect(await teamOf('omega')).toMatchObject({ phase: 'Active' });
  });

  it('不拨时钟也会转正（受管定时器）；缺省字段取默认值', async () => {
    await patchResources({ timing: { teamPendingMs: 10 } });
    const reply = await admin.post(TEAMS, {
      body: {
        name: 'omega',
        workerMembers: [{ name: 'scout', role: 'team_leader' }],
      },
    });
    expect(reply.body).toMatchObject({
      teamName: 'omega',
      description: '',
      admin: null,
      humanMembers: [],
      workerIdleTimeout: '720m',
      phase: 'Pending',
    });
    expect(at(reply.body, 'peerMentions')).toBeUndefined();
    await waitFor(() => mock.ctx.state.resources.teams.omega?.pending !== true);
    expect(await teamOf('omega')).toMatchObject({ phase: 'Active' });
  });

  it('请求体校验：逐条 400 / 409，均不落库、不改成员', async () => {
    const leader = { name: 'scout', role: 'team_leader' };
    const cases: [unknown, number, string][] = [
      ['not json', 400, 'invalid request body'],
      [{ workerMembers: [leader] }, 400, 'name is required'],
      [
        { name: 'bad name', workerMembers: [leader] },
        400,
        'invalid team name: bad name',
      ],
      [
        { name: 'alpha', workerMembers: [leader] },
        409,
        'team alpha already exists',
      ],
      [
        { name: 'omega' },
        400,
        'workerMembers must contain exactly one team_leader',
      ],
      [
        {
          name: 'omega',
          workerMembers: [leader, { name: 'night-owl', role: 'team_leader' }],
        },
        400,
        'workerMembers must contain exactly one team_leader',
      ],
      [
        { name: 'omega', workerMembers: [leader, { name: 'ghost' }] },
        400,
        'referenced Worker ghost does not exist',
      ],
      [
        { name: 'omega', workerMembers: [leader, { name: 'coder' }] },
        409,
        'worker coder is already a member of team alpha',
      ],
    ];
    for (const [body, status, message] of cases) {
      const reply = await admin.post(TEAMS, { body });
      expect(reply.status).toBe(status);
      expect(reply.body).toEqual({ message });
    }
    expect(await teams()).toHaveLength(4);
    expect(await membership('scout')).toEqual({ team: '', role: '' });
  });

  it('权限：2 级 / 1 级 403，不落库', async () => {
    for (const [username, level] of [
      ['alice', 2],
      ['observer', 1],
    ] as const) {
      const client = await loginAs(mock.app, username);
      const reply = await client.post(TEAMS, { body: NEW_TEAM });
      expect(reply.status).toBe(403);
      expect(reply.body).toEqual(denied(level, 'create', '*'));
    }
    expect(await teams()).toHaveLength(4);
  });
});

describe('teams：更新（PUT /teams/:name）', () => {
  it('合并写入：缺省键不动，null / 空串清除可清字段，不带 workerMembers 不动成员', async () => {
    const reply = await admin.put(team('alpha'), {
      body: {
        description: '改过的描述',
        admin: null,
        humanMembers: [],
        peerMentions: false,
        heartbeatEvery: null,
        subagentModel: '',
        llmMaxConcurrent: '',
        llmMaxRetries: '2',
        workerIdleTimeout: '60m',
      },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      name: 'alpha',
      teamName: 'Alpha 团队',
      description: '改过的描述',
      admin: null,
      humanMembers: [],
      peerMentions: false,
      llmMaxRetries: '2',
      workerIdleTimeout: '60m',
      leaderName: 'alpha-lead',
      workerNames: ['coder', 'reviewer', 'tester'],
      totalWorkers: 4,
    });
    expect(at(reply.body, 'heartbeatEvery')).toBeUndefined();
    expect(at(reply.body, 'subagentModel')).toBeUndefined();
    expect(at(reply.body, 'llmMaxConcurrent')).toBeUndefined();
    expect(await teamOf('alpha')).toEqual(reply.body);
  });

  it('带 workerMembers = 整表替换：被移出的 Worker 脱队后可以删除，新成员入队', async () => {
    expect(
      await statusOf(admin.delete('/api/agentteams/workers/tester/')),
    ).toBe(409);

    const reply = await admin.put(team('alpha'), {
      body: {
        workerMembers: [
          { name: 'coder', role: 'team_leader' },
          { name: 'alpha-lead', role: 'worker' },
          { name: 'scout' },
        ],
      },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      leaderName: 'coder',
      workerNames: ['alpha-lead', 'scout'],
      totalWorkers: 3,
      readyWorkers: 3,
    });
    expect(await membership('coder')).toEqual({
      team: 'alpha',
      role: 'team_leader',
    });
    expect(await membership('scout')).toEqual({
      team: 'alpha',
      role: 'worker',
    });
    expect(await membership('tester')).toEqual({ team: '', role: '' });
    expect(await membership('reviewer')).toEqual({ team: '', role: '' });
    expect(
      await statusOf(admin.delete('/api/agentteams/workers/tester/')),
    ).toBe(204);
    expect(await statusOf(admin.delete('/api/agentteams/workers/scout/'))).toBe(
      409,
    );
  });

  it('成员校验失败时整个请求不生效（spec 也不改）；404 / 400 / 权限 403', async () => {
    const failed = await admin.put(team('alpha'), {
      body: {
        description: '不应写入',
        workerMembers: [
          { name: 'alpha-lead', role: 'team_leader' },
          { name: 'beta-lead' },
        ],
      },
    });
    expect(failed.status).toBe(409);
    expect(failed.body).toEqual({
      message: 'worker beta-lead is already a member of team beta',
    });
    const noLeader = await admin.put(team('alpha'), {
      body: { description: '不应写入', workerMembers: [{ name: 'coder' }] },
    });
    expect(noLeader.status).toBe(400);
    expect(await teamOf('alpha')).toMatchObject({
      description: '前端与后端交付小队',
      totalWorkers: 4,
    });

    const missing = await admin.put(team('ghost'), { body: {} });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'team not found' });
    const invalid = await admin.put(team('alpha'), { body: 'oops' });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ message: 'invalid request body' });

    const alice = await loginAs(mock.app, 'alice');
    const refused = await alice.put(team('alpha'), {
      body: { description: 'x' },
    });
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual(denied(2, 'update', 'alpha'));
  });
});

describe('teams：删除（DELETE /teams/:name）', () => {
  it('204 空体，立即消失；成员 Worker 保留并脱队；广播 team.deleted', async () => {
    const deleted: unknown[] = [];
    mock.ctx.events.on('team.deleted', (payload) => deleted.push(payload));

    const reply = await admin.delete(team('alpha'));
    expect(reply.status).toBe(204);
    expect(reply.text).toBe('');
    expect(deleted).toEqual([
      {
        name: 'alpha',
        teamRoomID: roomId('alpha-team'),
        leaderDMRoomID: roomId('alpha-lead-dm'),
      },
    ]);

    const remaining = await teams();
    expect(remaining.map((row) => text(row, 'name'))).toEqual([
      'beta',
      'gamma',
      'delta',
    ]);
    expect(await clusterTeams()).toBe(3);
    for (const name of ['alpha-lead', 'coder', 'reviewer', 'tester']) {
      expect(await membership(name)).toEqual({ team: '', role: '' });
    }
    expect(
      at(await bodyOf(admin.get('/api/agentteams/workers/')), 'total'),
    ).toBe(12);
    const attention = await admin.get(team('alpha', 'attention/'));
    expect(attention.status).toBe(404);
    expect(attention.body).toEqual({ message: 'team not found' });

    // 同名重建：成员从零开始，不继承旧的待处理事项。
    expect(
      await statusOf(
        admin.post(TEAMS, {
          body: {
            name: 'alpha',
            workerMembers: [{ name: 'coder', role: 'team_leader' }],
          },
        }),
      ),
    ).toBe(201);
    expect(
      await bodyOf(admin.get(team('alpha', 'attention/?status=all'))),
    ).toEqual({ team_id: 'alpha', items: [], count: 0, truncated: false });
  });

  it('创建窗口内删除：到点不会复活', async () => {
    await admin.post(TEAMS, { body: NEW_TEAM });
    expect(await statusOf(admin.delete(team('omega')))).toBe(204);
    await advance(10_000);
    expect(await teamOf('omega')).toBeUndefined();
    expect(await membership('scout')).toEqual({ team: '', role: '' });
  });

  it('未知团队 404；2 级 / 1 级 403', async () => {
    const missing = await admin.delete(team('ghost'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'team not found' });

    for (const [username, level] of [
      ['alice', 2],
      ['observer', 1],
    ] as const) {
      const client = await loginAs(mock.app, username);
      const reply = await client.delete(team('beta'));
      expect(reply.status).toBe(403);
      expect(reply.body).toEqual(denied(level, 'delete', 'beta'));
    }
    expect(await teams()).toHaveLength(4);
  });

  it('代理审计：写请求各一条（含上游 4xx），GET 不记', async () => {
    await admin.post(TEAMS, { body: NEW_TEAM });
    await admin.post(TEAMS, { body: { name: 'alpha' } });
    await admin.put(team('omega'), { body: { description: 'x' } });
    await admin.get(team('alpha', 'attention/'));
    await admin.delete(team('omega'));
    expect(auditDetails()).toEqual([
      'create | POST /api/v1/teams → upstream 201',
      'create | POST /api/v1/teams → upstream 409',
      'update | PUT /api/v1/teams/omega → upstream 200',
      'delete | DELETE /api/v1/teams/omega → upstream 204',
    ]);
  });
});

describe('teams：attention', () => {
  const ids = (body: unknown): string[] =>
    list(body, 'items').map((item) => text(item, 'taskId'));

  it('默认 status=open：未解决的两条，overdue 按当前时钟实时计算', async () => {
    const reply = await admin.get(team('alpha', 'attention/'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.headers.get('x-attention-truncated')).toBeNull();
    expect(reply.body).toMatchObject({
      team_id: 'alpha',
      count: 2,
      truncated: false,
    });
    expect(ids(reply.body)).toEqual(['t1', 't2']);
    const [first, second] = list(reply.body, 'items');
    expect(first).toMatchObject({
      taskId: 't1',
      eventId: '$evt-1',
      teamId: 'alpha',
      projectId: 'proj-login',
      kind: 'approval',
      question: '是否允许部署到生产？',
      options: [
        { id: 'yes', label: '允许', description: '' },
        { id: 'no', label: '拒绝', description: '' },
      ],
      requestedAt: new Date(BOOT_MS - 50 * 60_000).toISOString(),
      timeoutAt: new Date(BOOT_MS - 20 * 60_000).toISOString(),
      overdue: true,
      resolved: false,
      resolvedVia: null,
      resolvedBy: null,
      resolvedAt: null,
      resolution: null,
      freeform: false,
      notified: null,
      url: '/projects/proj-login/tasks/t1',
    });
    expect(second).toMatchObject({
      taskId: 't2',
      eventId: null,
      kind: 'decision',
      overdue: false,
      freeform: true,
      notified: { sent: true, channelAccepted: null, gaps: ['dm'] },
    });
  });

  it('status 过滤：overdue / resolved / all；时钟前进后 t2 也超时', async () => {
    const fetch = async (status: string): Promise<string[]> =>
      ids(
        await bodyOf(admin.get(team('alpha', `attention/?status=${status}`))),
      );
    expect(await fetch('overdue')).toEqual(['t1']);
    expect(await fetch('resolved')).toEqual(['t3']);
    expect(await fetch('all')).toEqual(['t1', 't2', 't3']);

    const resolved = await bodyOf(
      admin.get(team('alpha', 'attention/?status=resolved')),
    );
    expect(list(resolved, 'items')[0]).toMatchObject({
      resolved: true,
      overdue: false,
      resolvedVia: 'matrix',
      resolvedBy: 'admin',
      resolution: 'approved',
    });

    await advance(30 * 60_000);
    expect(await fetch('overdue')).toEqual(['t1', 't2']);
  });

  it('limit 截断：truncated=true 且带 x-attention-truncated 头', async () => {
    const reply = await admin.get(
      team('alpha', 'attention/?status=all&limit=1'),
    );
    expect(reply.status).toBe(200);
    expect(reply.headers.get('x-attention-truncated')).toBe('true');
    expect(reply.body).toMatchObject({ count: 1, truncated: true });
    expect(ids(reply.body)).toEqual(['t1']);

    const exact = await admin.get(
      team('alpha', 'attention/?status=all&limit=3'),
    );
    expect(exact.headers.get('x-attention-truncated')).toBeNull();
    expect(at(exact.body, 'truncated')).toBe(false);
  });

  it('参数 400 先于团队 404；没有记录的团队返回空列表', async () => {
    const badStatus = await admin.get(team('ghost', 'attention/?status=nope'));
    expect(badStatus.status).toBe(400);
    expect(badStatus.body).toEqual({ message: 'invalid status: nope' });
    for (const limit of ['0', '1001', 'abc', '1.5']) {
      const badLimit = await admin.get(
        team('alpha', `attention/?limit=${limit}`),
      );
      expect(badLimit.status).toBe(400);
      expect(badLimit.body).toEqual({
        message: 'limit must be between 1 and 1000',
      });
    }
    const missing = await admin.get(team('ghost', 'attention/'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'team not found' });

    expect(await bodyOf(admin.get(team('beta', 'attention/')))).toEqual({
      team_id: 'beta',
      items: [],
      count: 0,
      truncated: false,
    });
  });

  it('1 级也能看（view）', async () => {
    const observer = await loginAs(mock.app, 'observer');
    const reply = await observer.get(team('alpha', 'attention/'));
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'count')).toBe(2);
  });
});

describe('team-tasks：任务看板快照（BFF 本地）', () => {
  it('任务与项目按 createdAt 倒序；scannedAt 是毫秒数；成功时没有 error 键', async () => {
    const reply = await admin.get(TASKS);
    expect(reply.status).toBe(200);
    // BFF 本地路由，不带代理防缓存头。
    expect(reply.headers.get('cache-control')).not.toBe(PROXY_CACHE);
    expect(Object.keys(reply.body as object).toSorted()).toEqual([
      'bucket',
      'matchedPrefixes',
      'projects',
      'scannedAt',
      'scannedKeys',
      'tasks',
    ]);
    expect(at(reply.body, 'bucket')).toBe('agentteams');
    expect(at(reply.body, 'scannedAt')).toBe(BOOT_MS);
    expect(list(reply.body, 'tasks').map((row) => text(row, 'runId'))).toEqual([
      't-1007',
      't-1004',
      't-1001',
      't-1005',
      't-1006',
      't-1002',
      't-1003',
    ]);
    expect(
      list(reply.body, 'tasks')
        .map((row) => text(row, 'status'))
        .toSorted(),
    ).toEqual([
      'assigned',
      'blocked',
      'completed',
      'failed',
      'in_progress',
      'pending',
      'revision',
    ]);
    expect(list(reply.body, 'tasks')[2]).toEqual({
      runId: 't-1001',
      dependsOn: [],
      source: 'teams/alpha/shared/tasks/t-1001',
      title: '重构登录页表单校验',
      status: 'in_progress',
      assignedTo: 'alpha-lead',
      projectId: 'proj-login',
      roomId: roomId('alpha-team'),
      createdAt: BOOT_MS - 2 * 3_600_000,
      outcome: null,
      spec: '把校验逻辑迁到 zod schema。',
    });
    expect(list(reply.body, 'projects')).toHaveLength(1);
    expect(list(reply.body, 'projects')[0]).toMatchObject({
      runId: 'proj-login',
      teamId: 'alpha',
      leader: 'alpha-lead',
      workers: ['coder', 'reviewer'],
    });
    expect(list(reply.body, 'scannedKeys')).toHaveLength(8);
    expect(list(reply.body, 'matchedPrefixes')).toHaveLength(3);

    await advance(1234);
    expect(at(await bodyOf(admin.get(TASKS)), 'scannedAt')).toBe(
      BOOT_MS + 1234,
    );
  });

  it('没配桶 / 对象存储出错：仍 200，集合全空 + error', async () => {
    await patchResources({ taskBoard: { error: 'connect ECONNREFUSED' } });
    expect(await bodyOf(admin.get(TASKS))).toEqual({
      tasks: [],
      projects: [],
      scannedKeys: [],
      matchedPrefixes: [],
      bucket: 'agentteams',
      scannedAt: BOOT_MS,
      error: 'connect ECONNREFUSED',
    });

    await patchResources({ taskBoard: { bucket: null } });
    expect(await bodyOf(admin.get(TASKS))).toEqual({
      tasks: [],
      projects: [],
      scannedKeys: [],
      matchedPrefixes: [],
      bucket: null,
      scannedAt: BOOT_MS,
      error:
        'No bucket configured (AGENTTEAMS_FS_BUCKET or AGENTTEAMS_MINIO_BUCKET)',
    });
  });

  it('不依赖 Controller、没有权限门；seed=empty → 空看板', async () => {
    await control('/__mock/deployment', { controllerHealthy: false });
    const observer = await loginAs(mock.app, 'observer');
    const reply = await observer.get(TASKS);
    expect(reply.status).toBe(200);
    expect(list(reply.body, 'tasks')).toHaveLength(7);

    await control('/__mock/reset', { seed: 'empty' });
    expect(await bodyOf(admin.get(TASKS))).toEqual({
      tasks: [],
      projects: [],
      scannedKeys: [],
      matchedPrefixes: [],
      bucket: 'agentteams',
      scannedAt: BOOT_MS,
    });
    const anonymous = await mock.app.request(TASKS);
    expect(anonymous.status).toBe(401);
  });
});
