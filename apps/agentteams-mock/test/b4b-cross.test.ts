import type { MockAppInstance } from '../src/app';
import type { Client, Reply } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { listWorkers } from '../src/state/resource-lookup';
import {
  at,
  bodyOf,
  Client as Browser,
  createTestApp,
  list,
  loginAs,
  statusOf,
  text,
} from './helpers';

const API = '/api/agentteams';
const WORKERS = `${API}/workers`;
const TABLES = [
  'runtimeConfig',
  'memberConfig',
  'tools',
  'loopCustoms',
  'loopStatus',
  'codingCli',
] as const;

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

async function slice(): Promise<unknown> {
  const reply = await admin.get('/__mock/state/workerConfig');
  expect(reply.status).toBe(200);
  return at(reply.body, 'state');
}

/** 哪些表里有这个 Worker 的数据。 */
async function tablesWith(name: string): Promise<string[]> {
  const state = await slice();
  return TABLES.filter((table) => at(state, table, name) !== undefined);
}

/**
 * 往主表里补一个 Worker（只经控制面，不依赖 B4a 的创建接口）。
 * 现有的行按名字一并带上：主表是数组还是按名索引都成立。
 */
async function addWorker(name: string, runtime: string): Promise<void> {
  const workers: Record<string, unknown> = {};
  for (const worker of listWorkers(mock.ctx.state)) {
    workers[worker.name] = { ...worker };
  }
  workers[name] = { name, role: '', runtime, team: '' };
  const reply = await admin.call('PATCH', '/__mock/state/resources', {
    body: { workers },
  });
  expect(reply.status).toBe(200);
}

/** 把 alpha-lead 的每张表都改一遍，并留一个在跑的安装任务。 */
async function dirtyAlphaLead(): Promise<void> {
  const replies = await Promise.all([
    admin.put(`${WORKERS}/alpha-lead/runtime-config/`, {
      body: { max_iters: 99 },
      headers: { 'if-match': '"rev-1"' },
    }),
    admin.call('PATCH', `${WORKERS}/alpha-lead/tools/read_file/`, {
      body: { enabled: false },
    }),
    admin.post(`${WORKERS}/alpha-lead/loops/custom/`, {
      body: { id: 'extra', name: 'Extra', slash_command: 'extra' },
    }),
    admin.put(`${WORKERS}/alpha-lead/coding-cli/opencode/settings/`, {
      body: { model: 'x' },
    }),
    admin.post(`${WORKERS}/alpha-lead/coding-cli/opencode/install/`, {
      body: { action: 'install' },
    }),
  ]);
  expect(replies.map((reply) => reply.status)).toEqual([
    200, 200, 201, 200, 202,
  ]);
}

