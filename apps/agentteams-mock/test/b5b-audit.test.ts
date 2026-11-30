import type { MockAppInstance } from '../src/app';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  Client,
  createTestApp,
  list,
  loginAs,
  roomId,
  text,
} from './helpers';

const AUDIT = '/api/agentteams/audit/';
const HITL = '/api/agentteams/hitl/audit/';
const ROOM = roomId('alpha-lead-dm');

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => mock.ctx.reset());

const patchAudit = (audit: Record<string, unknown>) =>
  admin.call('PATCH', '/__mock/state/governance/', { body: { audit } });

const controllerDown = () =>
  admin.call('PATCH', '/__mock/state/system/', {
    body: { controller: { healthy: false } },
  });

const lastAudit = () => mock.ctx.state.governance.audit.events.at(-1);

const ids = (body: unknown): string[] =>
  list(body, 'events').map((event) => text(event, 'id'));

describe('#60 HITL 审计', () => {
  it('写入后 GET /audit 第一条就是它；details 键顺序与源一致', async () => {
    const reply = await admin.post(HITL, {
      body: {
        action: 'answer',
        confirmation_id: 'conf-1',
        elapsed_ms: 1200,
        answer: '同意',
        question: '是否发布？',
        tool_name: 'ask_human',
        room_id: ROOM,
        actor: 'mallory',
      },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ ok: true });
    expect(reply.headers.get('content-type')).toBe('application/json');

    const listed = await admin.get(AUDIT);
    expect(at(listed.body, 'events', 0)).toEqual({
      id: 'audit-000001',
      timestamp: mock.ctx.clock.now(),
      actor: 'admin',
      actor_level: 3,
      entity_type: 'system',
      entity_name: 'conf-1',
      action: 'hitl.answer',
      details: `{"confirmation_id":"conf-1","room_id":"${ROOM}","tool_name":"ask_human","question":"是否发布？","answer":"同意","elapsed_ms":1200}`,
      severity: 'info',
    });
  });

  it('expire 记 warning；等级 1 也能写（不看等级）', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const reply = await viewer.post(HITL, {
      body: { action: 'expire', confirmation_id: 'conf-2' },
    });
    expect(reply.status).toBe(200);
    expect(lastAudit()).toMatchObject({
      actor: 'viewer',
      actor_level: 1,
      action: 'hitl.expire',
      details: '{"confirmation_id":"conf-2"}',
      severity: 'warning',
    });
  });

  it('请求体不是 JSON / 动作不认识 / 缺 confirmation_id → 400，不落库', async () => {
    const before = mock.ctx.state.governance.audit.events.length;
    const broken = await admin.post(HITL, {
      body: '{oops',
      headers: { 'content-type': 'application/json' },
    });
    expect(broken.status).toBe(400);
    expect(broken.body).toEqual({ error: 'Invalid JSON body' });
    const message =
      'action must be one of request/answer/expire and confirmation_id is required';
    const action = await admin.post(HITL, {
      body: { action: 'approve', confirmation_id: 'c' },
    });
    expect(action.status).toBe(400);
    expect(action.body).toEqual({ error: message });
    const missing = await admin.post(HITL, { body: { action: 'request' } });
    expect(missing.body).toEqual({ error: message });
    expect(mock.ctx.state.governance.audit.events).toHaveLength(before);
  });

  it('关闭鉴权的部署：身份恒为 local-admin，body.actor 不生效', async () => {
    await admin.call('PATCH', '/__mock/state/system/', {
      body: { deployment: { authDisabled: true } },
    });
    const anonymous = new Client(mock.app);
    const reply = await anonymous.post(HITL, {
      body: { action: 'request', confirmation_id: 'c-1', actor: 'bot' },
    });
    expect(reply.status).toBe(200);
    expect(lastAudit()?.actor).toBe('local-admin');
    expect(lastAudit()?.actor_level).toBe(3);
  });
});

describe('#61 审计查询：可见范围', () => {
  it('等级 3：旧 Controller 回落本地，全量、新 → 旧', async () => {
    const reply = await admin.get(AUDIT);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toBe('application/json');
    expect(at(reply.body, 'success')).toBe(true);
    expect(at(reply.body, 'source')).toBe('local');
    expect(at(reply.body, 'scope')).toBe('all');
    expect(at(reply.body, 'note')).toBe(
      'Controller 版本暂不支持审计查询，显示本实例本地日志',
    );
    expect(ids(reply.body)).toHaveLength(12);
    expect(ids(reply.body)[0]).toBe('audit-seed-0011');
    expect(ids(reply.body)[11]).toBe('audit-seed-0000');
  });

  it('等级 2：只看到自己的记录（服务端强制，actor 参数无效）', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const reply = await operator.get(`${AUDIT}?actor=admin`);
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'scope')).toBe('self');
    expect(ids(reply.body)).toEqual(['audit-seed-0009', 'audit-seed-0008']);
  });

  it('等级 1：403，体里带观测到的等级', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const reply = await viewer.get(AUDIT);
    expect(reply.status).toBe(403);
    expect(reply.body).toEqual({
      success: false,
      error: '需要审计权限',
      observedLevel: 1,
      requiredLevel: 2,
    });
  });

  it('未登录被守卫 401 拦下', async () => {
    const reply = await new Client(mock.app).get(AUDIT);
    expect(reply.status).toBe(401);
  });
});

