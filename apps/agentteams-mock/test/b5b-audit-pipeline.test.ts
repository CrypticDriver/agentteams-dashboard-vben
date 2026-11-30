import type { MockAppInstance } from '../src/app';
import type { MockContext } from '../src/context';
import type { AuditEventRecord } from '../src/state/slices/governance';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HttpError } from '../src/http/errors';
import { proxyAuditPath } from '../src/http/registrar';
import { json } from '../src/http/respond';
import {
  appendAudit,
  auditMutationFromPath,
} from '../src/state/slices/governance';
import { Client as Browser, createTestApp, loginAs } from './helpers';

const FIXED_NOW = Date.parse('2026-01-15T08:00:00.000Z');

/** 一组「一次性」的被标记路由：不依赖其它任务的业务路由。 */
function throwaway(ctx: MockContext): void {
  const ok = { audit: 'proxy' } as const;
  ctx.api.post(
    '/api/agentteams/zz-audit/workers/:name/wake',
    (c) => json(c, { ok: true }),
    ok,
  );
  ctx.api.post(
    '/api/agentteams/zz-audit/workers',
    (c) => json(c, { message: 'exists' }, 409),
    ok,
  );
  ctx.api.put(
    '/api/agentteams/zz-audit/teams/:name',
    (c) => json(c, { ok: true }),
    ok,
  );
  ctx.api.delete(
    '/api/agentteams/zz-audit/humans/:name',
    (c) => c.body(null, 204),
    ok,
  );
  ctx.api.patch(
    '/api/agentteams/zz-audit/things/:id',
    (c) => json(c, { ok: true }),
    ok,
  );
  ctx.api.get(
    '/api/agentteams/zz-audit/things/:id',
    (c) => json(c, { ok: true }),
    ok,
  );
  for (const tail of [
    'probe',
    'presign',
    'test',
    'ensure-ai',
    'login',
    'status',
  ]) {
    ctx.api.post(
      `/api/agentteams/zz-audit/things/${tail}`,
      (c) => json(c, { ok: true }),
      ok,
    );
  }
  ctx.api.post('/api/agentteams/zz-audit/unflagged', (c) =>
    json(c, { ok: true }),
  );
  ctx.api.post(
    '/api/agentteams/zz-audit/gated',
    (c) =>
      ctx.rbac.levelOnly(c, 'update', 'project', 'p1') ?? json(c, { ok: true }),
    ok,
  );
  ctx.api.post(
    '/api/agentteams/zz-audit/gated-worker/:name',
    (c) =>
      ctx.rbac.serverSide(c, 'delete', 'worker', c.req.param('name') ?? '') ??
      json(c, { ok: true }),
    ok,
  );
  ctx.api.post(
    '/api/agentteams/zz-audit/down',
    (c) => ctx.controllerDown(c) ?? json(c, { ok: true }),
    ok,
  );
  ctx.api.post(
    '/api/agentteams/zz-audit/local-400',
    (c) => {
      proxyAuditPath(c, null);
      return json(c, { error: 'bad' }, 400);
    },
    ok,
  );
  ctx.api.post(
    '/api/agentteams/zz-audit/renamed',
    (c) => {
      proxyAuditPath(c, '/api/v1/projects/p1/pause?team=alpha');
      return json(c, { ok: true });
    },
    ok,
  );
  ctx.api.post(
    '/api/agentteams/zz-audit/throws',
    () => {
      throw new HttpError(404, { message: 'not found' });
    },
    ok,
  );
  // 公开前缀：守卫不解析身份，等价源里「没有身份头」。
  ctx.api.post(
    '/api/agentteams/mode/zz-audit/workers/:name/wake',
    (c) => json(c, { ok: true }),
    ok,
  );
}

let mock: MockAppInstance;
let admin: Client;

function events(): AuditEventRecord[] {
  return mock.ctx.state.governance.audit.events;
}

