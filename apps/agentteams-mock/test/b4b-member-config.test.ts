import type { MockAppInstance } from '../src/app';
import type { Client, Reply } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  bodyOf,
  createTestApp,
  list,
  loginAs,
  statusOf,
  text,
} from './helpers';

const API = '/api/agentteams';
const config = (name: string): string => `${API}/members/${name}/config/`;
const CODER = config('coder');
const ROLLBACK = `${API}/members/coder/config/rollback/`;

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

/** 保存一个 patch；`rev` 给了就带 `?if-rev=`。 */
function save(patch: unknown, rev?: string, path = CODER): Promise<Reply> {
  const suffix = rev === undefined ? '' : `?if-rev=${rev}`;
  return admin.put(`${path}${suffix}`, { body: { patch } });
}

function rollback(rev: string): Promise<Reply> {
  return admin.post(`${ROLLBACK}?rev=${rev}`);
}

async function setSwitches(switches: Record<string, unknown>): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/workerConfig', {
    body: { switches },
  });
  expect(reply.status).toBe(200);
}

/** 落盘的真实值（不打码），从控制面读。 */
async function stored(name: string, ...path: string[]): Promise<unknown> {
  const slice = await admin.get('/__mock/state/workerConfig');
  return at(slice.body, 'state', 'memberConfig', name, 'values', ...path);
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

describe('member-config 读取', () => {
  it('openclaw：返回 runtime / rev / values / applied / pendingRestart，敏感值打码', async () => {
    const reply = await admin.get(CODER);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toContain('no-store');
    expect(reply.body).toEqual({
      runtime: 'openclaw',
      rev: 'rev-1',
      values: {
        gateway: { port: 8080, token: '***' },
        models: { default: 'gpt', retry_max: 3 },
        mcp: { enabled: false },
        tools: { profile: 'standard', deny: ['browser'] },
        skills: { autoload: true },
        channels: { telegram: { enabled: false, allow_from: [] } },
        security: { approval: 'smart' },
      },
      applied: 'applied',
      pendingRestart: [],
    });
    expect(await stored('coder', 'gateway', 'token')).toBe('gw-token-coder');
  });

  it('hermes：自己的一套字段', async () => {
    const body = await bodyOf(admin.get(config('tester')));
    expect(at(body, 'runtime')).toBe('hermes');
    expect(at(body, 'values', 'model')).toEqual({
      default: 'qwen3-max',
      provider: 'higress',
    });
    expect(at(body, 'values', 'terminal', 'timeout')).toBe(120);
    expect(at(body, 'applied')).toBe('applied');
  });

  it('种子里有一个「已写盘、待重启」的成员', async () => {
    const body = await bodyOf(admin.get(config('beta-lead')));
    expect(at(body, 'applied')).toBe('pending');
    expect(at(body, 'pendingRestart')).toEqual([
      'gateway.port',
      'channels.telegram.enabled',
    ]);
    expect(at(body, 'values', 'gateway', 'port')).toBe(9090);
  });

  it('没有 surface 的 runtime 回 409 runtime_unknown；不存在 404；名字非法 400', async () => {
    const qwenpaw = await admin.get(config('alpha-lead'));
    expect(qwenpaw.status).toBe(409);
    expect(qwenpaw.body).toEqual({
      error: 'runtime_unknown',
      runtime: 'qwenpaw',
      supported: ['openclaw', 'hermes'],
    });
    expect(await statusOf(admin.get(config('reviewer')))).toBe(409);

    const missing = await admin.get(config('ghost'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      error: 'not_found',
      message: 'member ghost not found',
    });

    const bad = await admin.get(config('-bad'));
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: '非法 Worker 名' });
  });
});

