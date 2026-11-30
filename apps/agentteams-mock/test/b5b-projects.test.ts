import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { at, bodyOf, createTestApp, list, loginAs, text } from './helpers';

const A = '/api/agentteams/projects/proj-login';
const B = '/api/agentteams/projects/scifi-drama-20260825';
const D = '/api/agentteams/projects/proj-20261129-090000';
const NOW = '2026-01-15T08:00:00Z';
const NO_STORE = 'no-store, no-cache, must-revalidate, proxy-revalidate';

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => mock.ctx.reset());

const ids = (rows: unknown[], key: string): string[] =>
  rows.map((row) => text(row, key));

const patchConfig = (config: Record<string, unknown>) =>
  admin.call('PATCH', '/__mock/state/projects/', { body: { config } });

const lastAudit = () => mock.ctx.state.governance.audit.events.at(-1);

describe('#40 项目列表', () => {
  it('返回四个种子项目与 total，不带代理缓存头', async () => {
    const reply = await admin.get('/api/agentteams/projects/');
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'total')).toBe(4);
    expect(ids(list(reply.body, 'projects'), 'project_id')).toEqual([
      'proj-login',
      'scifi-drama-20260825',
      'quick-20261115-080000',
      'proj-20261129-090000',
    ]);
    expect(list(reply.body, 'projects')[0]).toEqual({
      project_id: 'proj-login',
      title: '登录页重构',
      status: 'active',
      plan_type: 'dag',
      team_id: 'alpha',
      mode: 'project',
      created_at: at(reply.body, 'projects', 0, 'created_at'),
      updated_at: at(reply.body, 'projects', 0, 'updated_at'),
    });
    expect(reply.headers.get('pragma')).toBeNull();
  });

  it('?team= 过滤', async () => {
    const body = await bodyOf(admin.get('/api/agentteams/projects/?team=beta'));
    expect(at(body, 'total')).toBe(1);
    expect(at(body, 'projects', 0, 'project_id')).toBe('scifi-drama-20260825');
  });

  it('上游重复行按 project_id 合并，取第一个非空字段', async () => {
    await patchConfig({
      extraListRows: [
        { project_id: 'proj-login', title: '别的标题', extra: 'x' },
        { project_id: 'dup-1', title: '' },
        { project_id: 'dup-1', title: '后一行补上的标题' },
      ],
    });
    const body = await bodyOf(admin.get('/api/agentteams/projects/'));
    expect(at(body, 'total')).toBe(5);
    expect(at(body, 'projects', 0, 'title')).toBe('登录页重构');
    expect(at(body, 'projects', 0, 'extra')).toBe('x');
    expect(at(body, 'projects', 4)).toEqual({
      project_id: 'dup-1',
      title: '后一行补上的标题',
    });
  });

  it('旧 Controller 没有项目 API：200 降级体 api-not-deployed', async () => {
    await patchConfig({ api: 'not-deployed' });
    const reply = await admin.get('/api/agentteams/projects/');
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      projects: [],
      total: 0,
      error: 'HTTP 404',
      degraded: true,
      degradedReason: 'api-not-deployed',
    });
  });

  it('上游 5xx 与 Controller 不可达：降级体 controller-error', async () => {
    await patchConfig({ api: 'error' });
    const failed = await bodyOf(admin.get('/api/agentteams/projects/'));
    expect(at(failed, 'degradedReason')).toBe('controller-error');
    expect(at(failed, 'error')).toBe(
      'project store unavailable: minio unreachable',
    );
    await patchConfig({ api: 'ok' });
    await admin.call('PATCH', '/__mock/state/system/', {
      body: { controller: { healthy: false } },
    });
    const down = await admin.get('/api/agentteams/projects/');
    expect(down.status).toBe(200);
    expect(at(down.body, 'degraded')).toBe(true);
    expect(at(down.body, 'degradedReason')).toBe('controller-error');
    expect(text(down.body, 'error')).toContain('后端地址全部不可达');
  });

  it('seed=empty 时为空列表', async () => {
    await admin.post('/__mock/reset', { body: { seed: 'empty' } });
    const client = await loginAs(mock.app, 'admin');
    expect(await bodyOf(client.get('/api/agentteams/projects/'))).toEqual({
      projects: [],
      total: 0,
    });
    expect(mock.ctx.state.projects.codingRuns).toEqual([]);
    expect(mock.ctx.state.projects.config.metaWriteMinLevel).toBe(2);
  });
});