function runtimeEvents(): AuditEventRecord[] {
  return events().filter((event) => !event.id.startsWith('audit-seed-'));
}

beforeEach(async () => {
  mock = createTestApp({ extend: throwaway });
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

describe('auditMutationFromPath（源 proxy-helper 的派生规则）', () => {
  it('实体段 → 单数类型；实体段后多于一段取末段作 action', () => {
    expect(auditMutationFromPath('/api/v1/workers/coder/wake', 'POST')).toEqual(
      { entity_type: 'worker', entity_name: 'coder', action: 'wake' },
    );
    expect(
      auditMutationFromPath('/api/v1/teams/alpha/members/coder', 'DELETE'),
    ).toEqual({ entity_type: 'team', entity_name: 'alpha', action: 'coder' });
  });

  it('实体段后只有名字时按方法派生 create / update / delete', () => {
    expect(auditMutationFromPath('/api/v1/managers/default', 'PUT')).toEqual({
      entity_type: 'manager',
      entity_name: 'default',
      action: 'update',
    });
    expect(auditMutationFromPath('/api/v1/humans/alice', 'PATCH')).toEqual({
      entity_type: 'human',
      entity_name: 'alice',
      action: 'update',
    });
    expect(auditMutationFromPath('/api/v1/humans/alice', 'DELETE')).toEqual({
      entity_type: 'human',
      entity_name: 'alice',
      action: 'delete',
    });
  });

  it('集合路径（实体段后没有名字）与无实体段时 entity_name 是整条路径', () => {
    expect(auditMutationFromPath('/api/v1/workers', 'POST')).toEqual({
      entity_type: 'worker',
      entity_name: '/api/v1/workers',
      action: 'create',
    });
    expect(
      auditMutationFromPath('/api/v1/projects/proj-login/pause', 'POST'),
    ).toEqual({
      entity_type: 'system',
      entity_name: '/api/v1/projects/proj-login/pause',
      action: 'create',
    });
  });

  it('读方法与免记名单返回 null', () => {
    expect(auditMutationFromPath('/api/v1/workers/coder', 'GET')).toBeNull();
    for (const fragment of [
      '/probe',
      '/presign',
      '/test',
      '/ensure-ai',
      '/login',
      '/status',
    ]) {
      expect(
        auditMutationFromPath(`/api/v1/things${fragment}`, 'POST'),
      ).toBeNull();
    }
  });
});

describe('代理写请求自动审计（{ audit: "proxy" }）', () => {
  it('pOST 成功：按上游路径派生，id 由计数器生成、时间取时钟', async () => {
    const reply = await admin.post(
      '/api/agentteams/zz-audit/workers/coder/wake/',
    );
    expect(reply.status).toBe(200);
    expect(runtimeEvents()).toEqual([
      {
        actor: 'admin',
        actor_level: 3,
        entity_type: 'worker',
        entity_name: 'coder',
        action: 'wake',
        details: 'POST /api/v1/zz-audit/workers/coder/wake → upstream 200',
        id: 'audit-000001',
        timestamp: FIXED_NOW,
        severity: 'info',
      },
    ]);
  });

  it('上游路径里的实体段决定类型：workers / teams / humans', async () => {
    mock = createTestApp({
      extend: (ctx) => {
        ctx.api.post(
          '/api/agentteams/workers/:name/zz-wake',
          (c) => json(c, { ok: true }),
          { audit: 'proxy' },
        );
        ctx.api.put(
          '/api/agentteams/teams/:name/zz',
          (c) => json(c, { ok: true }),
          { audit: 'proxy' },
        );
      },
    });
    admin = await loginAs(mock.app, 'admin');
    await admin.post('/api/agentteams/workers/coder/zz-wake/');
    await admin.put('/api/agentteams/teams/alpha/zz/');
    expect(
      runtimeEvents().map((event) => [
        event.entity_type,
        event.entity_name,
        event.action,
        event.details,
      ]),
    ).toEqual([
      [
        'worker',
        'coder',
        'zz-wake',
        'POST /api/v1/workers/coder/zz-wake → upstream 200',
      ],
      ['team', 'alpha', 'zz', 'PUT /api/v1/teams/alpha/zz → upstream 200'],
    ]);
  });

  it('上游 4xx 也记，severity 为 warning；204 记 info', async () => {
    const conflict = await admin.post('/api/agentteams/zz-audit/workers/');
    expect(conflict.status).toBe(409);
    const removed = await admin.delete('/api/agentteams/zz-audit/humans/bob/');
    expect(removed.status).toBe(204);
    expect(
      runtimeEvents().map((event) => [
        event.action,
        event.severity,
        event.details,
      ]),
    ).toEqual([
      ['create', 'warning', 'POST /api/v1/zz-audit/workers → upstream 409'],
      ['delete', 'info', 'DELETE /api/v1/zz-audit/humans/bob → upstream 204'],
    ]);
  });

  it('pUT / PATCH 记 update，GET 不记', async () => {
    await admin.put('/api/agentteams/zz-audit/teams/alpha/');
    await admin.call('PATCH', '/api/agentteams/zz-audit/things/x1/');
    await admin.get('/api/agentteams/zz-audit/things/x1/');
    expect(runtimeEvents().map((event) => event.action)).toEqual([
      'update',
      'update',
    ]);
  });

  it('免记名单：probe / presign / test / ensure-ai / login / status 都不记', async () => {
    for (const tail of [
      'probe',
      'presign',
      'test',
      'ensure-ai',
      'login',
      'status',
    ]) {
      const reply = await admin.post(
        `/api/agentteams/zz-audit/things/${tail}/`,
      );
      expect(reply.status).toBe(200);
    }
    expect(runtimeEvents()).toEqual([]);
  });

  it('没有身份（公开前缀、未登录）不记', async () => {
    const anonymous = new Browser(mock.app);
    const reply = await anonymous.post(
      '/api/agentteams/mode/zz-audit/workers/coder/wake/',
    );
    expect(reply.status).toBe(200);
    expect(runtimeEvents()).toEqual([]);
  });

  it('未登录被守卫 401 拦下的写请求不记', async () => {
    const anonymous = new Browser(mock.app);
    const reply = await anonymous.post(
      '/api/agentteams/zz-audit/workers/coder/wake/',
    );
    expect(reply.status).toBe(401);
    expect(runtimeEvents()).toEqual([]);
  });

  it('没标记的路由不记', async () => {
    await admin.post('/api/agentteams/zz-audit/unflagged/');
    expect(runtimeEvents()).toEqual([]);
  });

  it('controller 不可达（没有上游响应）不记', async () => {
    mock.ctx.state.system.controller.healthy = false;
    const reply = await admin.post('/api/agentteams/zz-audit/down/');
    expect(reply.status).toBe(502);
    expect(runtimeEvents()).toEqual([]);
  });

  it('路由声明没到上游（proxyAuditPath(c, null)）不记', async () => {
    const reply = await admin.post('/api/agentteams/zz-audit/local-400/');
    expect(reply.status).toBe(400);
    expect(runtimeEvents()).toEqual([]);
  });

  it('路由可以改写上游路径（带查询串），entity_name 与 details 都用它', async () => {
    await admin.post('/api/agentteams/zz-audit/renamed/');
    expect(runtimeEvents()).toMatchObject([
      {
        entity_type: 'system',
        entity_name: '/api/v1/projects/p1/pause?team=alpha',
        action: 'create',
        details: 'POST /api/v1/projects/p1/pause?team=alpha → upstream 200',
      },
    ]);
  });

  it('路由抛 HttpError 时按其状态码记', async () => {
    const reply = await admin.post('/api/agentteams/zz-audit/throws/');
    expect(reply.status).toBe(404);
    expect(runtimeEvents()).toMatchObject([
      {
        details: 'POST /api/v1/zz-audit/throws → upstream 404',
        severity: 'warning',
      },
    ]);
  });

  it('故障注入直接回状态码时路由没执行，不记', async () => {
    const rule = await admin.post('/__mock/faults/', {
      body: {
        match: { path: '/api/agentteams/zz-audit/workers/coder/wake' },
        action: 'status',
        status: 503,
        body: { error: 'injected' },
      },
    });
    expect(rule.status).toBeLessThan(300);
    const reply = await admin.post(
      '/api/agentteams/zz-audit/workers/coder/wake/',
    );
    expect(reply.status).toBe(503);
    expect(runtimeEvents()).toEqual([]);
  });

  it('带 basePath 部署时上游路径不含前缀', async () => {
    mock = createTestApp({ basePath: '/dashboard', extend: throwaway });
    admin = await loginAs(mock.app, 'admin');
    const reply = await admin.post(
      '/dashboard/api/agentteams/zz-audit/workers/coder/wake/',
    );
    expect(reply.status).toBe(200);
    expect(runtimeEvents().map((event) => event.details)).toEqual([
      'POST /api/v1/zz-audit/workers/coder/wake → upstream 200',
    ]);
  });
});

describe('权限拒绝审计（盘点 04 §1.2）', () => {
  it('levelOnly 拒绝：403 体不变，追加 rbac.deny.<action>，且不再记代理审计', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const reply = await viewer.post('/api/agentteams/zz-audit/gated/');
    expect(reply.status).toBe(403);
    expect(reply.body).toEqual({
      success: false,
      error: '权限等级 1 不允许 "update" project 操作',
      action: 'update',
      resourceType: 'project',
      resourceName: 'p1',
    });
    expect(runtimeEvents()).toEqual([
      {
        actor: 'viewer',
        actor_level: 1,
        entity_type: 'system',
        entity_name: 'p1',
        action: 'rbac.deny.update',
        details: '权限等级 1 不允许 "update" project 操作',
        severity: 'warning',
        id: 'audit-000001',
        timestamp: FIXED_NOW,
      },
    ]);
  });

  it('serverSide 拒绝：entity_type 取 worker / team，details 是 reason 原文', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const reply = await operator.post(
      '/api/agentteams/zz-audit/gated-worker/coder/',
    );
    expect(reply.status).toBe(403);
    expect(runtimeEvents()).toMatchObject([
      {
        actor: 'operator',
        actor_level: 2,
        entity_type: 'worker',
        entity_name: 'coder',
        action: 'rbac.deny.delete',
        details: '权限等级 2 不允许 "delete" 操作',
        severity: 'warning',
      },
    ]);
  });

  it('放行时只有代理审计，没有拒绝记录', async () => {
    const reply = await admin.post('/api/agentteams/zz-audit/gated/');
    expect(reply.status).toBe(200);
    expect(runtimeEvents().map((event) => event.action)).toEqual(['create']);
  });
});

describe('appendAudit（给显式记审计的路由用）', () => {
  it('id 递增、severity 缺省 info、reset 后计数器归零', () => {
    const first = appendAudit(mock.ctx.state, 1000, {
      actor: 'admin',
      actor_level: 3,
      entity_type: 'system',
      entity_name: 'observability',
      action: 'observability.configure',
    });
    const second = appendAudit(mock.ctx.state, 2000, {
      entity_type: 'worker',
      entity_name: 'coder',
      action: 'x',
      severity: 'error',
    });
    expect(first).toMatchObject({
      id: 'audit-000001',
      timestamp: 1000,
      severity: 'info',
    });
    expect(second).toMatchObject({ id: 'audit-000002', severity: 'error' });
    mock.ctx.reset();
    expect(runtimeEvents()).toEqual([]);
    const again = appendAudit(mock.ctx.state, 3000, {
      entity_type: 'system',
      entity_name: 'x',
      action: 'y',
    });
    expect(again.id).toBe('audit-000001');
  });
});