describe('member-config 保存', () => {
  it('热生效的键：rev 前进、applied 仍是 applied、再读是新值', async () => {
    const saved = await save({ models: { default: 'qwen3-max' } }, 'rev-1');
    expect(saved.status).toBe(200);
    expect(at(saved.body, 'runtime')).toBe('openclaw');
    expect(at(saved.body, 'rev')).toBe('rev-2');
    expect(at(saved.body, 'applied')).toBe('applied');
    expect(at(saved.body, 'pendingRestart')).toEqual([]);
    expect(at(saved.body, 'unsupported')).toEqual([]);
    expect(at(saved.body, 'snapshot')).toEqual({ rev: 'rev-1' });
    expect(at(saved.body, 'values', 'models')).toEqual({
      default: 'qwen3-max',
      retry_max: 3,
    });

    const after = await bodyOf(admin.get(CODER));
    expect(at(after, 'rev')).toBe('rev-2');
    expect(at(after, 'values', 'models', 'default')).toBe('qwen3-max');
    // 没提交的键不变。
    expect(at(after, 'values', 'tools')).toEqual({
      profile: 'standard',
      deny: ['browser'],
    });
  });

  it('需重启的键：进 pendingRestart；改回运行值就不再待重启；重启后清空', async () => {
    const saved = await save({ gateway: { port: 9000 } });
    expect(at(saved.body, 'applied')).toBe('pending');
    expect(at(saved.body, 'pendingRestart')).toEqual(['gateway.port']);
    expect(at(await bodyOf(admin.get(CODER)), 'pendingRestart')).toEqual([
      'gateway.port',
    ]);

    // 再存一个热键：之前的待重启项还在。
    const hot = await save({ mcp: { enabled: true } });
    expect(at(hot.body, 'pendingRestart')).toEqual(['gateway.port']);

    // 改回正在运行的值：没有待重启项了。
    const back = await save({ gateway: { port: 8080 } });
    expect(at(back.body, 'applied')).toBe('applied');
    expect(at(back.body, 'pendingRestart')).toEqual([]);

    await save({ gateway: { port: 9000 }, skills: { autoload: false } });
    expect(at(await bodyOf(admin.get(CODER)), 'pendingRestart')).toEqual([
      'gateway.port',
      'skills.autoload',
    ]);

    const restart = await admin.post(
      `${API}/workers/coder/runtime-config/restart/`,
    );
    expect(restart.status).toBe(200);
    const after = await bodyOf(admin.get(CODER));
    expect(at(after, 'applied')).toBe('applied');
    expect(at(after, 'pendingRestart')).toEqual([]);
    expect(at(after, 'values', 'gateway', 'port')).toBe(9000);
    expect(at(after, 'values', 'skills', 'autoload')).toBe(false);
  });

  it('种子里待重启的成员，重启后变 applied', async () => {
    await admin.post(`${API}/workers/beta-lead/runtime-config/restart/`);
    const after = await bodyOf(admin.get(config('beta-lead')));
    expect(at(after, 'applied')).toBe('applied');
    expect(at(after, 'pendingRestart')).toEqual([]);
    expect(at(after, 'values', 'gateway', 'port')).toBe(9090);
  });

  it('通配字段：新增一个 channel 并进入待重启', async () => {
    const saved = await save({
      channels: { slack: { enabled: true, allow_from: ['@dev'] } },
    });
    expect(saved.status).toBe(200);
    expect(at(saved.body, 'pendingRestart')).toEqual([
      'channels.slack.enabled',
    ]);
    expect(at(saved.body, 'values', 'channels')).toEqual({
      telegram: { enabled: false, allow_from: [] },
      slack: { enabled: true, allow_from: ['@dev'] },
    });
  });

  it('if-rev 过期回 409 stale_rev，什么都不改；不带 if-rev 不做并发检查', async () => {
    await save({ models: { default: 'a' } }, 'rev-1');
    const stale = await save({ models: { default: 'b' } }, 'rev-1');
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual({
      error: 'stale_rev',
      current: 'rev-2',
      expected: 'rev-1',
    });
    const current = await bodyOf(admin.get(CODER));
    expect(at(current, 'rev')).toBe('rev-2');
    expect(at(current, 'values', 'models', 'default')).toBe('a');

    const unchecked = await save({ models: { default: 'c' } });
    expect(unchecked.status).toBe(200);
    expect(at(unchecked.body, 'rev')).toBe('rev-3');
  });

  it('敏感字段：`***` 表示保留原值，给新值才覆盖，读回始终打码', async () => {
    const kept = await save({
      gateway: { token: '***' },
      models: { retry_max: 5 },
    });
    expect(kept.status).toBe(200);
    expect(at(kept.body, 'values', 'gateway', 'token')).toBe('***');
    expect(await stored('coder', 'gateway', 'token')).toBe('gw-token-coder');
    expect(await stored('coder', 'models', 'retry_max')).toBe(5);

    const replaced = await save({ gateway: { token: 'new-token' } });
    expect(at(replaced.body, 'values', 'gateway', 'token')).toBe('***');
    expect(await stored('coder', 'gateway', 'token')).toBe('new-token');
    expect(
      at(await bodyOf(admin.get(CODER)), 'values', 'gateway', 'token'),
    ).toBe('***');
  });

  it('校验失败：400 invalid_body、422 unknown_field / invalid_value，rev 不动', async () => {
    const noPatch = await admin.put(CODER, { body: { gateway: {} } });
    expect(noPatch.status).toBe(400);
    expect(at(noPatch.body, 'error')).toBe('invalid_body');

    const unknown = await save({ gateway: { nope: 1 }, bogus: true });
    expect(unknown.status).toBe(422);
    expect(unknown.body).toEqual({
      error: 'unknown_field',
      fields: ['gateway.nope', 'bogus'],
    });

    const wrongType = await save({ gateway: { port: '9000' } });
    expect(wrongType.status).toBe(422);
    expect(wrongType.body).toEqual({
      error: 'invalid_value',
      key: 'gateway.port',
      detail: 'expected a number',
    });

    const outOfRange = await save({ gateway: { port: 70_000 } });
    expect(outOfRange.status).toBe(422);
    expect(at(outOfRange.body, 'key')).toBe('gateway.port');

    const badEnum = await save({ tools: { profile: 'everything' } });
    expect(badEnum.status).toBe(422);
    expect(badEnum.body).toEqual({
      error: 'invalid_value',
      key: 'tools.profile',
      detail: 'must be one of: minimal, standard, full',
    });

    const badList = await save({ tools: { deny: ['ok', 3] } });
    expect(badList.status).toBe(422);
    expect(at(badList.body, 'key')).toBe('tools.deny');

    // 一个键不合法，整个 patch 都不落盘。
    const mixed = await save({
      models: { default: 'x' },
      mcp: { enabled: 'yes' },
    });
    expect(mixed.status).toBe(422);
    const after = await bodyOf(admin.get(CODER));
    expect(at(after, 'rev')).toBe('rev-1');
    expect(at(after, 'values', 'models', 'default')).toBe('gpt');
  });

  it('unsupportedKeys 开关：被拒的键列在 unsupported，全被拒回 422 no_writable_keys', async () => {
    await setSwitches({
      unsupportedKeys: {
        openclaw: { 'models.retry_max': 'not supported by adapter' },
      },
    });
    const partial = await save({ models: { default: 'x', retry_max: 9 } });
    expect(partial.status).toBe(200);
    expect(at(partial.body, 'unsupported')).toEqual([
      { key: 'models.retry_max', reason: 'not supported by adapter' },
    ]);
    expect(at(partial.body, 'values', 'models')).toEqual({
      default: 'x',
      retry_max: 3,
    });

    const none = await save({ models: { retry_max: 9 } });
    expect(none.status).toBe(422);
    expect(none.body).toEqual({
      error: 'no_writable_keys',
      unsupported: [
        { key: 'models.retry_max', reason: 'not supported by adapter' },
      ],
    });
    expect(at(await bodyOf(admin.get(CODER)), 'rev')).toBe('rev-2');
  });

  it('hermes 成员同样可保存、可进待重启', async () => {
    const saved = await save(
      { terminal: { timeout: 300 }, model: { provider: 'openai-compatible' } },
      'rev-1',
      config('tester'),
    );
    expect(saved.status).toBe(200);
    expect(at(saved.body, 'pendingRestart')).toEqual(['model.provider']);
    const after = await bodyOf(admin.get(config('tester')));
    expect(at(after, 'values', 'terminal', 'timeout')).toBe(300);

    const notInt = await save(
      { terminal: { timeout: 1.5 } },
      undefined,
      config('tester'),
    );
    expect(notInt.status).toBe(422);
    expect(at(notInt.body, 'detail')).toBe('expected an integer');
  });
});