describe('#61 审计查询：过滤与校验（本地）', () => {
  it('entityType / from / to 过滤', async () => {
    const workers = await admin.get(`${AUDIT}?entityType=worker`);
    expect(ids(workers.body)).toEqual([
      'audit-seed-0009',
      'audit-seed-0008',
      'audit-seed-0002',
    ]);
    const now = mock.ctx.clock.now();
    const recent = await admin.get(`${AUDIT}?from=${now - 1000 * 1000}`);
    expect(ids(recent.body)).toEqual(['audit-seed-0011', 'audit-seed-0010']);
    const old = await admin.get(`${AUDIT}?to=${now - 400_000 * 1000}`);
    expect(ids(old.body)).toEqual(['audit-seed-0001', 'audit-seed-0000']);
  });

  it('本地查询不带 limit：最多 100 条', async () => {
    for (let index = 0; index < 120; index += 1) {
      await admin.post(HITL, {
        body: { action: 'request', confirmation_id: `c-${index}` },
      });
    }
    const reply = await admin.get(`${AUDIT}?limit=500`);
    expect(ids(reply.body)).toHaveLength(100);
    expect(at(reply.body, 'events', 0, 'entity_name')).toBe('c-119');
  });

  it('参数非法 → 400', async () => {
    const cases: [string, string][] = [
      ['from=abc', 'from 不是合法时间戳'],
      ['to=abc', 'to 不是合法时间戳'],
      ['entityType=robot', 'entityType 非法'],
      ['limit=0', 'limit 必须为正整数'],
      ['limit=-3', 'limit 必须为正整数'],
      ['limit=abc', 'limit 必须为正整数'],
    ];
    const replies = await Promise.all(
      cases.map(([search]) => admin.get(`${AUDIT}?${search}`)),
    );
    expect(replies.map((reply) => reply.status)).toEqual(cases.map(() => 400));
    expect(replies.map((reply) => reply.body)).toEqual(
      cases.map(([, error]) => ({ success: false, error })),
    );
  });

  it('空种子：空列表', async () => {
    await admin.post('/__mock/reset', { body: { seed: 'empty' } });
    const again = await loginAs(mock.app, 'admin');
    const reply = await again.get(AUDIT);
    expect(reply.status).toBe(200);
    expect(list(reply.body, 'events')).toEqual([]);
  });
});

describe('#61 审计查询：Controller 数据面', () => {
  it('controller=ok，等级 3：全部事件、摊平成本地记录的形状', async () => {
    await patchAudit({ controller: 'ok' });
    const reply = await admin.get(AUDIT);
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'source')).toBe('controller');
    expect(at(reply.body, 'scope')).toBe('all');
    expect(at(reply.body, 'team')).toBeUndefined();
    expect(at(reply.body, 'note')).toBeUndefined();
    const events = list(reply.body, 'events');
    expect(events).toHaveLength(4);
    const first = mock.ctx.state.governance.audit.controllerEvents[0];
    const ts = Date.parse(first?.ts ?? '');
    expect(events[0]).toEqual({
      id: `ctrl-0-${ts}`,
      actor: 'admin',
      entity_type: 'human',
      entity_name: 'operator',
      action: 'grant',
      details: 'worker.manage | ∅ → coder | team: alpha',
      severity: 'info',
      timestamp: ts,
      kind: 'capability',
      team: 'alpha',
    });
    expect(at(events[1], 'details')).toBe('2 → 1 | team: alpha');
    expect(at(events[2], 'entity_type')).toBe('worker');
    expect(at(events[2], 'details')).toBe('channel credential rotated: feishu');
    expect(at(events[3], 'entity_type')).toBe('system');
    expect(at(events[3], 'entity_name')).toBe('—');
    expect(at(events[3], 'team')).toBeUndefined();
  });

  it('等级 3 带 team / entityType / limit 过滤', async () => {
    await patchAudit({ controller: 'ok' });
    const beta = await admin.get(`${AUDIT}?team=beta`);
    expect(at(beta.body, 'team')).toBe('beta');
    expect(list(beta.body, 'events').map((event) => at(event, 'kind'))).toEqual(
      ['channel'],
    );
    const humans = await admin.get(`${AUDIT}?entityType=human`);
    expect(list(humans.body, 'events')).toHaveLength(2);
    const limited = await admin.get(`${AUDIT}?limit=1`);
    expect(list(limited.body, 'events')).toHaveLength(1);
  });

  it('等级 2：缺省取第一个可访问团队，scope=team', async () => {
    await patchAudit({ controller: 'ok' });
    const operator = await loginAs(mock.app, 'operator');
    const reply = await operator.get(AUDIT);
    expect(at(reply.body, 'source')).toBe('controller');
    expect(at(reply.body, 'scope')).toBe('team');
    expect(at(reply.body, 'team')).toBe('alpha');
    expect(
      list(reply.body, 'events').map((event) => at(event, 'kind')),
    ).toEqual(['capability', 'approval_level']);
  });

  it('等级 2 读别的团队：Controller 藏成 404 → 回落本地（只有自己的）', async () => {
    await patchAudit({ controller: 'ok' });
    const operator = await loginAs(mock.app, 'operator');
    const reply = await operator.get(`${AUDIT}?team=beta`);
    expect(at(reply.body, 'source')).toBe('local');
    expect(at(reply.body, 'scope')).toBe('self');
    expect(at(reply.body, 'note')).toBe(
      'Controller 版本暂不支持审计查询，显示本实例本地日志',
    );
    expect(ids(reply.body)).toEqual(['audit-seed-0009', 'audit-seed-0008']);
  });

  it('controller 不可达 / 响应无法解析 → 回落本地并带说明', async () => {
    await patchAudit({ controller: 'unparseable' });
    const garbled = await admin.get(AUDIT);
    expect(at(garbled.body, 'source')).toBe('local');
    expect(at(garbled.body, 'note')).toBe(
      'Controller 审计响应无法解析，显示本实例本地日志',
    );
    await controllerDown();
    const down = await admin.get(AUDIT);
    expect(down.status).toBe(200);
    expect(at(down.body, 'note')).toBe('Controller 不可达，显示本实例本地日志');
    expect(ids(down.body)).toHaveLength(12);
    const operator = await loginAs(mock.app, 'operator');
    const scoped = await operator.get(AUDIT);
    expect(at(scoped.body, 'note')).toBe(
      '无法解析你可访问的团队，显示本实例本地日志',
    );
  });

  it('controller 回 5xx → 502，不回落', async () => {
    await patchAudit({ controller: 'error' });
    const reply = await admin.get(AUDIT);
    expect(reply.status).toBe(502);
    expect(reply.body).toEqual({
      success: false,
      source: 'controller',
      error: 'audit store unavailable',
      upstreamStatus: 500,
    });
  });
});