describe('路由注册', () => {
  it('b4b 的路由都在 /__mock/routes 里', async () => {
    const routes = await admin.get('/__mock/routes');
    const mine = list(routes.body, 'routes').filter((route) =>
      text(route, 'name').startsWith('workerConfig.'),
    );
    expect(mine.map((route) => text(route, 'name')).toSorted()).toEqual([
      'workerConfig.codingCli.get',
      'workerConfig.codingCli.install',
      'workerConfig.codingCli.probe',
      'workerConfig.codingCli.settings.put',
      'workerConfig.loops.custom.create',
      'workerConfig.loops.custom.delete',
      'workerConfig.loops.custom.list',
      'workerConfig.loops.custom.update',
      'workerConfig.loops.list',
      'workerConfig.loops.status',
      'workerConfig.memberConfig.get',
      'workerConfig.memberConfig.put',
      'workerConfig.memberConfig.rollback',
      'workerConfig.runtimeConfig.get',
      'workerConfig.runtimeConfig.put',
      'workerConfig.runtimeConfig.restart',
      'workerConfig.surface.get',
      'workerConfig.tools.list',
      'workerConfig.tools.patch',
    ]);
  });

  it('盘点 §4 的 22 条 route+method 没有一条落到 501', async () => {
    const calls: Promise<Reply>[] = [
      admin.get(`${WORKERS}/alpha-lead/runtime-config/`),
      admin.put(`${WORKERS}/alpha-lead/runtime-config/`, { body: {} }),
      admin.post(`${WORKERS}/alpha-lead/runtime-config/restart/`),
      admin.get(`${API}/members/coder/config/`),
      admin.put(`${API}/members/coder/config/`, { body: {} }),
      admin.post(`${API}/members/coder/config/rollback/`),
      admin.get(`${API}/runtimes/openclaw/surface/`),
      admin.get(`${WORKERS}/alpha-lead/loops/`),
      admin.get(`${WORKERS}/alpha-lead/loops/status/`),
      admin.get(`${WORKERS}/alpha-lead/loops/custom/`),
      admin.post(`${WORKERS}/alpha-lead/loops/custom/`, { body: {} }),
      admin.put(`${WORKERS}/alpha-lead/loops/custom/x/`, { body: {} }),
      admin.delete(`${WORKERS}/alpha-lead/loops/custom/x/`),
      admin.get(`${WORKERS}/alpha-lead/tools/`),
      admin.call('PATCH', `${WORKERS}/alpha-lead/tools/x/`, { body: {} }),
      admin.get(`${WORKERS}/alpha-lead/coding-cli/`),
      admin.get(`${WORKERS}/alpha-lead/coding-cli/qoder/settings/`),
      admin.put(`${WORKERS}/alpha-lead/coding-cli/qoder/settings/`, {
        body: {},
      }),
      admin.post(`${WORKERS}/alpha-lead/coding-cli/qoder/install/`, {
        body: {},
      }),
      admin.get(`${WORKERS}/alpha-lead/coding-cli/qoder/install/t1/`),
    ];
    const replies = await Promise.all(calls);
    expect(replies.filter((reply) => reply.status === 501)).toEqual([]);
    const unimplemented = await admin.get('/__mock/unimplemented');
    expect(at(unimplemented.body, 'count')).toBe(0);
  });

  it('不带尾斜杠同样命中', async () => {
    expect(
      await statusOf(admin.get(`${WORKERS}/alpha-lead/runtime-config`)),
    ).toBe(200);
    expect(await statusOf(admin.get(`${API}/members/coder/config`))).toBe(200);
    expect(
      await statusOf(
        admin.get(`${WORKERS}/alpha-lead/coding-cli/qoder/settings`),
      ),
    ).toBe(200);
  });

  it('未登录一律 401', async () => {
    const anonymous = new Browser(mock.app);
    const replies = await Promise.all([
      anonymous.get(`${API}/members/coder/config/`),
      anonymous.get(`${API}/runtimes/openclaw/surface/`),
      anonymous.get(`${WORKERS}/alpha-lead/loops/`),
      anonymous.get(`${WORKERS}/alpha-lead/tools/`),
      anonymous.get(`${WORKERS}/alpha-lead/coding-cli/`),
      anonymous.post(`${WORKERS}/alpha-lead/coding-cli/qoder/install/`, {
        body: { action: 'install' },
      }),
    ]);
    expect(replies.map((reply) => reply.status)).toEqual([
      401, 401, 401, 401, 401, 401,
    ]);
    expect(at(replies, 0, 'body')).toEqual({ error: 'Unauthorized' });
  });
});