describe('#41 workflow', () => {
  it('节点状态归一化、边、next、task_count', async () => {
    const reply = await admin.get(`${A}/workflow/`);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(NO_STORE);
    expect(reply.headers.get('pragma')).toBe('no-cache');
    const nodes = list(reply.body, 'nodes');
    expect(ids(nodes, 'id')).toEqual([
      't1',
      't2',
      't3',
      't4',
      't5',
      't6',
      't7',
      't8',
      't9',
      't-shared',
    ]);
    expect(ids(nodes, 'status')).toEqual([
      'completed',
      'in-progress',
      'in-progress',
      'revision',
      'blocked',
      'delegated',
      'pending',
      'blocked',
      'blocked',
      'pending',
    ]);
    expect(at(nodes[1], 'assignee')).toBe('coder');
    expect(at(nodes[6], 'assignee')).toBeUndefined();
    expect(list(reply.body, 'edges')).toHaveLength(12);
    expect(at(reply.body, 'edges', 0)).toEqual({ source: 't1', target: 't2' });
    expect(at(reply.body, 'next')).toEqual(['t6', 't-shared']);
    expect(at(reply.body, 'interrupts')).toEqual([]);
    // 按归一化状态计数（与 nodes[].status 同一套）：
    // in_progress + submitted → in-progress；blocked + cancelled + failed → blocked。
    expect(at(reply.body, 'values', 'task_count')).toEqual({
      completed: 1,
      'in-progress': 2,
      revision: 1,
      blocked: 3,
      delegated: 1,
      pending: 2,
    });
    expect(at(reply.body, 'source_room_id')).toBe(
      '!proj-login:agentteams.local',
    );
    expect(at(reply.body, 'requester')).toBe('admin');
    expect(at(reply.body, 'tasks_detail')).toBeUndefined();
  });

  it('includeTasks=1 带 tasks_detail（含 history 与取消原因）', async () => {
    const body = await bodyOf(admin.get(`${A}/workflow/?includeTasks=1`));
    const detail = list(body, 'tasks_detail');
    expect(detail).toHaveLength(10);
    expect(at(detail[0], 'result_path')).toBe('result.md');
    expect(at(detail[0], 'deliverables')).toEqual([
      'docs/report.md',
      'img/pic.png',
      'data.json',
    ]);
    expect(list(detail[1], 'history')).toHaveLength(7);
    expect(at(detail[7], 'cancel_reason')).toBe('方案变更，不再需要');
  });

  it('暂停中的循环项目：resume 中断 + loop 块', async () => {
    const body = await bodyOf(admin.get(`${B}/workflow/`));
    expect(at(body, 'status')).toBe('paused');
    expect(at(body, 'pause_reason')).toBe('等待制片人确认第 3 集大纲');
    expect(at(body, 'interrupts', 0, 'action_request', 'action')).toBe(
      'resume',
    );
    expect(at(body, 'interrupts', 0, 'config', 'allow_accept')).toBe(true);
    expect(at(body, 'loop', 'current_iteration')).toBe(3);
    expect(at(body, 'loop', 'pause_sources')).toEqual(['user']);
    expect(list(body, 'loop', 'tasks')).toHaveLength(3);
  });

  it('不存在的项目、团队对不上：404 project not found', async () => {
    const missing = await admin.get('/api/agentteams/projects/nope/workflow/');
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'project not found' });
    const wrongTeam = await admin.get(`${A}/workflow/?team=beta`);
    expect(wrongTeam.status).toBe(404);
  });

  it('项目 API 未部署时透传 404 纯文本；Controller 不可达 502', async () => {
    await patchConfig({ api: 'not-deployed' });
    const reply = await admin.get(`${A}/workflow/`);
    expect(reply.status).toBe(404);
    expect(reply.text).toBe('404 page not found\n');
    await patchConfig({ api: 'ok' });
    await admin.call('PATCH', '/__mock/state/system/', {
      body: { controller: { healthy: false } },
    });
    const down = await admin.get(`${A}/workflow/`);
    expect(down.status).toBe(502);
    expect(text(down.body, 'error')).toContain('后端地址全部不可达');
  });
});

