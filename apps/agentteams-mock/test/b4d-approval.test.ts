import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bodyOf, createTestApp, loginAs } from './helpers';

const ENDPOINT_MISSING =
  '审批端点未上线（Controller 升级含 #1216 审批端点后自动开放）';
const L2_READ =
  'L2 账号无权限读取（需 L1 管理员凭据；Controller 升级含 #1216 审批端点后自动开放）';
const FORBIDDEN = '无权限设置该级别（L2 不能设 OFF；team leader 只读）';

const approval = (worker: string): string =>
  `/api/agentteams/workers/${worker}/approval/`;

let mock: MockAppInstance;
let admin: Client;
let operator: Client;
let viewer: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
  operator = await loginAs(mock.app, 'operator');
  viewer = await loginAs(mock.app, 'viewer');
});

afterEach(() => {
  mock.ctx.reset();
});

async function patchApproval(worker: string, patch: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/workerRuntime', {
    body: { workers: { [worker]: { approval: patch } } },
  });
  expect(reply.status).toBe(200);
}

async function controllerDown(): Promise<void> {
  await admin.post('/__mock/deployment', {
    body: { controllerHealthy: false },
  });
}

function audits(): string[] {
  return mock.ctx.state.governance.audit.events
    .filter((event) => !event.id.startsWith('audit-seed-'))
    .map((event) => `${event.action} ${event.details}`);
}