describe('等级矩阵（1 只读 / 2 可重启 / 3 全部）', () => {
  /** 九个写端点；逐个顺序执行（loops 的更新与删除有先后）。 */
  async function writes(client: Client): Promise<Reply[]> {
    const calls: (() => Promise<Reply>)[] = [
      () =>
        client.put(`${WORKERS}/alpha-lead/runtime-config/`, {
          body: { max_iters: 41 },
          headers: { 'if-match': '"rev-1"' },
        }),
      () =>
        client.put(`${API}/members/coder/config/`, {
          body: { patch: { models: { default: 'm' } } },
        }),
      () => client.post(`${API}/members/tester/config/rollback/?rev=rev-0`),
      () =>
        client.post(`${WORKERS}/alpha-lead/loops/custom/`, {
          body: { id: 'm1', name: 'M1', slash_command: 'm1' },
        }),
      () =>
        client.put(`${WORKERS}/alpha-lead/loops/custom/mode-a/`, {
          body: { id: 'mode-a', name: 'A', slash_command: 'mode-a' },
        }),
      () => client.delete(`${WORKERS}/alpha-lead/loops/custom/mode-a/`),
      () =>
        client.call('PATCH', `${WORKERS}/alpha-lead/tools/browser/`, {
          body: { enabled: true },
        }),
      () =>
        client.put(`${WORKERS}/alpha-lead/coding-cli/qoder/settings/`, {
          body: { model: { name: 'm' } },
        }),
      () =>
        client.post(`${WORKERS}/alpha-lead/coding-cli/opencode/install/`, {
          body: { action: 'install' },
        }),
    ];
    const replies: Reply[] = [];
    for (const call of calls) replies.push(await call());
    return replies;
  }
  const reads = (client: Client): Promise<Reply>[] => [
    client.get(`${WORKERS}/alpha-lead/runtime-config/`),
    client.get(`${API}/members/coder/config/`),
    client.get(`${API}/runtimes/hermes/surface/`),
    client.get(`${WORKERS}/alpha-lead/loops/`),
    client.get(`${WORKERS}/alpha-lead/loops/status/?session_id=s`),
    client.get(`${WORKERS}/alpha-lead/loops/custom/`),
    client.get(`${WORKERS}/alpha-lead/tools/`),
    client.get(`${WORKERS}/alpha-lead/coding-cli/`),
    client.get(`${WORKERS}/alpha-lead/coding-cli/qoder/settings/`),
  ];
  const restart = (client: Client): Promise<Reply> =>
    client.post(`${WORKERS}/coder/runtime-config/restart/`);

  async function statuses(calls: Promise<Reply>[]): Promise<number[]> {
    const replies = await Promise.all(calls);
    return replies.map((reply) => reply.status);
  }

  it('1 级：读全通，写与重启全 403，状态不变', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const before = await slice();
    expect(await statuses(reads(viewer))).toEqual(reads(viewer).map(() => 200));
    const replies = await writes(viewer);
    expect(replies.map((reply) => reply.status)).toEqual(
      replies.map(() => 403),
    );
    expect(await statusOf(restart(viewer))).toBe(403);
    expect(await slice()).toEqual(before);
  });

  it('2 级：读全通、可以重启，写全 403', async () => {
    const operator = await loginAs(mock.app, 'operator');
    expect(await statuses(reads(operator))).toEqual(
      reads(operator).map(() => 200),
    );
    const replies = await writes(operator);
    expect(replies.map((reply) => reply.status)).toEqual(
      replies.map(() => 403),
    );
    expect(new Set(replies.map((reply) => at(reply.body, 'action')))).toEqual(
      new Set(['update']),
    );
    expect(at(replies, 0, 'body', 'error')).toBe(
      '权限等级 2 不允许 "update" 操作',
    );
    expect(await statusOf(restart(operator))).toBe(200);
  });

  it('3 级：写全部放行（各自的业务结果）', async () => {
    const replies = await writes(admin);
    // 回滚到不存在的 rev → 409（过了等级门）。
    expect(replies.map((reply) => reply.status)).toEqual([
      200, 200, 409, 201, 200, 204, 200, 200, 202,
    ]);
    expect(await statusOf(restart(admin))).toBe(200);
  });
});