describe('#42 attention', () => {
  it('缺省只回未解决的 3 条；include_resolved=1 回 4 条', async () => {
    const open = await bodyOf(admin.get(`${A}/attention/`));
    expect(at(open, 'project_id')).toBe('proj-login');
    expect(at(open, 'count')).toBe(3);
    expect(ids(list(open, 'items'), 'task_id')).toEqual(['t2', 't4', 't5']);
    expect(at(open, 'items', 0, 'options', 0)).toEqual({
      id: 'approve',
      label: '允许',
    });
    expect(at(open, 'items', 0, 'expires_at')).toBe('2026-01-15T07:50:00Z');
    expect(at(open, 'items', 1, 'expires_at')).toBe('2026-01-16T08:00:00Z');
    expect(at(open, 'items', 2, 'room_id')).toBeUndefined();
    const all = await bodyOf(admin.get(`${A}/attention/?include_resolved=1`));
    expect(at(all, 'count')).toBe(4);
    expect(at(all, 'items', 3, 'resolved')).toBe(true);
  });

  it('limit 截断与非法 limit', async () => {
    const one = await bodyOf(admin.get(`${A}/attention/?limit=1`));
    expect(at(one, 'count')).toBe(1);
    const bad = await admin.get(`${A}/attention/?limit=0`);
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ message: 'invalid limit' });
  });

  it('没有待办的项目回空列表', async () => {
    expect(await bodyOf(admin.get(`${D}/attention/`))).toEqual({
      project_id: 'proj-20261129-090000',
      items: [],
      count: 0,
    });
  });
});

describe('#43 events', () => {
  it('把任务 history 摊平成 36 条，旧 → 新（第 1 页就是最早的事件）', async () => {
    const body = await bodyOf(admin.get(`${A}/events/`));
    const events = list(body, 'events');
    expect(events).toHaveLength(36);
    expect(at(body, 'next_cursor')).toBeUndefined();
    expect(events[0]).toEqual({
      ts: at(events[0], 'ts'),
      task_id: 't1',
      from: '',
      to: 'planned',
      actor: 'manager',
      action: 'create',
      seq: 1,
    });
    // 最新的一条在最后。
    expect(events.at(-1)).toEqual({
      ts: at(events.at(-1), 'ts'),
      task_id: 't2',
      from: 'assigned',
      to: 'in_progress',
      actor: 'coder',
      action: 'start',
      seq: 7,
    });
    const stamps = events.map((event) => Date.parse(text(event, 'ts')));
    expect(stamps).toEqual([...stamps].toSorted((a, b) => a - b));
  });

  it('limit + cursor 分页不重不漏', async () => {
    const first = await bodyOf(admin.get(`${A}/events/?limit=20`));
    expect(list(first, 'events')).toHaveLength(20);
    expect(at(first, 'next_cursor')).toBe('20');
    const second = await bodyOf(admin.get(`${A}/events/?limit=20&cursor=20`));
    expect(list(second, 'events')).toHaveLength(16);
    expect(at(second, 'next_cursor')).toBeUndefined();
  });

  it('非法 limit / cursor → 400', async () => {
    const limit = await admin.get(`${A}/events/?limit=abc`);
    expect(limit.status).toBe(400);
    expect(limit.body).toEqual({ message: 'invalid limit' });
    const cursor = await admin.get(`${A}/events/?cursor=zzz`);
    expect(cursor.status).toBe(400);
    expect(cursor.body).toEqual({ message: 'invalid cursor' });
  });
});

describe('#44 / #45 history', () => {
  it('列出快照时间戳，按时间戳取详情', async () => {
    const body = await bodyOf(admin.get(`${A}/history/`));
    const snapshots = list(body, 'snapshots');
    expect(snapshots).toHaveLength(2);
    const ts = text(snapshots[0], 'timestamp');
    expect(ts).toMatch(/^\d{19}$/);
    expect(Object.keys(snapshots[0] ?? {})).toEqual(['timestamp']);
    const detail = await admin.get(`${A}/history/${ts}/`);
    expect(detail.status).toBe(200);
    expect(at(detail.body, 'status')).toBe('active');
    expect(at(detail.body, 'tasks', 1, 'status')).toBe('assigned');
  });

  it('未知时间戳 → 404 snapshot not found', async () => {
    const reply = await admin.get(`${A}/history/1234567890123456789/`);
    expect(reply.status).toBe(404);
    expect(reply.body).toEqual({ message: 'snapshot not found' });
  });
});