describe('member-config 历史与回滚', () => {
  it('回滚到旧 rev：值恢复、签发新 rev，回滚本身也能被撤销', async () => {
    await save({ models: { default: 'a' }, gateway: { port: 9000 } });
    await save({ models: { default: 'b' } });
    expect(at(await bodyOf(admin.get(CODER)), 'rev')).toBe('rev-3');

    const back = await rollback('rev-1');
    expect(back.status).toBe(200);
    expect(at(back.body, 'rev')).toBe('rev-4');
    expect(at(back.body, 'snapshot')).toEqual({ rev: 'rev-3' });
    expect(at(back.body, 'values', 'models', 'default')).toBe('gpt');
    expect(at(back.body, 'values', 'gateway', 'port')).toBe(8080);
    expect(at(back.body, 'applied')).toBe('applied');

    const current = await bodyOf(admin.get(CODER));
    expect(at(current, 'rev')).toBe('rev-4');
    expect(at(current, 'values', 'models', 'default')).toBe('gpt');
    expect(at(current, 'pendingRestart')).toEqual([]);

    // 撤销回滚：回到回滚前的 rev-3（端口 9000 又成了待重启）。
    const undo = await rollback('rev-3');
    expect(undo.status).toBe(200);
    expect(at(undo.body, 'rev')).toBe('rev-5');
    expect(at(undo.body, 'values', 'models', 'default')).toBe('b');
    expect(at(undo.body, 'pendingRestart')).toEqual(['gateway.port']);
  });

  it('回滚中间版本；旧 if-rev 在回滚后失效', async () => {
    await save({ models: { default: 'a' } });
    await save({ models: { default: 'b' } });
    const back = await rollback('rev-2');
    expect(at(back.body, 'values', 'models', 'default')).toBe('a');
    const stale = await save({ models: { default: 'z' } }, 'rev-3');
    expect(stale.status).toBe(409);
    expect(at(stale.body, 'current')).toBe('rev-4');
  });

  it('未知 rev 回 409 unknown_rev；缺 rev 是 BFF 的 400', async () => {
    const unknown = await rollback('rev-99');
    expect(unknown.status).toBe(409);
    expect(unknown.body).toEqual({
      error: 'unknown_rev',
      rev: 'rev-99',
      current: 'rev-1',
    });
    // 当前 rev 不在历史里。
    expect(await statusOf(rollback('rev-1'))).toBe(409);

    const missing = await admin.post(ROLLBACK);
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({ error: '缺少 rev 参数' });
    expect(at(await bodyOf(admin.get(CODER)), 'rev')).toBe('rev-1');
  });

  it('historyLimit 开关：超出的旧快照被丢弃', async () => {
    await setSwitches({ historyLimit: 2 });
    await save({ models: { default: 'a' } });
    await save({ models: { default: 'b' } });
    await save({ models: { default: 'c' } });
    const slice = await admin.get('/__mock/state/workerConfig');
    const history = list(
      slice.body,
      'state',
      'memberConfig',
      'coder',
      'history',
    );
    expect(history.map((item) => text(item, 'rev'))).toEqual([
      'rev-2',
      'rev-3',
    ]);
    expect(await statusOf(rollback('rev-1'))).toBe(409);
    expect(await statusOf(rollback('rev-2'))).toBe(200);
  });
});