describe('#62 审计写入', () => {
  const event = {
    entity_type: 'worker',
    entity_name: 'coder',
    action: 'manual.note',
    details: '人工备注',
  };

  it('等级 3 写入 → 返回 id；GET 能读到；actor 不可冒名', async () => {
    const reply = await admin.post(AUDIT, {
      body: { ...event, actor: 'mallory', actor_level: 1, severity: 'error' },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ success: true, id: 'audit-000001' });
    const listed = await admin.get(AUDIT);
    expect(at(listed.body, 'events', 0)).toEqual({
      id: 'audit-000001',
      timestamp: mock.ctx.clock.now(),
      actor: 'admin',
      actor_level: 3,
      ...event,
      severity: 'error',
    });
  });

  it('severity 缺省 info；details 不是字符串时不存', async () => {
    await admin.post(AUDIT, { body: { ...event, details: 42 } });
    expect(lastAudit()?.severity).toBe('info');
    expect(lastAudit()?.details).toBeUndefined();
  });

  it('等级 2 / 1 → 403（等级权限的体），并留下拒绝记录', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const reply = await operator.post(AUDIT, { body: event });
    expect(reply.status).toBe(403);
    expect(reply.body).toEqual({
      success: false,
      error: '权限等级 2 不允许 "manage" audit 操作',
      action: 'manage',
      resourceType: 'audit',
      resourceName: 'write',
    });
    expect(lastAudit()).toMatchObject({
      actor: 'operator',
      action: 'rbac.deny.manage',
    });
    const viewer = await loginAs(mock.app, 'viewer');
    const denied = await viewer.post(AUDIT, { body: event });
    expect(denied.status).toBe(403);
  });

  it('请求体校验 → 400，不落库', async () => {
    const before = mock.ctx.state.governance.audit.events.length;
    const cases: [unknown, string][] = [
      ['{oops', '请求体不是合法 JSON'],
      ['42', '请求体必须为对象'],
      ['null', '请求体必须为对象'],
      [{ ...event, entity_type: 'robot' }, 'entity_type 非法'],
      [{ ...event, entity_name: '' }, 'entity_name 必填'],
      [{ ...event, action: 7 }, 'action 必填'],
      [
        { ...event, severity: 'fatal' },
        'severity 非法（仅 info/warning/error）',
      ],
    ];
    const replies = [];
    for (const [body] of cases) {
      replies.push(
        await admin.post(AUDIT, {
          body,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }
    expect(replies.map((reply) => reply.status)).toEqual(cases.map(() => 400));
    expect(replies.map((reply) => reply.body)).toEqual(
      cases.map(([, error]) => ({ success: false, error })),
    );
    expect(mock.ctx.state.governance.audit.events).toHaveLength(before);
  });
});