describe('#48 / #49 暂停与恢复', () => {
  it('暂停 → workflow / 列表 / 快照 / 信号事件 / 审计全部跟着变', async () => {
    const reply = await admin.post(`${A}/pause/`, {
      body: { reason: '等产品确认' },
    });
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'status')).toBe('paused');
    expect(at(reply.body, 'pause_reason')).toBe('等产品确认');
    expect(at(reply.body, 'updated_by')).toBe('admin');
    expect(at(reply.body, 'updated_at')).toBe(NOW);
    expect(at(reply.body, 'interrupts', 0)).toEqual({
      id: 'int-resume-1',
      value: '项目已暂停',
      action_request: { action: 'resume' },
      config: {
        allow_ignore: false,
        allow_respond: false,
        allow_edit: false,
        allow_accept: true,
      },
      description: '等产品确认',
    });

    const workflow = await bodyOf(admin.get(`${A}/workflow/`));
    expect(at(workflow, 'status')).toBe('paused');
    const listed = await bodyOf(admin.get('/api/agentteams/projects/'));
    expect(at(listed, 'projects', 0, 'status')).toBe('paused');
    expect(at(listed, 'projects', 0, 'updated_at')).toBe(NOW);

    const history = await bodyOf(admin.get(`${A}/history/`));
    expect(list(history, 'snapshots')).toHaveLength(3);
    const ts = text(history, 'snapshots', 0, 'timestamp');
    const snapshot = await bodyOf(admin.get(`${A}/history/${ts}/`));
    expect(at(snapshot, 'status')).toBe('active');
    expect(list(snapshot, 'tasks')).toHaveLength(10);

    const signals = await bodyOf(admin.get(`${A}/signal-events/`));
    expect(at(signals, 'events', 0)).toEqual({
      event_id: 'sig-rt-0001',
      task_id: '',
      event_type: 'SIG_PAUSE',
      is_signal: true,
      source_event: { origin: 'controller' },
      occurred_at: NOW,
      payload: { source: 'user' },
    });

    expect(lastAudit()).toMatchObject({
      actor: 'admin',
      actor_level: 3,
      entity_type: 'system',
      entity_name: '/api/v1/projects/proj-login/pause',
      action: 'create',
      details: 'POST /api/v1/projects/proj-login/pause → upstream 200',
      severity: 'info',
    });
  });

  it('空 reason 时中断说明用缺省文案；重复暂停 409', async () => {
    const reply = await admin.post(`${A}/pause/`, { body: { reason: '' } });
    expect(at(reply.body, 'pause_reason')).toBeUndefined();
    expect(at(reply.body, 'interrupts', 0, 'description')).toBe(
      '人工暂停：等待确认',
    );
    const again = await admin.post(`${A}/pause/`, { body: { reason: '' } });
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ message: 'project is already paused' });
    expect(lastAudit()).toMatchObject({
      details: 'POST /api/v1/projects/proj-login/pause → upstream 409',
      severity: 'warning',
    });
  });

  it('已完成的项目不能暂停；planning 的可以', async () => {
    const done = await admin.post(
      '/api/agentteams/projects/quick-20261115-080000/pause/',
      { body: { reason: '' } },
    );
    expect(done.status).toBe(409);
    expect(done.body).toEqual({ message: 'cannot pause a completed project' });
    const planning = await admin.post(`${D}/pause/`, { body: { reason: '' } });
    expect(planning.status).toBe(200);
    expect(at(planning.body, 'status')).toBe('paused');
  });

  it('恢复循环项目：status active、清 pause_reason、去掉中断、追加 SIG_RESUME', async () => {
    const reply = await admin.post(`${B}/resume/?team=beta`, { body: {} });
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'status')).toBe('active');
    expect(at(reply.body, 'pause_reason')).toBeUndefined();
    expect(at(reply.body, 'interrupts')).toEqual([]);
    expect(at(reply.body, 'loop', 'status')).toBe('active');
    expect(at(reply.body, 'loop', 'pause_sources')).toEqual([]);
    const signals = await bodyOf(admin.get(`${B}/signal-events/`));
    expect(at(signals, 'events', 0)).toMatchObject({
      event_id: 'sig-rt-0001',
      event_type: 'SIG_RESUME',
      is_signal: false,
      loop_id: 'scifi-drama-20260825',
      iteration_index: 3,
    });
    expect(lastAudit()?.details).toBe(
      'POST /api/v1/projects/scifi-drama-20260825/resume?team=beta → upstream 200',
    );
  });

  it('没暂停的项目恢复 409；不存在 404', async () => {
    const reply = await admin.post(`${A}/resume/`, { body: {} });
    expect(reply.status).toBe(409);
    expect(reply.body).toEqual({ message: 'project is not paused' });
    const missing = await admin.post('/api/agentteams/projects/nope/resume/', {
      body: {},
    });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'project not found' });
  });

  it('等级 1 / 2 被拒（403 原文体 + rbac.deny 审计，不记代理审计）', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const viewer = await loginAs(mock.app, 'viewer');
    const before = mock.ctx.state.governance.audit.events.length;
    const denied = await operator.post(`${A}/pause/`, { body: { reason: '' } });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({
      success: false,
      error: '权限等级 2 不允许 "update" project 操作',
      action: 'update',
      resourceType: 'project',
      resourceName: 'proj-login',
    });
    expect(lastAudit()).toMatchObject({
      actor: 'operator',
      entity_type: 'system',
      entity_name: 'proj-login',
      action: 'rbac.deny.update',
      severity: 'warning',
    });
    expect(mock.ctx.state.governance.audit.events).toHaveLength(before + 1);
    const viewerDenied = await viewer.post(`${B}/resume/`, { body: {} });
    expect(viewerDenied.status).toBe(403);
    expect(at(viewerDenied.body, 'error')).toBe(
      '权限等级 1 不允许 "update" project 操作',
    );
    const workflow = await bodyOf(admin.get(`${A}/workflow/`));
    expect(at(workflow, 'status')).toBe('active');
  });
});