describe('member-config 权限与故障', () => {
  it('1 级可读不可写；2 级同样不可写；3 级可写可回滚', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const operator = await loginAs(mock.app, 'operator');
    expect(await statusOf(viewer.get(CODER))).toBe(200);
    expect(await statusOf(operator.get(CODER))).toBe(200);

    const body = { patch: { models: { default: 'x' } } };
    const level1 = await viewer.put(CODER, { body });
    expect(level1.status).toBe(403);
    expect(level1.body).toEqual(denied(1, 'update', 'coder'));
    const level2 = await operator.put(CODER, { body });
    expect(level2.status).toBe(403);
    expect(level2.body).toEqual(denied(2, 'update', 'coder'));

    // 回滚：等级门先于「缺少 rev」。
    const noRev = await operator.post(ROLLBACK);
    expect(noRev.status).toBe(403);
    expect(noRev.body).toEqual(denied(2, 'update', 'coder'));

    expect(at(await bodyOf(admin.get(CODER)), 'rev')).toBe('rev-1');
    expect(await statusOf(admin.put(CODER, { body }))).toBe(200);
    expect(await statusOf(rollback('rev-1'))).toBe(200);
  });

  it('controller 不可达：读、写、回滚都是 502', async () => {
    await admin.call('PATCH', '/__mock/state/system', {
      body: { controller: { healthy: false } },
    });
    expect(await statusOf(admin.get(CODER))).toBe(502);
    expect(await statusOf(save({ models: { default: 'x' } }))).toBe(502);
    expect(await statusOf(rollback('rev-1'))).toBe(502);
    expect(await statusOf(admin.get(`${API}/runtimes/openclaw/surface/`))).toBe(
      502,
    );
  });
});

describe('runtime surface', () => {
  it('openclaw / hermes 各自的 face 与字段；保存用的键都在 surface 里声明', async () => {
    const openclaw = await admin.get(`${API}/runtimes/openclaw/surface/`);
    expect(openclaw.status).toBe(200);
    expect(at(openclaw.body, 'runtime')).toBe('openclaw');
    expect(
      list(openclaw.body, 'faces').map((face) => text(face, 'id')),
    ).toEqual([
      'gateway',
      'models',
      'mcp',
      'tools',
      'skills-plugins',
      'channels',
      'security',
    ]);
    expect(at(openclaw.body, 'faces', 0, 'fields', 0)).toEqual({
      key: 'gateway.port',
      type: 'number',
      applies: 'restart',
      label: 'Gateway port',
    });
    expect(at(openclaw.body, 'faces', 0, 'fields', 1, 'sensitive')).toBe(true);

    const hermes = await bodyOf(admin.get(`${API}/runtimes/hermes/surface/`));
    expect(list(hermes, 'faces').map((face) => text(face, 'id'))).toEqual([
      'model',
      'mcp_servers',
      'toolsets',
      'terminal',
      'skills',
      'messaging',
      'approvals',
    ]);
  });

  it('未知 runtime 404；名字非法 400；只读账号可读', async () => {
    const unknown = await admin.get(`${API}/runtimes/qwenpaw/surface/`);
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({ error: 'unknown runtime' });

    const bad = await admin.get(`${API}/runtimes/-bad/surface/`);
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: '非法运行时名' });

    const viewer = await loginAs(mock.app, 'viewer');
    expect(await statusOf(viewer.get(`${API}/runtimes/hermes/surface/`))).toBe(
      200,
    );
  });
});
