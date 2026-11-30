import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  bodyOf,
  Client as Browser,
  createTestApp,
  list,
  loginAs,
  mxid,
  roomId,
  statusOf,
  text,
  waitFor,
} from './helpers';

const MANAGERS = '/api/agentteams/managers/';
const manager = (name: string): string => `/api/agentteams/managers/${name}/`;
const sub = (name: string, rest: string): string =>
  `/api/agentteams/managers/${name}/${rest}/`;

const PROXY_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';
const DEFAULT_CONFIG = {
  heartbeatInterval: '15m',
  workerIdleTimeout: '720m',
  notifyChannel: 'admin-dm',
};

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

function deniedLevelOnly(
  level: number,
  action: string,
  resourceType: string,
  name: string,
) {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "${action}" ${resourceType} 操作`,
    action,
    resourceType,
    resourceName: name,
  };
}

async function setSwitches(switches: Record<string, unknown>): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/people', {
    body: { switches },
  });
  expect(reply.status).toBe(200);
}

async function setDeployment(body: Record<string, unknown>): Promise<void> {
  const reply = await admin.post('/__mock/deployment', { body });
  expect(reply.status).toBe(200);
}

async function logMessages(name: string, suffix = ''): Promise<string[]> {
  const body = await bodyOf(admin.get(`${sub(name, 'logs')}${suffix}`));
  return list(body).map((line) => text(line, 'message'));
}

/** 全量日志的最后 `count` 条（不走 `?tail=`，那是被测对象）。 */
async function lastLogs(name: string, count: number): Promise<string[]> {
  const messages = await logMessages(name);
  return messages.slice(-count);
}

describe('managers：列表与详情（03 §8）', () => {
  it('列表：两个 Manager，行字段完整，带代理防缓存头', async () => {
    const reply = await admin.get(MANAGERS);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.headers.get('pragma')).toBe('no-cache');
    const rows = list(reply.body);
    expect(rows.map((row) => text(row, 'name'))).toEqual([
      'default',
      'legacy-mgr',
    ]);
    expect(rows[0]).toEqual({
      name: 'default',
      phase: 'Running',
      state: 'Running',
      model: 'qwen3-max',
      modelProvider: 'qwen',
      runtime: 'openclaw',
      image: 'agentteams/manager:1.4.1',
      matrixUserID: at(rows[0], 'matrixUserID'),
      roomID: at(rows[0], 'roomID'),
      version: '1.4.1',
      message: 'ready',
      welcomeSent: true,
    });
    expect(text(rows[0], 'matrixUserID')).toMatch(/^@.+:.+$/);
    expect(text(rows[0], 'roomID')).toMatch(/^!.+:.+$/);
    expect(rows[1]).toEqual({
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
    });
    // 不带尾斜杠也是同一条路由。
    expect(await statusOf(admin.get('/api/agentteams/managers'))).toBe(200);
  });

  it('详情：default 回显 spec；legacy-mgr 只有行字段；不存在 404 {message}', async () => {
    const reply = await admin.get(manager('default'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(at(reply.body, 'name')).toBe('default');
    expect(at(reply.body, 'soul')).toContain('Manager');
    expect(at(reply.body, 'agents')).toContain('# AGENTS');
    expect(at(reply.body, 'skills')).toEqual(['team-dispatch']);
    expect(at(reply.body, 'mcpServers')).toEqual([
      { name: 'ctx7', url: 'http://mcp', transport: 'http' },
    ]);
    expect(at(reply.body, 'env')).toEqual({ A: '1' });
    expect(at(reply.body, 'config')).toEqual(DEFAULT_CONFIG);

    const legacy = await bodyOf(admin.get(manager('legacy-mgr')));
    expect(at(legacy, 'runtime')).toBe('copaw');
    for (const key of ['soul', 'agents', 'skills', 'mcpServers', 'env']) {
      expect(legacy).not.toHaveProperty(key);
    }
    expect(legacy).not.toHaveProperty('config');

    const missing = await admin.get(manager('nobody'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'manager nobody not found' });
  });

  it('只读账号也能读列表 / 详情 / model-status / plugins', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    expect(await statusOf(viewer.get(MANAGERS))).toBe(200);
    expect(await statusOf(viewer.get(manager('default')))).toBe(200);
    expect(await statusOf(viewer.get(sub('default', 'model-status')))).toBe(
      200,
    );
    expect(await statusOf(viewer.get(sub('default', 'plugins')))).toBe(200);
  });
});

describe('managers：创建（POST）', () => {
  it('创建 → 201，列表 / 详情立刻可见，Pending 过一会儿变 Running 并写启动日志', async () => {
    await setSwitches({ transitionDelayMs: 20 });
    const reply = await admin.post(MANAGERS, {
      body: {
        name: 'ops',
        model: ' gpt-4o ',
        runtime: 'hermes',
        soul: '运维 Manager',
        skills: ['a', 'b'],
        env: { REGION: 'eu', COUNT: 3 },
        config: { heartbeatInterval: '5m' },
      },
    });
    expect(reply.status).toBe(201);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.body).toEqual({
      name: 'ops',
      phase: 'Pending',
      state: 'Running',
      model: 'gpt-4o',
      runtime: 'hermes',
      image: 'agentteams/manager:1.4.1',
      matrixUserID: mxid('manager-ops'),
      roomID: roomId('manager-ops'),
      version: '1.4.1',
      message: 'provisioning',
      welcomeSent: false,
      soul: '运维 Manager',
      agents: '',
      skills: ['a', 'b'],
      mcpServers: [],
      env: { REGION: 'eu' },
      // 只回显给过的键，不补默认值。
      config: { heartbeatInterval: '5m' },
    });

    const names = list(await bodyOf(admin.get(MANAGERS))).map((row) =>
      text(row, 'name'),
    );
    expect(names).toEqual(['default', 'legacy-mgr', 'ops']);
    expect(await bodyOf(admin.get(manager('ops')))).toEqual(reply.body);
    expect(await logMessages('ops')).toEqual(['manager container created']);
    expect(await bodyOf(admin.get(sub('ops', 'plugins')))).toEqual([]);

    await waitFor(
      () => mock.ctx.state.people.managers.ops?.phase === 'Running',
    );
    const detail = await bodyOf(admin.get(manager('ops')));
    expect(at(detail, 'message')).toBe('ready');
    expect(at(detail, 'welcomeSent')).toBe(true);
    expect(await logMessages('ops')).toEqual([
      'manager container created',
      'manager booted',
    ]);
  });

  it('只给 name：模型为空，model-status 报未配置', async () => {
    const reply = await admin.post(MANAGERS, { body: { name: 'bare' } });
    expect(reply.status).toBe(201);
    expect(at(reply.body, 'model')).toBe('');
    expect(at(reply.body, 'runtime')).toBe('openclaw');
    expect(reply.body).not.toHaveProperty('modelProvider');
    expect(at(reply.body, 'config')).toEqual({});
    expect(await bodyOf(admin.get(sub('bare', 'model-status')))).toEqual({
      configured: false,
      model: '',
    });
  });

  it('校验：缺 name / 非法 name / 重名 / 非对象', async () => {
    const cases: [unknown, number, string][] = [
      [{}, 400, 'name is required'],
      [{ name: ' ' }, 400, 'name is required'],
      [{ name: 'a/b' }, 400, 'invalid manager name: a/b'],
      [{ name: '.hidden' }, 400, 'invalid manager name: .hidden'],
      [{ name: 'default' }, 409, 'manager default already exists'],
    ];
    const seen: [number, unknown][] = [];
    for (const [body] of cases) {
      const reply = await admin.post(MANAGERS, { body });
      seen.push([reply.status, reply.body]);
    }
    expect(seen).toEqual(
      cases.map(([, status, message]) => [status, { message }]),
    );
    const garbage = await admin.post(MANAGERS, {
      body: 'not json',
      headers: { 'content-type': 'application/json' },
    });
    expect(garbage.status).toBe(400);
    expect(garbage.body).toEqual({ message: 'invalid request body' });
    expect(list(await bodyOf(admin.get(MANAGERS)))).toHaveLength(2);
  });
});

describe('managers：更新（PUT）', () => {
  it('行字段：model 去空格、modelProvider 空串删除、runtime / image 非空才生效；读回一致', async () => {
    const reply = await admin.put(manager('default'), {
      body: {
        model: ' gpt-4o ',
        modelProvider: '',
        runtime: '',
        image: 'agentteams/manager:1.4.2',
        // 只读键不生效。
        name: 'renamed',
        phase: 'Failed',
        version: '9.9.9',
      },
    });
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    const detail = await bodyOf(admin.get(manager('default')));
    expect(reply.body).toEqual(detail);
    expect(at(detail, 'name')).toBe('default');
    expect(at(detail, 'model')).toBe('gpt-4o');
    expect(detail).not.toHaveProperty('modelProvider');
    expect(at(detail, 'runtime')).toBe('openclaw');
    expect(at(detail, 'image')).toBe('agentteams/manager:1.4.2');
    expect(at(detail, 'phase')).toBe('Running');
    expect(at(detail, 'version')).toBe('1.4.1');
    expect(mock.ctx.state.people.managers).not.toHaveProperty('renamed');

    expect(await bodyOf(admin.get(sub('default', 'model-status')))).toEqual({
      configured: true,
      model: 'gpt-4o',
    });
    const row = list(await bodyOf(admin.get(MANAGERS))).find(
      (r) => at(r, 'name') === 'default',
    );
    expect(at(row, 'model')).toBe('gpt-4o');
    expect(await lastLogs('default', 1)).toEqual(['model changed to gpt-4o']);
  });

  it('运行时升级（copaw → openclaw）与期望态：state 写入，phase 不变', async () => {
    const upgraded = await admin.put(manager('legacy-mgr'), {
      body: { runtime: 'openclaw', model: 'gpt-4o' },
    });
    expect(upgraded.status).toBe(200);
    expect(at(upgraded.body, 'runtime')).toBe('openclaw');
    expect(at(upgraded.body, 'model')).toBe('gpt-4o');
    expect(at(upgraded.body, 'phase')).toBe('Failed');

    const slept = await admin.put(manager('default'), {
      body: { state: 'Sleeping' },
    });
    expect(slept.status).toBe(200);
    const detail = await bodyOf(admin.get(manager('default')));
    expect(at(detail, 'state')).toBe('Sleeping');
    expect(at(detail, 'phase')).toBe('Running');
    expect(await lastLogs('default', 1)).toEqual([
      'desired state changed to Sleeping',
    ]);

    const invalid = await admin.put(manager('default'), {
      body: { state: 'Dancing' },
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({
      message: 'state must be Running, Sleeping or Stopped',
    });
    expect(at(await bodyOf(admin.get(manager('default'))), 'state')).toBe(
      'Sleeping',
    );
  });

  it('spec 字段：soul / agents 空串不清除；skills / mcpServers / env 整体替换；config 整对象替换、空值的键去掉（不补默认值）', async () => {
    const before = await bodyOf(admin.get(manager('default')));
    const reply = await admin.put(manager('default'), {
      body: {
        soul: '',
        agents: '# 新的 AGENTS',
        skills: [],
        mcpServers: [{ name: 'gh', url: 'http://gh', transport: 'sse' }, 'x'],
        env: { B: '2', N: 5 },
        config: {
          heartbeatInterval: '30m',
          workerIdleTimeout: '',
          notifyChannel: '  ',
        },
      },
    });
    expect(reply.status).toBe(200);
    const detail = await bodyOf(admin.get(manager('default')));
    expect(reply.body).toEqual(detail);
    expect(at(detail, 'soul')).toBe(at(before, 'soul'));
    expect(at(detail, 'agents')).toBe('# 新的 AGENTS');
    expect(at(detail, 'skills')).toEqual([]);
    expect(at(detail, 'mcpServers')).toEqual([
      { name: 'gh', url: 'http://gh', transport: 'sse' },
    ]);
    expect(at(detail, 'env')).toEqual({ B: '2' });
    expect(at(detail, 'config')).toEqual({ heartbeatInterval: '30m' });

    // 缺省键不动。
    const partial = await admin.put(manager('default'), {
      body: { soul: '新的灵魂' },
    });
    expect(at(partial.body, 'soul')).toBe('新的灵魂');
    expect(at(partial.body, 'env')).toEqual({ B: '2' });
    expect(at(partial.body, 'skills')).toEqual([]);
    expect(at(partial.body, 'model')).toBe('qwen3-max');
  });

  it('不回显 spec 的 Manager：PUT 成功但 spec 字段不保存', async () => {
    const reply = await admin.put(manager('legacy-mgr'), {
      body: { soul: 'x', env: { A: '1' }, skills: ['s'] },
    });
    expect(reply.status).toBe(200);
    for (const key of ['soul', 'env', 'skills']) {
      expect(reply.body).not.toHaveProperty(key);
    }
    expect(mock.ctx.state.people.managerSpecs).not.toHaveProperty([
      'legacy-mgr',
    ]);
  });

  it('校验：不存在 404、非对象 400', async () => {
    const missing = await admin.put(manager('nobody'), { body: {} });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'manager nobody not found' });
    const garbage = await admin.put(manager('default'), {
      body: '[1]',
      headers: { 'content-type': 'application/json' },
    });
    expect(garbage.status).toBe(400);
    expect(garbage.body).toEqual({ message: 'invalid request body' });
  });
});

describe('managers：删除（DELETE）', () => {
  it('删除 → 204 空体，发出 manager.deleted，所有子资源跟着 404', async () => {
    const events: string[] = [];
    mock.ctx.events.on('manager.deleted', ({ name }) => {
      events.push(name);
    });
    const reply = await admin.delete(manager('default'));
    expect(reply.status).toBe(204);
    expect(reply.text).toBe('');
    expect(events).toEqual(['default']);

    const names = list(await bodyOf(admin.get(MANAGERS))).map((row) =>
      text(row, 'name'),
    );
    expect(names).toEqual(['legacy-mgr']);
    expect(await statusOf(admin.get(manager('default')))).toBe(404);
    expect(await statusOf(admin.get(sub('default', 'model-status')))).toBe(404);
    expect(await statusOf(admin.get(sub('default', 'plugins')))).toBe(404);
    expect(await statusOf(admin.get(sub('default', 'logs')))).toBe(404);
    expect(await statusOf(admin.post(sub('default', 'restart')))).toBe(404);
    expect(await statusOf(admin.post(sub('default', 'gateway-probe')))).toBe(
      404,
    );

    const again = await admin.delete(manager('default'));
    expect(again.status).toBe(404);
    expect(again.body).toEqual({ message: 'manager default not found' });
  });
});

describe('managers：gateway-probe 与 model-status', () => {
  it('探测成功；未配模型的失败不在客户端重试集合里', async () => {
    const ok = await admin.post(sub('default', 'gateway-probe'));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(ok.body).toEqual({ success: true });

    const unset = await admin.post(sub('legacy-mgr', 'gateway-probe'));
    expect(unset.status).toBe(200);
    expect(unset.body).toEqual({
      success: false,
      message: 'manager model is not configured',
    });

    expect(await bodyOf(admin.get(sub('default', 'model-status')))).toEqual({
      configured: true,
      model: 'qwen3-max',
    });
    const missing = await admin.get(sub('nobody', 'model-status'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'manager nobody not found' });
  });

  it('开关 probeFailuresAfterModelChange：换模型后先失败 N 次（HTTP 503）再成功', async () => {
    await setSwitches({ probeFailuresAfterModelChange: 2 });
    // 没换模型：不触发。
    await admin.put(manager('default'), { body: { soul: 'same model' } });
    expect(
      at(await bodyOf(admin.post(sub('default', 'gateway-probe'))), 'success'),
    ).toBe(true);

    await admin.put(manager('default'), { body: { model: 'gpt-4o' } });
    const seen: unknown[] = [];
    for (let i = 0; i < 4; i += 1) {
      seen.push(await bodyOf(admin.post(sub('default', 'gateway-probe'))));
    }
    const failure = { success: false, message: 'gateway returned HTTP 503' };
    expect(seen).toEqual([
      failure,
      failure,
      { success: true },
      { success: true },
    ]);
  });

  it('gateway-probe 是 level-only 守卫：1 / 2 级 403（文案带资源类型），l1（3 级）放行', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const low = await viewer.post(sub('default', 'gateway-probe'));
    expect(low.status).toBe(403);
    expect(low.body).toEqual(
      deniedLevelOnly(1, 'update', 'gateway.consumer', 'default'),
    );
    const operator = await loginAs(mock.app, 'operator');
    const mid = await operator.post(sub('default', 'gateway-probe'));
    expect(mid.status).toBe(403);
    expect(mid.body).toEqual(
      deniedLevelOnly(2, 'update', 'gateway.consumer', 'default'),
    );
    const l1 = await loginAs(mock.app, 'l1', 'l1pass');
    expect(await statusOf(l1.post(sub('default', 'gateway-probe')))).toBe(200);
  });
});

describe('managers：插件', () => {
  it('列表：数组；没有模块读端点的 Manager 404（客户端显示「控制器不支持」）', async () => {
    const reply = await admin.get(sub('default', 'plugins'));
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual([
      { id: 'teamharness', version: '0.1.0', enabled: true, loaded: true },
    ]);
    const legacy = await admin.get(sub('legacy-mgr', 'plugins'));
    expect(legacy.status).toBe(404);
    expect(legacy.body).toEqual({ message: 'not found' });
    const missing = await admin.get(sub('nobody', 'plugins'));
    expect(missing.body).toEqual({ message: 'manager nobody not found' });
  });

  it('安装新插件 → 列表读回；升级已有插件带 previous_version；写日志', async () => {
    const fresh = await admin.post(sub('default', 'plugins/install'), {
      body: { module: 'memory-plus', version: '2.0.0' },
    });
    expect(fresh.status).toBe(200);
    expect(fresh.body).toEqual({
      installed: true,
      loaded: true,
      updated: ['default'],
      target_version: '2.0.0',
    });
    const upgrade = await admin.post(sub('default', 'plugins/install'), {
      body: { module: 'teamharness', version: '0.2.0' },
    });
    expect(upgrade.body).toEqual({
      installed: true,
      loaded: true,
      updated: ['default'],
      previous_version: '0.1.0',
      target_version: '0.2.0',
    });
    const noVersion = await admin.post(sub('default', 'plugins/install'), {
      body: { module: 'plain' },
    });
    expect(noVersion.body).toEqual({
      installed: true,
      loaded: true,
      updated: ['default'],
    });

    expect(await bodyOf(admin.get(sub('default', 'plugins')))).toEqual([
      { id: 'teamharness', version: '0.2.0', enabled: true, loaded: true },
      { id: 'memory-plus', version: '2.0.0', enabled: true, loaded: true },
      { id: 'plain', enabled: true, loaded: true },
    ]);
    expect(await lastLogs('default', 3)).toEqual([
      'plugin memory-plus@2.0.0 installed',
      'plugin teamharness@0.2.0 installed',
      'plugin plain installed',
    ]);
  });

  it('安装校验：缺 module 400、非对象 400、无插件表 404、不存在 404', async () => {
    const empty = await admin.post(sub('default', 'plugins/install'), {
      body: { module: ' ' },
    });
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({ message: 'module is required' });
    const garbage = await admin.post(sub('default', 'plugins/install'));
    expect(garbage.status).toBe(400);
    expect(garbage.body).toEqual({ message: 'invalid request body' });
    const legacy = await admin.post(sub('legacy-mgr', 'plugins/install'), {
      body: { module: 'x' },
    });
    expect(legacy.status).toBe(404);
    expect(legacy.body).toEqual({ message: 'not found' });
    const missing = await admin.post(sub('nobody', 'plugins/install'), {
      body: { module: 'x' },
    });
    expect(missing.status).toBe(404);
    expect(
      list(await bodyOf(admin.get(sub('default', 'plugins')))),
    ).toHaveLength(1);
  });
});

describe('managers：重启与日志', () => {
  it('日志：种子 5 行（Docker 纳秒时间戳、level 恒为 info），tail 截尾，非法 tail 回默认；没有代理头', async () => {
    const reply = await admin.get(sub('default', 'logs'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('pragma')).toBeNull();
    const lines = list(reply.body);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toEqual({
      timestamp: '2026-01-15T06:00:00.000000000Z',
      level: 'info',
      component: 'default',
      message: 'manager booted',
    });
    expect(lines.at(-1)).toEqual({
      timestamp: '2026-01-15T07:59:00.000000000Z',
      level: 'info',
      component: 'default',
      message: 'heartbeat ok (2 teams, 5 workers)',
    });

    expect(await logMessages('default', '?tail=2')).toEqual([
      'dispatch failed: team beta has no ready leader',
      'heartbeat ok (2 teams, 5 workers)',
    ]);
    expect(await logMessages('default', '?tail=abc')).toHaveLength(5);
    expect(await logMessages('default', '?tail=-3')).toHaveLength(5);
    expect(await logMessages('default', '?tail=99999')).toHaveLength(5);
  });

  it('重启 → {success:true}，phase 先 Pending 再回 Running，日志追加两行并能读到', async () => {
    await setSwitches({ transitionDelayMs: 20 });
    const reply = await admin.post(sub('default', 'restart'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.body).toEqual({ success: true });
    expect(at(await bodyOf(admin.get(manager('default'))), 'phase')).toBe(
      'Pending',
    );
    expect(await logMessages('default')).toHaveLength(6);
    expect(await lastLogs('default', 1)).toEqual([
      'restart requested by admin',
    ]);

    await waitFor(
      () => mock.ctx.state.people.managers.default?.phase === 'Running',
    );
    const lines = list(await bodyOf(admin.get(sub('default', 'logs'))));
    expect(lines).toHaveLength(7);
    expect(lines.at(-1)).toEqual({
      timestamp: at(lines.at(-1), 'timestamp'),
      level: 'info',
      component: 'default',
      message: 'manager booted',
    });
    expect(await logMessages('default', '?tail=1')).toEqual(['manager booted']);
  });

  it('重启 Failed 的 Manager：回到 Failed；没有日志表的不写日志', async () => {
    await setSwitches({ transitionDelayMs: 20 });
    const reply = await admin.post(sub('legacy-mgr', 'restart'));
    expect(reply.body).toEqual({ success: true });
    expect(mock.ctx.state.people.managers['legacy-mgr']?.phase).toBe('Pending');
    await waitFor(
      () => mock.ctx.state.people.managers['legacy-mgr']?.phase === 'Failed',
    );
    expect(mock.ctx.state.people.managerLogs).not.toHaveProperty([
      'legacy-mgr',
    ]);
  });

  it('非法名字：重启 / 日志都是 BFF 本地 400（先于 RBAC）；不存在的 Manager 404', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const restart = await viewer.post(sub('.hidden', 'restart'));
    expect(restart.status).toBe(400);
    expect(restart.body).toEqual({ error: '非法 Manager 名' });
    expect(restart.headers.get('pragma')).toBeNull();
    const logs = await viewer.get(sub('-x', 'logs'));
    expect(logs.status).toBe(400);
    expect(logs.body).toEqual({ error: '非法 Manager 名' });

    const missing = await admin.post(sub('nobody', 'restart'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'manager nobody not found' });
  });

  it('日志：容器不存在 404（Docker 文案，default 用共享容器名）', async () => {
    const legacy = await admin.get(sub('legacy-mgr', 'logs'));
    expect(legacy.status).toBe(404);
    expect(legacy.body).toEqual({
      error: 'Docker API 404: No such container: agentteams-manager-legacy-mgr',
    });
    await admin.delete(manager('default'));
    const gone = await admin.get(sub('default', 'logs'));
    expect(gone.body).toEqual({
      error: 'Docker API 404: No such container: agentteams-manager',
    });
  });

  it('日志是 level-only 守卫（manage container-log）：1 / 2 级 403', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const low = await viewer.get(sub('default', 'logs'));
    expect(low.status).toBe(403);
    expect(low.body).toEqual(
      deniedLevelOnly(1, 'manage', 'container-log', 'default'),
    );
    const operator = await loginAs(mock.app, 'operator');
    const mid = await operator.get(sub('default', 'logs'));
    expect(mid.status).toBe(403);
    expect(mid.body).toEqual(
      deniedLevelOnly(2, 'manage', 'container-log', 'default'),
    );
  });
});

describe('managers：外部 Higress 模式的两道守卫（03 §1.10）', () => {
  const PROVIDER_REJECTED =
    'External Higress mode uses the request model alias. Remove modelProvider and configure the model alias on an available Higress AI Route.';

  it('内嵌模式：不拦，modelProvider 与任意别名都能写', async () => {
    const reply = await admin.put(manager('default'), {
      body: { model: 'whatever', modelProvider: 'qwen' },
    });
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'model')).toBe('whatever');
  });

  it('外部模式：带 modelProvider 409；别名没有可用绑定 409；有绑定的别名放行', async () => {
    await setDeployment({ higressAdapterMode: 'external' });

    const provider = await admin.put(manager('default'), {
      body: { model: 'gpt-4o', modelProvider: 'qwen' },
    });
    expect(provider.status).toBe(409);
    expect(provider.body).toEqual({ error: PROVIDER_REJECTED });
    expect(provider.headers.get('pragma')).toBeNull();

    const unbound = await admin.put(manager('default'), {
      body: { model: 'no-such-alias' },
    });
    expect(unbound.status).toBe(409);
    expect(unbound.body).toEqual({
      error:
        'Request model alias "no-such-alias" has no available external Higress binding',
    });
    expect(at(await bodyOf(admin.get(manager('default'))), 'model')).toBe(
      'qwen3-max',
    );

    const bound = await admin.put(manager('default'), {
      body: { model: 'gpt-4o' },
    });
    expect(bound.status).toBe(200);
    expect(at(bound.body, 'model')).toBe('gpt-4o');

    // 不带 model / modelProvider 的请求不过守卫。
    expect(
      await statusOf(admin.put(manager('default'), { body: { soul: 'x' } })),
    ).toBe(200);
    expect(
      await statusOf(
        admin.put(manager('default'), { body: { modelProvider: ' ' } }),
      ),
    ).toBe(200);

    // POST 同样两道守卫。
    const createProvider = await admin.post(MANAGERS, {
      body: { name: 'ext', modelProvider: 'qwen' },
    });
    expect(createProvider.status).toBe(409);
    expect(createProvider.body).toEqual({ error: PROVIDER_REJECTED });
    const createUnbound = await admin.post(MANAGERS, {
      body: { name: 'ext', model: 'no-such-alias' },
    });
    expect(createUnbound.status).toBe(409);
    const created = await admin.post(MANAGERS, {
      body: { name: 'ext', model: 'gpt-4o' },
    });
    expect(created.status).toBe(201);
    expect(list(await bodyOf(admin.get(MANAGERS)))).toHaveLength(3);
  });

  it('外部模式：没有 Higress Console 会话（_hi_sess）→ 503', async () => {
    await setDeployment({ higressAdapterMode: 'external' });
    const session = admin.cookie('at_dash_sess') ?? '';
    const reply = await admin.put(manager('default'), {
      body: { model: 'gpt-4o' },
      headers: { cookie: `at_dash_sess=${session}` },
    });
    expect(reply.status).toBe(503);
    expect(reply.body).toEqual({
      error:
        'External Higress model bindings are unavailable; verify the Console session and configuration',
    });
    expect(at(await bodyOf(admin.get(manager('default'))), 'model')).toBe(
      'qwen3-max',
    );
  });

  it('外部模式：RBAC 先于守卫（低等级账号拿到的是 403 而不是 409）', async () => {
    // 外部模式下登录走另一条轨道，先登录再切模式。
    const operator = await loginAs(mock.app, 'operator');
    await setDeployment({ higressAdapterMode: 'external' });
    const reply = await operator.put(manager('default'), {
      body: { modelProvider: 'qwen' },
    });
    expect(reply.status).toBe(403);
  });
});

describe('managers：权限与环境', () => {
  it('1 级账号：写操作 403，body 与源逐字一致，状态不变', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const create = await viewer.post(MANAGERS, { body: { name: 'eve' } });
    expect(create.status).toBe(403);
    expect(create.body).toEqual(denied(1, 'create', '*'));
    const put = await viewer.put(manager('default'), { body: { soul: 'x' } });
    expect(put.status).toBe(403);
    expect(put.body).toEqual(denied(1, 'update', 'default'));
    const remove = await viewer.delete(manager('default'));
    expect(remove.status).toBe(403);
    expect(remove.body).toEqual(denied(1, 'delete', 'default'));
    const install = await viewer.post(sub('default', 'plugins/install'), {
      body: { module: 'x' },
    });
    expect(install.status).toBe(403);
    expect(install.body).toEqual(denied(1, 'update', 'default'));
    const restart = await viewer.post(sub('default', 'restart'));
    expect(restart.status).toBe(403);
    expect(restart.body).toEqual(denied(1, 'update', 'default'));

    expect(list(await bodyOf(admin.get(MANAGERS)))).toHaveLength(2);
    expect(await logMessages('default')).toHaveLength(5);
    expect(
      list(await bodyOf(admin.get(sub('default', 'plugins')))),
    ).toHaveLength(1);
  });

  it('2 级账号：同样不能写；3 级 Matrix 账号（l1）可以', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const create = await operator.post(MANAGERS, { body: { name: 'eve' } });
    expect(create.status).toBe(403);
    expect(create.body).toEqual(denied(2, 'create', '*'));
    const put = await operator.put(manager('default'), { body: {} });
    expect(put.body).toEqual(denied(2, 'update', 'default'));
    const remove = await operator.delete(manager('default'));
    expect(remove.body).toEqual(denied(2, 'delete', 'default'));
    const install = await operator.post(sub('default', 'plugins/install'), {
      body: { module: 'x' },
    });
    expect(install.body).toEqual(denied(2, 'update', 'default'));
    const restart = await operator.post(sub('default', 'restart'));
    expect(restart.body).toEqual(denied(2, 'update', 'default'));
    // RBAC 先于存在性。
    expect(await statusOf(operator.delete(manager('nobody')))).toBe(403);

    const l1 = await loginAs(mock.app, 'l1', 'l1pass');
    expect(await statusOf(l1.post(MANAGERS, { body: { name: 'eve' } }))).toBe(
      201,
    );
    expect(await statusOf(l1.post(sub('eve', 'restart')))).toBe(200);
    expect(await statusOf(l1.get(sub('eve', 'logs')))).toBe(200);
    expect(await statusOf(l1.delete(manager('eve')))).toBe(204);
  });

  it('未登录 401', async () => {
    const anonymous = new Browser(mock.app);
    const cases: [string, string][] = [
      ['GET', MANAGERS],
      ['POST', MANAGERS],
      ['GET', manager('default')],
      ['PUT', manager('default')],
      ['DELETE', manager('default')],
      ['POST', sub('default', 'gateway-probe')],
      ['GET', sub('default', 'model-status')],
      ['GET', sub('default', 'plugins')],
      ['POST', sub('default', 'plugins/install')],
      ['POST', sub('default', 'restart')],
      ['GET', sub('default', 'logs')],
    ];
    const seen: [number, unknown][] = [];
    for (const [method, path] of cases) {
      const reply = await anonymous.call(method, path);
      seen.push([reply.status, reply.body]);
    }
    expect(seen).toEqual(cases.map(() => [401, { error: 'Unauthorized' }]));
  });

  it('controller 不可达：透传路由 502；日志路由 502 {error:"fetch failed"}', async () => {
    await setDeployment({ controllerHealthy: false });
    expect(await statusOf(admin.get(MANAGERS))).toBe(502);
    expect(await statusOf(admin.get(manager('default')))).toBe(502);
    expect(await statusOf(admin.post(MANAGERS, { body: { name: 'x' } }))).toBe(
      502,
    );
    expect(await statusOf(admin.put(manager('default'), { body: {} }))).toBe(
      502,
    );
    expect(await statusOf(admin.delete(manager('default')))).toBe(502);
    expect(await statusOf(admin.post(sub('default', 'gateway-probe')))).toBe(
      502,
    );
    expect(await statusOf(admin.get(sub('default', 'model-status')))).toBe(502);
    expect(await statusOf(admin.get(sub('default', 'plugins')))).toBe(502);
    expect(
      await statusOf(
        admin.post(sub('default', 'plugins/install'), {
          body: { module: 'x' },
        }),
      ),
    ).toBe(502);
    expect(await statusOf(admin.post(sub('default', 'restart')))).toBe(502);
    const logs = await admin.get(sub('default', 'logs'));
    expect(logs.status).toBe(502);
    expect(logs.body).toEqual({ error: 'fetch failed' });
    expect(mock.ctx.state.people.managers).toHaveProperty('default');
    expect(mock.ctx.state.people.managers.default?.phase).toBe('Running');
  });

  it('seed: "empty"：没有 Manager，创建之后才出现', async () => {
    await admin.post('/__mock/reset', { body: { seed: 'empty' } });
    admin = await loginAs(mock.app, 'admin');
    expect(await bodyOf(admin.get(MANAGERS))).toEqual([]);
    expect(await statusOf(admin.get(manager('default')))).toBe(404);
    expect(
      await statusOf(admin.post(MANAGERS, { body: { name: 'default' } })),
    ).toBe(201);
    expect(await logMessages('default')).toEqual(['manager container created']);
  });
});