describe('#50 重规划', () => {
  const plan = [
    { taskId: 't1', title: '需求梳理', dependsOn: [] },
    { taskId: 't2', title: '实现登录（含限流）', assignedTo: 'coder' },
    {
      taskId: 'n1',
      title: '灰度发布',
      assignedTo: 'tester',
      dependsOn: ['t2'],
    },
  ];

  it('整体替换任务集合：旧 id 保留状态，新 id 为 planned，其余移除', async () => {
    const reply = await admin.post(`${A}/replan/`, { body: { tasks: plan } });
    expect(reply.status).toBe(200);
    const nodes = list(reply.body, 'nodes');
    expect(ids(nodes, 'id')).toEqual(['t1', 't2', 'n1']);
    expect(ids(nodes, 'status')).toEqual([
      'completed',
      'in-progress',
      'pending',
    ]);
    expect(at(nodes[1], 'name')).toBe('实现登录（含限流）');
    expect(at(reply.body, 'edges')).toEqual([{ source: 't2', target: 'n1' }]);

    const workflow = await bodyOf(admin.get(`${A}/workflow/?includeTasks=1`));
    expect(at(workflow, 'values', 'task_count')).toEqual({
      completed: 1,
      'in-progress': 1,
      pending: 1,
    });
    expect(list(workflow, 'tasks_detail', 1, 'history')).toHaveLength(7);
    expect(at(workflow, 'tasks_detail', 2, 'history')).toEqual([
      {
        ts: NOW,
        from: '',
        to: 'planned',
        action: 'create',
        actor: 'admin',
        seq: 1,
      },
    ]);
    expect(at(workflow, 'tasks_detail', 2, 'assigned_to')).toBe('tester');
    expect(lastAudit()?.details).toBe(
      'POST /api/v1/projects/proj-login/replan → upstream 200',
    );
  });

  it('三类 400：重复 id、依赖未知 id、有环', async () => {
    const duplicate = await admin.post(`${A}/replan/`, {
      body: {
        tasks: [
          { taskId: 't2', title: 'a' },
          { taskId: 't2', title: 'b' },
        ],
      },
    });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body).toEqual({ message: 'duplicate task id: t2' });
    const unknown = await admin.post(`${A}/replan/`, {
      body: { tasks: [{ taskId: 't2', title: 'a', dependsOn: ['ghost'] }] },
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body).toEqual({
      message: 'task t2 depends on unknown task ghost',
    });
    const cycle = await admin.post(`${A}/replan/`, {
      body: {
        tasks: [
          { taskId: 't2', title: 'a', dependsOn: ['x'] },
          { taskId: 'x', title: 'b', dependsOn: ['t2'] },
        ],
      },
    });
    expect(cycle.status).toBe(400);
    expect(cycle.body).toEqual({ message: 'task dependency cycle detected' });
    const workflow = await bodyOf(admin.get(`${A}/workflow/`));
    expect(list(workflow, 'nodes')).toHaveLength(10);
  });

  it('缺 tasks → 400；丢掉执行中的任务、循环项目、非 active → 409', async () => {
    const missing = await admin.post(`${A}/replan/`, { body: {} });
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({ message: 'tasks is required' });
    const running = await admin.post(`${A}/replan/`, {
      body: { tasks: [{ taskId: 't1', title: '需求梳理' }] },
    });
    expect(running.status).toBe(409);
    expect(running.body).toEqual({
      error: 'cannot replan while tasks are running',
    });
    await admin.post(`${B}/resume/`, { body: {} });
    const loop = await admin.post(`${B}/replan/`, { body: { tasks: [] } });
    expect(loop.status).toBe(409);
    expect(loop.body).toEqual({
      message: 'replan is only supported for dag projects',
    });
    const planning = await admin.post(`${D}/replan/`, { body: { tasks: [] } });
    expect(planning.status).toBe(409);
    expect(planning.body).toEqual({
      message: 'cannot replan a planning project',
    });
  });

  it('等级 2 被拒', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const reply = await operator.post(`${A}/replan/`, {
      body: { tasks: plan },
    });
    expect(reply.status).toBe(403);
  });
});

