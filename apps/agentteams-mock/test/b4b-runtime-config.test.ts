import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  bodyOf,
  Client as Browser,
  createTestApp,
  loginAs,
  statusOf,
} from './helpers';

const WORKERS = '/api/agentteams/workers';
const RC = `${WORKERS}/alpha-lead/runtime-config/`;
const RESTART = `${WORKERS}/alpha-lead/runtime-config/restart/`;

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

function put(client: Client, path: string, body: unknown, etag?: string) {
  return client.put(path, {
    body,
    ...(etag === undefined ? {} : { headers: { 'if-match': etag } }),
  });
}

async function setSwitches(switches: Record<string, unknown>): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/workerConfig', {
    body: { switches },
  });
  expect(reply.status).toBe(200);
}

function denied(level: number, action: string, name: string) {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "${action}" 操作`,
    action,
    resourceType: 'worker',
    resourceName: name,
  };
}

describe('runtime-config 读取', () => {
  it('qwenpaw Worker 返回完整配置、ETag 与代理的 no-store 头', async () => {
    const reply = await admin.get(RC);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('etag')).toBe('"rev-1"');
    expect(reply.headers.get('cache-control')).toBe(
      'no-store, no-cache, must-revalidate, proxy-revalidate',
    );
    expect(reply.headers.get('pragma')).toBe('no-cache');
    expect(at(reply.body, 'max_iters')).toBe(40);
    expect(at(reply.body, 'loop', 'iteration')).toEqual({
      enabled: true,
      max_iterations: 40,
    });
    expect(at(reply.body, 'llm_max_qpm')).toBe(600);
    expect(at(reply.body, 'memory_manager_backend')).toBe('remelight');
  });

  it('不是 qwenpaw 的 Worker 回 400，不存在的回 404，名字非法回 BFF 的 400', async () => {
    const wrong = await admin.get(`${WORKERS}/coder/runtime-config/`);
    expect(wrong.status).toBe(400);
    expect(wrong.body).toEqual({
      message: 'runtime-config is only supported for qwenpaw workers',
    });

    const missing = await admin.get(`${WORKERS}/ghost/runtime-config/`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'worker not found' });

    const bad = await admin.get(`${WORKERS}/-bad/runtime-config/`);
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: '非法 Worker 名' });
  });

  it('未登录 401；只读账号也能读', async () => {
    const anonymous = new Browser(mock.app);
    expect(await statusOf(anonymous.get(RC))).toBe(401);
    const viewer = await loginAs(mock.app, 'viewer');
    expect(await statusOf(viewer.get(RC))).toBe(200);
  });
});

describe('runtime-config 保存（If-Match 乐观锁）', () => {
  it('不带 If-Match 回 428，配置不变', async () => {
    const reply = await put(admin, RC, { max_iters: 99 });
    expect(reply.status).toBe(428);
    expect(reply.body).toEqual({
      code: 'precondition_required',
      message: 'If-Match header is required',
    });
    const after = await admin.get(RC);
    expect(at(after.body, 'max_iters')).toBe(40);
    expect(after.headers.get('etag')).toBe('"rev-1"');
  });

  it('保存成功后 ETag 前进、顶层键浅合并（嵌套对象整体替换）、再读就是新值', async () => {
    const saved = await put(
      admin,
      RC,
      { max_iters: 80, loop: { iteration: { max_iterations: 80 } } },
      '"rev-1"',
    );
    expect(saved.status).toBe(200);
    expect(saved.headers.get('etag')).toBe('"rev-2"');
    expect(at(saved.body, 'max_iters')).toBe(80);

    const after = await admin.get(RC);
    expect(after.headers.get('etag')).toBe('"rev-2"');
    expect(at(after.body, 'max_iters')).toBe(80);
    // 提交的顶层键整个换成请求里的值：`loop` 里没带的子键不保留
    // （所以前端先在本地把嵌套对象合并好再发）。
    expect(at(after.body, 'loop')).toEqual({
      iteration: { max_iterations: 80 },
    });
    // 没提交的顶层键保留。
    expect(at(after.body, 'llm_max_qpm')).toBe(600);
  });

  it('嵌套对象与数组都随顶层键整体替换', async () => {
    const saved = await put(
      admin,
      RC,
      {
        light_context_config: {
          tool_result_pruning_config: { exempt_file_extensions: ['.txt'] },
        },
      },
      '"rev-1"',
    );
    expect(
      at(
        saved.body,
        'light_context_config',
        'tool_result_pruning_config',
        'exempt_file_extensions',
      ),
    ).toEqual(['.txt']);
    expect(
      at(
        saved.body,
        'light_context_config',
        'tool_result_pruning_config',
        'pruning_recent_n',
      ),
    ).toBeUndefined();
    // 别的顶层键不受影响。
    expect(at(saved.body, 'max_iters')).toBe(40);
  });

  it('拿旧 ETag 再存回 409，带当前 etag 与配置；用新 ETag 重试成功', async () => {
    await put(admin, RC, { max_iters: 80 }, '"rev-1"');
    const stale = await put(admin, RC, { max_iters: 10 }, '"rev-1"');
    expect(stale.status).toBe(409);
    expect(at(stale.body, 'code')).toBe('conflict');
    expect(at(stale.body, 'etag')).toBe('"rev-2"');
    expect(at(stale.body, 'current', 'max_iters')).toBe(80);
    expect(stale.headers.get('etag')).toBe('"rev-2"');

    const retry = await put(admin, RC, { max_iters: 10 }, '"rev-2"');
    expect(retry.status).toBe(200);
    expect(retry.headers.get('etag')).toBe('"rev-3"');
    expect(at(await bodyOf(admin.get(RC)), 'max_iters')).toBe(10);
  });

  it('请求体不是对象、或带 approval_level 回 400，ETag 不动', async () => {
    const notObject = await put(admin, RC, [1, 2], '"rev-1"');
    expect(notObject.status).toBe(400);
    expect(notObject.body).toEqual({
      message: 'request body must be an object',
    });

    const forbidden = await put(admin, RC, { approval_level: 2 }, '"rev-1"');
    expect(forbidden.status).toBe(400);
    expect(forbidden.body).toEqual({
      message: 'approval_level is not writable via runtime-config',
    });

    const after = await admin.get(RC);
    expect(after.headers.get('etag')).toBe('"rev-1"');
  });

  it('等级门在业务之前：1、2 级 403（体与源一致），3 级放行', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const operator = await loginAs(mock.app, 'operator');

    const level1 = await put(viewer, RC, { max_iters: 1 }, '"rev-1"');
    expect(level1.status).toBe(403);
    expect(level1.body).toEqual(denied(1, 'update', 'alpha-lead'));

    // 不带 If-Match 也先撞等级门，而不是 428。
    const level2 = await put(operator, RC, { max_iters: 1 });
    expect(level2.status).toBe(403);
    expect(level2.body).toEqual(denied(2, 'update', 'alpha-lead'));

    // 名称校验先于等级门。
    const bad = await put(viewer, `${WORKERS}/-bad/runtime-config/`, {});
    expect(bad.status).toBe(400);

    expect(await statusOf(put(admin, RC, { max_iters: 1 }, '"rev-1"'))).toBe(
      200,
    );
  });

  it('各 Worker 的配置互不影响', async () => {
    const patched = await admin.call('PATCH', '/__mock/state/resources', {
      body: {
        workers: {
          'alpha-lead': {
            name: 'alpha-lead',
            role: 'team_leader',
            runtime: 'qwenpaw',
            team: 'alpha',
          },
          'qp-two': { name: 'qp-two', role: '', runtime: 'qwenpaw', team: '' },
        },
      },
    });
    expect(patched.status).toBe(200);
    await put(admin, RC, { max_iters: 80 }, '"rev-1"');

    const other = await admin.get(`${WORKERS}/qp-two/runtime-config/`);
    expect(other.status).toBe(200);
    expect(other.headers.get('etag')).toBe('"rev-1"');
    expect(at(other.body, 'max_iters')).toBe(40);
  });
});

describe('重启使配置生效', () => {
  it('返回 name 与 phase；不存在的 Worker 404', async () => {
    const reply = await admin.post(RESTART);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ name: 'alpha-lead', phase: 'Running' });

    const missing = await admin.post(
      `${WORKERS}/ghost/runtime-config/restart/`,
    );
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'worker not found' });
  });

  it('按 wake 判权：1 级 403，2 级可以重启', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const operator = await loginAs(mock.app, 'operator');

    const level1 = await viewer.post(RESTART);
    expect(level1.status).toBe(403);
    expect(level1.body).toEqual(denied(1, 'wake', 'alpha-lead'));
    expect(await statusOf(operator.post(RESTART))).toBe(200);
  });

  it('restartConflict 开关让指定 Worker 回 409', async () => {
    await setSwitches({ restartConflict: ['alpha-lead'] });
    const reply = await admin.post(RESTART);
    expect(reply.status).toBe(409);
    expect(reply.body).toEqual({ message: 'conflict' });

    await setSwitches({ restartConflict: [] });
    expect(await statusOf(admin.post(RESTART))).toBe(200);
  });
});

describe('controller 不可达', () => {
  it('三个端点都回 502，恢复后数据还在', async () => {
    await admin.call('PATCH', '/__mock/state/system', {
      body: { controller: { healthy: false } },
    });
    const read = await admin.get(RC);
    expect(read.status).toBe(502);
    expect(at(read.body, 'error')).toBe(
      '后端地址全部不可达 (all 1 backend address(es) unreachable)',
    );
    expect(await statusOf(put(admin, RC, { max_iters: 1 }, '"rev-1"'))).toBe(
      502,
    );
    expect(await statusOf(admin.post(RESTART))).toBe(502);

    await admin.call('PATCH', '/__mock/state/system', {
      body: { controller: { healthy: true } },
    });
    const after = await admin.get(RC);
    expect(after.headers.get('etag')).toBe('"rev-1"');
    expect(at(after.body, 'max_iters')).toBe(40);
  });
});