describe('随 Worker 生命周期清理', () => {
  it('worker.deleted：六张表与安装任务一起清掉，别的 Worker 不动', async () => {
    await dirtyAlphaLead();
    expect(await tablesWith('alpha-lead')).toEqual([
      'runtimeConfig',
      'tools',
      'loopCustoms',
      'loopStatus',
      'codingCli',
    ]);
    expect(Object.keys(at(await slice(), 'installTasks') ?? {})).toEqual([
      'opencode-install-1',
    ]);
    const coderBefore = at(await slice(), 'memberConfig', 'coder');

    mock.ctx.events.emit('worker.deleted', { name: 'alpha-lead' });

    expect(await tablesWith('alpha-lead')).toEqual([]);
    expect(at(await slice(), 'installTasks')).toEqual({});
    expect(at(await slice(), 'memberConfig', 'coder')).toEqual(coderBefore);
    expect(await tablesWith('coder')).toEqual(['memberConfig', 'codingCli']);
  });

  it('删掉 openclaw 成员：member-config 与历史都没了', async () => {
    await admin.put(`${API}/members/coder/config/`, {
      body: { patch: { gateway: { port: 9000 } } },
    });
    mock.ctx.events.emit('worker.deleted', { name: 'coder' });
    expect(await tablesWith('coder')).toEqual([]);
  });

  it('同名重建（worker.created）从缺省值重新开始', async () => {
    await dirtyAlphaLead();
    mock.ctx.events.emit('worker.created', {
      name: 'alpha-lead',
      runtime: 'qwenpaw',
    });
    const config = await admin.get(`${WORKERS}/alpha-lead/runtime-config/`);
    expect(config.headers.get('etag')).toBe('"rev-1"');
    expect(at(config.body, 'max_iters')).toBe(40);
    const tools = await bodyOf(admin.get(`${WORKERS}/alpha-lead/tools/`));
    expect(at(tools, 'tools', 1, 'enabled')).toBe(true);
    expect(
      await statusOf(
        admin.get(
          `${WORKERS}/alpha-lead/coding-cli/opencode/install/opencode-install-1/`,
        ),
      ),
    ).toBe(404);
  });

  it('reset 之后订阅仍然有效', async () => {
    await admin.post('/__mock/reset');
    admin = await loginAs(mock.app, 'admin');
    expect(await tablesWith('tester')).toEqual(['memberConfig', 'codingCli']);
    mock.ctx.events.emit('worker.deleted', { name: 'tester' });
    expect(await tablesWith('tester')).toEqual([]);
  });
});

describe('没预置的 Worker：按 runtime 懒创建缺省数据', () => {
  it('qwenpaw：runtime-config / tools / loops / coding-cli 都有，且不带具名夹具', async () => {
    await addWorker('qp-two', 'qwenpaw');
    expect(await tablesWith('qp-two')).toEqual([]);

    const config = await admin.get(`${WORKERS}/qp-two/runtime-config/`);
    expect(config.status).toBe(200);
    expect(config.headers.get('etag')).toBe('"rev-1"');
    expect(
      at(await bodyOf(admin.get(`${WORKERS}/qp-two/tools/`)), 'total'),
    ).toBe(6);
    expect(await bodyOf(admin.get(`${WORKERS}/qp-two/loops/custom/`))).toEqual(
      [],
    );
    expect(
      await bodyOf(admin.get(`${WORKERS}/qp-two/loops/status/?session_id=s`)),
    ).toEqual({ state: 'idle' });
    expect(await bodyOf(admin.get(`${WORKERS}/qp-two/coding-cli/`))).toEqual({
      'qwen-code': { cli: 'qwen-code', installed: false },
      opencode: { cli: 'opencode', installed: false },
      qoder: { cli: 'qoder', installed: false },
    });
    expect(await statusOf(admin.get(`${API}/members/qp-two/config/`))).toBe(
      409,
    );
  });

  it('openclaw / hermes：member-config 立即可读可写', async () => {
    await addWorker('oc-two', 'openclaw');
    await addWorker('hm-two', 'hermes');

    const openclaw = await bodyOf(admin.get(`${API}/members/oc-two/config/`));
    expect(at(openclaw, 'rev')).toBe('rev-1');
    expect(at(openclaw, 'values', 'gateway')).toEqual({
      port: 8080,
      token: '***',
    });
    expect(
      at(await slice(), 'memberConfig', 'oc-two', 'values', 'gateway', 'token'),
    ).toBe('gw-token-oc-two');
    const saved = await admin.put(
      `${API}/members/oc-two/config/?if-rev=rev-1`,
      {
        body: { patch: { gateway: { port: 9001 } } },
      },
    );
    expect(at(saved.body, 'pendingRestart')).toEqual(['gateway.port']);

    const hermes = await bodyOf(admin.get(`${API}/members/hm-two/config/`));
    expect(at(hermes, 'runtime')).toBe('hermes');
    expect(at(hermes, 'values', 'approvals', 'mode')).toBe('smart');
  });

  it('盘点文档里的原名也套具名夹具', async () => {
    await addWorker('erin-fail', 'openclaw');
    await addWorker('alice-dev', 'qwenpaw');
    const erin = await bodyOf(admin.get(`${API}/members/erin-fail/config/`));
    expect(at(erin, 'applied')).toBe('pending');
    expect(at(erin, 'pendingRestart')).toEqual([
      'gateway.port',
      'channels.telegram.enabled',
    ]);
    const alice = await bodyOf(admin.get(`${WORKERS}/alice-dev/coding-cli/`));
    expect(list(alice, 'clis')).toHaveLength(3);
  });

  it('runtime 变了：member-config 按新 runtime 重建', async () => {
    await addWorker('morph', 'openclaw');
    await admin.get(`${API}/members/morph/config/`);
    await addWorker('morph', 'hermes');
    const body = await bodyOf(admin.get(`${API}/members/morph/config/`));
    expect(at(body, 'runtime')).toBe('hermes');
    expect(at(body, 'values', 'model', 'provider')).toBe('higress');
  });
});