describe('#51 取消任务', () => {
  it('取消后任务状态、取消原因、history、事件流与节点状态都更新', async () => {
    const reply = await admin.post(`${A}/tasks/t6/cancel/`, {
      body: { reason: '预发环境下线' },
    });
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'nodes', 5, 'status')).toBe('blocked');
    expect(at(reply.body, 'next')).toEqual(['t-shared']);
    const workflow = await bodyOf(admin.get(`${A}/workflow/?includeTasks=1`));
    expect(at(workflow, 'tasks_detail', 5, 'status')).toBe('cancelled');
    expect(at(workflow, 'tasks_detail', 5, 'cancel_reason')).toBe(
      '预发环境下线',
    );
    expect(at(workflow, 'tasks_detail', 5, 'history', 2)).toEqual({
      ts: NOW,
      from: 'assigned',
      to: 'cancelled',
      action: 'cancel',
      actor: 'admin',
      note: '预发环境下线',
      seq: 3,
    });
    // 事件流旧 → 新：刚发生的取消是最后一条。
    const events = list(await bodyOf(admin.get(`${A}/events/`)), 'events');
    expect(at(events.at(-1), 'task_id')).toBe('t6');
    expect(at(events.at(-1), 'action')).toBe('cancel');
    expect(lastAudit()?.details).toBe(
      'POST /api/v1/projects/proj-login/tasks/t6/cancel → upstream 200',
    );
  });

  it('错误分支：缺原因 400、任务不存在 404、终态 409、替代任务不存在 400', async () => {
    const noReason = await admin.post(`${A}/tasks/t6/cancel/`, {
      body: { reason: '  ' },
    });
    expect(noReason.status).toBe(400);
    expect(noReason.body).toEqual({ message: 'reason is required' });
    const missing = await admin.post(`${A}/tasks/ghost/cancel/`, {
      body: { reason: 'x' },
    });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'task not found in project' });
    const terminal = await admin.post(`${A}/tasks/t1/cancel/`, {
      body: { reason: 'x' },
    });
    expect(terminal.status).toBe(409);
    expect(terminal.body).toEqual({
      message: 'cannot cancel terminal task: completed',
    });
    const replacement = await admin.post(`${A}/tasks/t6/cancel/`, {
      body: { reason: 'x', replacementTaskId: 'ghost' },
    });
    expect(replacement.status).toBe(400);
    expect(replacement.body).toEqual({
      message: 'replacement task not found in project',
    });
  });

  it('等级 2 被拒，审计的资源名是 项目/任务', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const reply = await operator.post(`${A}/tasks/t6/cancel/`, {
      body: { reason: 'x' },
    });
    expect(reply.status).toBe(403);
    expect(lastAudit()).toMatchObject({
      entity_name: 'proj-login/t6',
      action: 'rbac.deny.update',
    });
  });
});