describe('读取安全级别', () => {
  it('qwenpaw Worker：缺省 AUTO，来源 controller', async () => {
    const reply = await viewer.get(approval('alpha-lead'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toContain('application/json');
    expect(reply.body).toEqual({
      approval_level: 'AUTO',
      source: 'controller',
    });
    expect(await bodyOf(admin.get(approval('night-owl')))).toEqual({
      approval_level: 'AUTO',
      source: 'controller',
    });
  });

  it('没有审批端点（其它 runtime / 旧 Controller）→ 403 带 l2_hint', async () => {
    const coder = await admin.get(approval('coder'));
    expect(coder.status).toBe(403);
    expect(coder.body).toEqual({
      error: ENDPOINT_MISSING,
      l2_hint: ENDPOINT_MISSING,
    });
    await patchApproval('alpha-lead', { mode: 'endpoint-missing' });
    const old = await operator.get(approval('alpha-lead'));
    expect(old.status).toBe(403);
    expect(old.body).toEqual({
      error: ENDPOINT_MISSING,
      l2_hint: ENDPOINT_MISSING,
    });
  });

  it('非法名 400、不存在 404', async () => {
    const badName = await admin.get(
      '/api/agentteams/workers/bad%20name/approval/',
    );
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({ error: '非法 Worker 名' });
    const ghost = await admin.get(approval('ghost'));
    expect(ghost.status).toBe(404);
    expect(ghost.body).toEqual({ error: 'Worker 不存在或无权限访问' });
  });

  it('controller 不可达：Human 会话 403 提示，控制台会话 404', async () => {
    await controllerDown();
    const human = await operator.get(approval('alpha-lead'));
    expect(human.status).toBe(403);
    expect(human.body).toEqual({ error: L2_READ, l2_hint: L2_READ });
    const consoleUser = await admin.get(approval('alpha-lead'));
    expect(consoleUser.status).toBe(404);
    expect(consoleUser.body).toEqual({ error: '审批端点不可用' });
  });
});

describe('设置安全级别', () => {
  it('l3 保存后读回新值；大小写与空白归一', async () => {
    const saved = await admin.put(approval('alpha-lead'), {
      body: { approval_level: ' strict ' },
    });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({
      ok: true,
      level: 'STRICT',
      verified: 'STRICT',
      source: 'controller',
    });
    expect(await bodyOf(viewer.get(approval('alpha-lead')))).toEqual({
      approval_level: 'STRICT',
      source: 'controller',
    });
    // 别的 Worker 不受影响。
    expect(await bodyOf(viewer.get(approval('night-owl')))).toEqual({
      approval_level: 'AUTO',
      source: 'controller',
    });
    expect(audits()).toEqual([
      'approval PUT /api/v1/workers/alpha-lead/approval → upstream 200',
    ]);
  });

  it('等级：L1 不能写；L2 能写但不能设 OFF；L3 能设 OFF', async () => {
    const byViewer = await viewer.put(approval('alpha-lead'), {
      body: { approval_level: 'SMART' },
    });
    expect(byViewer.status).toBe(403);
    expect(byViewer.body).toEqual({ error: FORBIDDEN });

    const byOperator = await operator.put(approval('alpha-lead'), {
      body: { approval_level: 'SMART' },
    });
    expect(byOperator.status).toBe(200);
    expect(byOperator.body).toEqual({
      ok: true,
      level: 'SMART',
      verified: 'SMART',
      source: 'controller',
    });

    const off = await operator.put(approval('alpha-lead'), {
      body: { approval_level: 'OFF' },
    });
    expect(off.status).toBe(403);
    expect(off.body).toEqual({ error: FORBIDDEN });
    expect(await bodyOf(viewer.get(approval('alpha-lead')))).toEqual({
      approval_level: 'SMART',
      source: 'controller',
    });

    const byAdmin = await admin.put(approval('alpha-lead'), {
      body: { approval_level: 'OFF' },
    });
    expect(byAdmin.status).toBe(200);
    expect(await bodyOf(viewer.get(approval('alpha-lead')))).toEqual({
      approval_level: 'OFF',
      source: 'controller',
    });
  });

  it('入参校验先于一切（本地 400，不记审计）', async () => {
    const badName = await admin.put(
      '/api/agentteams/workers/bad%20name/approval/',
      { body: { approval_level: 'AUTO' } },
    );
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({ error: '非法 Worker 名' });

    const notJson = await admin.put(approval('alpha-lead'), {
      body: 'not json',
      headers: { 'content-type': 'application/json' },
    });
    expect(notJson.status).toBe(400);
    expect(notJson.body).toEqual({ error: '请求体需为 JSON' });

    const badLevel = await viewer.put(approval('ghost'), {
      body: { approval_level: 'YOLO' },
    });
    expect(badLevel.status).toBe(400);
    expect(badLevel.body).toEqual({
      error: 'approval_level 必须是 STRICT / SMART / AUTO / OFF 之一',
    });
    expect(audits()).toEqual([]);
  });

  it('没有审批端点 404：控制台会话多一句 Docker 平面提示', async () => {
    const byAdmin = await admin.put(approval('coder'), {
      body: { approval_level: 'AUTO' },
    });
    expect(byAdmin.status).toBe(404);
    expect(byAdmin.body).toEqual({
      error: `${ENDPOINT_MISSING}；如需旧版通道可启用 AGENTTEAMS_APPROVAL_DOCKER_PLANE=1`,
    });
    const byOperator = await operator.put(approval('coder'), {
      body: { approval_level: 'AUTO' },
    });
    expect(byOperator.status).toBe(404);
    expect(byOperator.body).toEqual({ error: ENDPOINT_MISSING });
  });

  it('不存在 404、Controller 不可达 502、并发冲突 409、回读失败 verified:null', async () => {
    const ghost = await admin.put(approval('ghost'), {
      body: { approval_level: 'AUTO' },
    });
    expect(ghost.status).toBe(404);
    expect(ghost.body).toEqual({ error: 'Worker 不存在或无权限访问' });

    await patchApproval('alpha-lead', { mode: 'conflict' });
    const conflict = await admin.put(approval('alpha-lead'), {
      body: { approval_level: 'STRICT' },
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body).toEqual({
      error: 'Worker 更新中（并发冲突），请稍后重试',
    });
    expect(await bodyOf(admin.get(approval('alpha-lead')))).toEqual({
      approval_level: 'AUTO',
      source: 'controller',
    });

    await patchApproval('alpha-lead', { mode: 'ok', verifiedNull: true });
    expect(
      await bodyOf(
        admin.put(approval('alpha-lead'), {
          body: { approval_level: 'STRICT' },
        }),
      ),
    ).toEqual({
      ok: true,
      level: 'STRICT',
      verified: null,
      source: 'controller',
    });

    await controllerDown();
    const down = await admin.put(approval('alpha-lead'), {
      body: { approval_level: 'AUTO' },
    });
    expect(down.status).toBe(502);
    expect(down.body).toEqual({ error: '设置失败（Controller 502）' });
  });
});