describe('种子与重置', () => {
  it('缺省种子：五个目录 Worker 预置，开关有缺省值', async () => {
    const state = await slice();
    expect(Object.keys(at(state, 'runtimeConfig') ?? {})).toEqual([
      'alpha-lead',
    ]);
    expect(Object.keys(at(state, 'memberConfig') ?? {})).toEqual([
      'coder',
      'tester',
      'beta-lead',
    ]);
    expect(Object.keys(at(state, 'codingCli') ?? {})).toEqual([
      'alpha-lead',
      'coder',
      'reviewer',
      'tester',
      'beta-lead',
    ]);
    expect(at(state, 'switches')).toEqual({
      codingCliUnavailable: ['reviewer', 'legacy-bot', 'frank-old'],
      historyLimit: 20,
      installDurationMs: 3000,
      installFailVersion: '0.0.0-fail',
      installPollsToDone: 2,
      restartConflict: [],
      unsupportedKeys: {},
    });
    expect(at(state, 'installTasks')).toEqual({});
  });

  it('seed: "empty"：各张表为空，只留静态目录；之后出现的 Worker 用通用缺省', async () => {
    await admin.post('/__mock/reset', { body: { seed: 'empty' } });
    admin = await loginAs(mock.app, 'admin');
    const state = await slice();
    expect(TABLES.map((table) => at(state, table))).toEqual(
      TABLES.map(() => ({})),
    );
    expect(at(state, 'installTasks')).toEqual({});
    expect(at(state, 'switches', 'codingCliUnavailable')).toEqual([]);
    expect(Object.keys(at(state, 'surfaces') ?? {})).toEqual([
      'openclaw',
      'hermes',
    ]);
    expect(list(state, 'loopModes')).toHaveLength(2);

    await addWorker('alpha-lead', 'qwenpaw');
    expect(
      await bodyOf(admin.get(`${WORKERS}/alpha-lead/loops/custom/`)),
    ).toEqual([]);
    expect(
      at(await bodyOf(admin.get(`${WORKERS}/alpha-lead/coding-cli/`)), 'qoder'),
    ).toEqual({ cli: 'qoder', installed: false });
  });

  it('reset 回到与启动时逐字节相同的状态', async () => {
    const initial = await admin.get('/__mock/state/workerConfig');
    await dirtyAlphaLead();
    await admin.put(`${API}/members/coder/config/`, {
      body: { patch: { gateway: { port: 9000 } } },
    });
    const dirty = await admin.get('/__mock/state/workerConfig');
    expect(dirty.text).not.toBe(initial.text);

    await admin.post('/__mock/reset');
    admin = await loginAs(mock.app, 'admin');
    const after = await admin.get('/__mock/state/workerConfig');
    expect(after.text).toBe(initial.text);
  });
});