describe('#52 产物下载', () => {
  it('缺省取 result_path，文本类型原样', async () => {
    const reply = await admin.get(`${A}/tasks/t1/artifact/`);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(reply.headers.get('content-disposition')).toBe(
      "attachment; filename*=UTF-8''result.md",
    );
    expect(reply.headers.get('cache-control')).toBe(NO_STORE);
    expect(reply.headers.get('pragma')).toBeNull();
    expect(reply.text).toContain('# 需求梳理结果');
  });

  it('?path= 取交付物：PNG 字节、中文文件名的 PDF', async () => {
    const png = await mock.app.request(
      `${A}/tasks/t1/artifact/?path=img%2Fpic.png`,
      {
        headers: {
          cookie: `at_dash_sess=${admin.cookie('at_dash_sess') ?? ''}`,
        },
      },
    );
    expect(png.headers.get('content-type')).toBe('image/png');
    const bytes = new Uint8Array(await png.arrayBuffer());
    expect([...bytes.slice(0, 4)]).toEqual([137, 80, 78, 71]);
    const pdf = await admin.get(
      `${A}/tasks/t4/artifact/?path=${encodeURIComponent('security/方案.pdf')}`,
    );
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(pdf.headers.get('content-disposition')).toBe(
      "attachment; filename*=UTF-8''%E6%96%B9%E6%A1%88.pdf",
    );
    expect(pdf.text.startsWith('%PDF-1.4')).toBe(true);
  });

  it('错误分支：非法 path 400、产物不存在 404、没有结果文件 404', async () => {
    const bad = await admin.get(
      `${A}/tasks/t1/artifact/?path=${encodeURIComponent('../secret')}`,
    );
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ message: 'invalid artifact path' });
    const missing = await admin.get(`${A}/tasks/t1/artifact/?path=nope.md`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'artifact not found' });
    const noResult = await admin.get(`${A}/tasks/t2/artifact/`);
    expect(noResult.status).toBe(404);
    const noTask = await admin.get(`${A}/tasks/ghost/artifact/`);
    expect(noTask.body).toEqual({ message: 'task not found in project' });
  });
});

describe('#53 信号事件', () => {
  it('新 → 旧返回全部，带 count，没有 next_cursor', async () => {
    const body = await bodyOf(admin.get(`${A}/signal-events/`));
    expect(at(body, 'project_id')).toBe('proj-login');
    expect(at(body, 'count')).toBe(3);
    expect(ids(list(body, 'events'), 'event_id')).toEqual([
      'sig-a-0003',
      'sig-a-0002',
      'sig-a-0001',
    ]);
    expect(at(body, 'events', 0, 'source_event')).toEqual({
      origin: 'teamharness',
      request_id: 'req-7f3a',
    });
    expect(at(body, 'next_cursor')).toBeUndefined();
  });

  it('每页上限 2：第一页 2 条 + next_cursor，第二页 1 条', async () => {
    await patchConfig({ signalPageCap: 2 });
    const first = await bodyOf(admin.get(`${A}/signal-events/?limit=50`));
    expect(at(first, 'count')).toBe(2);
    const cursor = text(first, 'next_cursor');
    expect(cursor).not.toBe('');
    const second = await bodyOf(
      admin.get(`${A}/signal-events/?limit=50&cursor=${cursor}`),
    );
    expect(ids(list(second, 'events'), 'event_id')).toEqual(['sig-a-0001']);
    expect(at(second, 'next_cursor')).toBeUndefined();
  });

  it('type（逗号 / 重复）、task、since 过滤', async () => {
    const byType = await bodyOf(
      admin.get(`${A}/signal-events/?type=SIG_PAUSE,SIG_RESUME`),
    );
    expect(at(byType, 'count')).toBe(2);
    const repeated = await bodyOf(
      admin.get(`${A}/signal-events/?type=SIG_PAUSE&type=SIG_ESCALATE`),
    );
    expect(ids(list(repeated, 'events'), 'event_id')).toEqual([
      'sig-a-0003',
      'sig-a-0001',
    ]);
    const byTask = await bodyOf(admin.get(`${A}/signal-events/?task=t5`));
    expect(at(byTask, 'count')).toBe(1);
    const byTaskId = await bodyOf(admin.get(`${A}/signal-events/?taskId=t5`));
    expect(at(byTaskId, 'count')).toBe(1);
    const since = text(byTask, 'events', 0, 'occurred_at');
    const bySince = await bodyOf(
      admin.get(`${A}/signal-events/?since=${encodeURIComponent(since)}`),
    );
    expect(ids(list(bySince, 'events'), 'event_id')).toEqual(['sig-a-0003']);
  });

  it('非法 limit / since / cursor → 400', async () => {
    const limit = await admin.get(`${A}/signal-events/?limit=201`);
    expect(limit.status).toBe(400);
    expect(limit.body).toEqual({ message: 'invalid limit' });
    const since = await admin.get(`${A}/signal-events/?since=yesterday`);
    expect(since.status).toBe(400);
    expect(since.body).toEqual({ message: 'invalid since' });
    const cursor = await admin.get(`${A}/signal-events/?cursor=bm9wZQ`);
    expect(cursor.status).toBe(400);
    expect(cursor.body).toEqual({ message: 'invalid cursor' });
  });
});

describe('#54 / #55 子会话', () => {
  it('spawns 回 Controller 原始形状', async () => {
    const body = await bodyOf(admin.get(`${A}/spawns/`));
    expect(at(body, 'project_id')).toBe('proj-login');
    expect(ids(list(body, 'workers'), 'worker')).toEqual(['coder', 'tester']);
    expect(at(body, 'workers', 0, 'spawns', 0)).toMatchObject({
      session_id: 'sub-root',
      status: 'running',
      root_session_id: null,
      subagent_allowed_tools: ['read_file', 'write_file', 'run_tests'],
      subagent_skills: ['deploy-checklist'],
    });
    expect(at(body, 'workers', 0, 'spawns', 1, 'root_session_id')).toBe(
      'sub-root',
    );
    expect(await bodyOf(admin.get(`${D}/spawns/`))).toEqual({
      project_id: 'proj-20261129-090000',
      workers: [],
    });
  });

  it('消息：完整返回、limit 截断置 has_more、种子的 has_more', async () => {
    const full = await bodyOf(
      admin.get(`${A}/spawns/sub-root/messages/?limit=50`),
    );
    expect(at(full, 'session_id')).toBe('sub-root');
    expect(at(full, 'task')).toBe('实现登录');
    expect(at(full, 'has_more')).toBe(false);
    expect(list(full, 'messages')).toHaveLength(3);
    expect(at(full, 'messages', 1, 'tool_state')).toBe('completed');
    const cut = await bodyOf(
      admin.get(`${A}/spawns/sub-root/messages/?limit=2`),
    );
    expect(at(cut, 'has_more')).toBe(true);
    expect(list(cut, 'messages').map((row) => at(row, 'seq'))).toEqual([2, 3]);
    const child = await bodyOf(admin.get(`${A}/spawns/sub-child/messages/`));
    expect(at(child, 'has_more')).toBe(true);
    const empty = await bodyOf(admin.get(`${A}/spawns/sub-qa/messages/`));
    expect(at(empty, 'messages')).toEqual([]);
  });

  it('不属于该项目的会话 404；limit 越界 400', async () => {
    const other = await admin.get(`${B}/spawns/sub-root/messages/`);
    expect(other.status).toBe(404);
    expect(other.body).toEqual({ message: 'session not found' });
    const bad = await admin.get(`${A}/spawns/sub-root/messages/?limit=51`);
    expect(bad.status).toBe(400);
  });
});

describe('只读接口的等级', () => {
  it('等级 1 可以读全部项目只读接口', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const paths = [
      '/api/agentteams/projects/',
      `${A}/workflow/`,
      `${A}/attention/`,
      `${A}/events/`,
      `${A}/history/`,
      `${A}/signal-events/`,
      `${A}/spawns/`,
      `${A}/spawns/sub-root/messages/`,
      `${A}/tasks/t1/artifact/`,
    ];
    const statuses: number[] = [];
    for (const path of paths) {
      const reply = await viewer.get(path);
      statuses.push(reply.status);
    }
    expect(statuses).toEqual(paths.map(() => 200));
  });
});
