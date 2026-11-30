import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { findWorker } from '../src/state/resource-lookup';
import {
  at,
  bodyOf,
  createTestApp,
  list,
  loginAs,
  statusOf,
  text,
} from './helpers';

/**
 * 接缝 1：Worker 生命周期（B4a 主表的 sleep / wake / restart / 延迟迁移）在各域之间联动。
 *
 * - 「没在运行」：运行面（B4d 的会话、插件、网关探测、工作区写）与可观测下发（B5b）跟主表 phase 走；
 *   B4d 的 `offline.<worker>`、B5b 的 `offlineWorkers` 是显式覆盖项，优先于 phase。
 * - 配置面（B4b）：runtime-config 的 restart 真的重启主表里的 Worker；
 *   member-config 的 pendingRestart 被任何一次「进程重新起来」清空（两条重启路由、唤醒）。
 * - `resource-lookup` 暴露 phase 与 spec 的 mcpServers，MCP 目录据此派生。
 */
const API = '/api/agentteams';
const worker = (name: string, rest = ''): string =>
  `${API}/workers/${name}/${rest}`;
const memberConfig = (name: string): string => `${API}/members/${name}/config/`;

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

async function patch(slice: string, body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', `/__mock/state/${slice}`, { body });
  expect(reply.status).toBe(200);
}

const advance = async (ms: number): Promise<void> => {
  const reply = await admin.post('/__mock/clock', { body: { advance_ms: ms } });
  expect(reply.status).toBe(200);
};

async function phaseOf(name: string): Promise<unknown> {
  return at(await bodyOf(admin.get(worker(name))), 'phase');
}

/** 网关探测（model）：在运行 → 200 verified；没在运行 → 502。 */
async function probe(name: string): Promise<unknown> {
  const reply = await admin.post(worker(name, 'gateway-probe/'), {
    body: { kind: 'model' },
  });
  return [reply.status, reply.body];
}

const VERIFIED = [200, { success: true, message: 'verified' }];
const NOT_RUNNING = [502, { error: 'probe failed: worker not running' }];

/** 可观测配置下发给一个 Worker 的结果文案。 */
async function applyTo(name: string): Promise<string> {
  const reply = await admin.post(`${API}/observability/`, {
    body: { action: 'apply', workers: [name] },
  });
  expect(reply.status).toBe(200);
  return text(reply.body, 'results', 0, 'message');
}

function auditDetails(): string[] {
  return mock.ctx.state.governance.audit.events
    .filter((event) => !event.id.startsWith('audit-seed-'))
    .map((event) => event.details ?? '');
}

describe('「没在运行」跟着主表的 phase 走', () => {
  it('sleep 之后运行面与可观测立刻报未运行；wake 落地后恢复', async () => {
    expect(await probe('alpha-lead')).toEqual(VERIFIED);
    expect(await applyTo('alpha-lead')).toBe('已下发');
    expect(
      await statusOf(admin.get(worker('alpha-lead', 'checkpoints/status/'))),
    ).toBe(200);

    expect(await statusOf(admin.post(worker('alpha-lead', 'sleep/')))).toBe(
      200,
    );
    expect(await phaseOf('alpha-lead')).toBe('Sleeping');

    expect(await probe('alpha-lead')).toEqual(NOT_RUNNING);
    expect(await applyTo('alpha-lead')).toBe('worker not running');
    const status = await admin.get(worker('alpha-lead', 'checkpoints/status/'));
    expect([status.status, status.body]).toEqual([
      502,
      { error: 'worker not running' },
    ]);
    const install = await admin.post(worker('alpha-lead', 'plugins/install/'), {
      body: { module: 'new-mod', version: '1.0.0' },
    });
    expect([install.status, install.body]).toEqual([
      502,
      { error: 'worker not running' },
    ]);
    // 会话列表、自注册 MCP：未运行时是空的，不报错。
    expect(await bodyOf(admin.get(worker('alpha-lead', 'chats/')))).toEqual([]);
    expect(
      at(await bodyOf(admin.get(worker('alpha-lead', 'mcp/'))), 'items'),
    ).toEqual([]);
    // 工作区：读不看 phase（读的是 MinIO 里的副本），写要求 Worker 在运行。
    expect(
      await statusOf(
        admin.get(
          worker('alpha-lead', 'workspace-files/file-content/?path=MEMORY.md'),
        ),
      ),
    ).toBe(200);
    const write = await admin.put(
      worker('alpha-lead', 'workspace-files/file-content/?path=memory/a.md'),
      { body: { content: 'x' } },
    );
    expect([write.status, write.body]).toEqual([
      503,
      { message: 'worker is not running' },
    ]);

    // wake：启动中（Pending）仍算没在运行，到点落到 Running 才恢复。
    expect(await statusOf(admin.post(worker('alpha-lead', 'wake/')))).toBe(200);
    expect(await phaseOf('alpha-lead')).toBe('Pending');
    expect(await probe('alpha-lead')).toEqual(NOT_RUNNING);
    await advance(4000);
    // 推进时钟之后第一个请求就是别的域的：到期的迁移已经落地，不用先请求一次 /workers。
    expect(await probe('alpha-lead')).toEqual(VERIFIED);
    expect(await phaseOf('alpha-lead')).toBe('Running');
    expect(await applyTo('alpha-lead')).toBe('已下发');
    expect(
      await statusOf(
        admin.put(
          worker(
            'alpha-lead',
            'workspace-files/file-content/?path=memory/a.md',
          ),
          { body: { content: 'x' } },
        ),
      ),
    ).toBe(200);
  });

  it('种子里没在运行的 Worker（Sleeping / Updating / Pending / Failed / Stopped）一律报未运行；Ready 算在运行', async () => {
    const seen: Record<string, unknown> = {};
    for (const name of [
      'night-owl',
      'delta-lead',
      'newbie',
      'deployer',
      'legacy-bot',
      'coder',
    ]) {
      seen[name] = [await phaseOf(name), at(await probe(name), 0)];
    }
    expect(seen).toEqual({
      'night-owl': ['Sleeping', 502],
      'delta-lead': ['Updating', 502],
      newbie: ['Pending', 502],
      deployer: ['Failed', 502],
      'legacy-bot': ['Stopped', 502],
      coder: ['Ready', 200],
    });
  });

  it('显式覆盖优先于 phase：offline=false 让休眠的 Worker 当作在跑，offline=true 让在跑的当作离线；摘掉后回到 phase', async () => {
    await patch('workerRuntime', {
      offline: { 'night-owl': false, 'alpha-lead': true },
    });
    expect(await probe('night-owl')).toEqual(VERIFIED);
    expect(await probe('alpha-lead')).toEqual(NOT_RUNNING);
    // sleep / wake 不动覆盖项。
    expect(await statusOf(admin.post(worker('alpha-lead', 'sleep/')))).toBe(
      200,
    );
    await patch('resources', { timing: { wakeMs: 0 } });
    expect(await statusOf(admin.post(worker('alpha-lead', 'wake/')))).toBe(200);
    expect(await phaseOf('alpha-lead')).toBe('Running');
    expect(await probe('alpha-lead')).toEqual(NOT_RUNNING);

    mock.ctx.state.workerRuntime.offline = {};
    expect(await probe('night-owl')).toEqual(NOT_RUNNING);
    expect(await probe('alpha-lead')).toEqual(VERIFIED);

    // 可观测的强制名单同理：在运行也报未运行。
    await patch('governance', { observability: { offlineWorkers: ['coder'] } });
    expect(await applyTo('coder')).toBe('worker not running');
    expect(await applyTo('tester')).toBe('已下发');
  });

  it('resource-lookup 给出的 phase / mcpServers 与主表一致', async () => {
    expect(findWorker(mock.ctx.state, 'night-owl')).toMatchObject({
      phase: 'Sleeping',
      mcpServers: [{ name: 'legacy-search' }],
      runtime: 'qwenpaw',
    });
    await patch('resources', { timing: { wakeMs: 0 } });
    await admin.post(worker('night-owl', 'wake/'));
    expect(await phaseOf('night-owl')).toBe('Running');
    expect(findWorker(mock.ctx.state, 'night-owl')?.phase).toBe('Running');
    expect(findWorker(mock.ctx.state, 'ghost')).toBeUndefined();
  });
});

describe('重启：配置面与主表是同一个 Worker', () => {
  it('runtime-config/restart 把休眠的 Worker 拉起来（主表 phase 变 Running），审计记 Controller 的 restart 路径', async () => {
    expect(await phaseOf('night-owl')).toBe('Sleeping');
    const events: unknown[] = [];
    mock.ctx.events.on('worker.phase-changed', (payload) =>
      events.push(payload),
    );
    mock.ctx.events.on('worker.restarted', (payload) => events.push(payload));

    const reply = await admin.post(
      worker('night-owl', 'runtime-config/restart/'),
    );
    expect([reply.status, reply.body]).toEqual([
      200,
      { name: 'night-owl', phase: 'Running' },
    ]);
    expect(await phaseOf('night-owl')).toBe('Running');
    expect(await probe('night-owl')).toEqual(VERIFIED);
    expect(events).toEqual([
      { name: 'night-owl', phase: 'Running', previous: 'Sleeping' },
      { name: 'night-owl' },
    ]);
    expect(auditDetails()).toContain(
      'POST /api/v1/workers/night-owl/restart → upstream 200',
    );
  });

  it('重启救不回 Failed 的 Worker：两条重启路由都如实返回，phase 不变', async () => {
    await patch('resources', { timing: { restartMs: 5 } });
    const viaConfig = await admin.post(
      worker('deployer', 'runtime-config/restart/'),
    );
    expect(at(viaConfig.body, 'phase')).toBe('Failed');
    const viaRoute = await admin.post(worker('deployer', 'restart/'));
    expect(viaRoute.status).toBeGreaterThanOrEqual(500);
    expect(await phaseOf('deployer')).toBe('Failed');
    expect(await probe('deployer')).toEqual(NOT_RUNNING);
  });

  it('member-config 的 pendingRestart：POST /workers/:name/restart 清空，applied 回到 applied', async () => {
    await patch('resources', { timing: { restartMs: 5 } });
    const before = await bodyOf(admin.get(memberConfig('beta-lead')));
    expect(at(before, 'pendingRestart')).toEqual([
      'gateway.port',
      'channels.telegram.enabled',
    ]);
    expect(at(before, 'applied')).toBe('pending');

    const restart = await admin.post(worker('beta-lead', 'restart/'));
    expect(restart.status).toBe(200);
    const after = await bodyOf(admin.get(memberConfig('beta-lead')));
    expect(at(after, 'pendingRestart')).toEqual([]);
    expect(at(after, 'applied')).toBe('applied');
    // 值本身不变（重启只是让它们生效）。
    expect(at(after, 'values')).toEqual(at(before, 'values'));
    // 重启编排的三步各记一条代理审计。
    expect(auditDetails()).toEqual([
      'POST /api/v1/workers/beta-lead/sleep → upstream 200',
      'POST /api/v1/workers/beta-lead/wake → upstream 200',
      'POST /api/v1/workers/beta-lead/ensure-ready → upstream 200',
    ]);
  });

  it('member-config 的 pendingRestart：新存进去的待重启键，sleep → wake 落地后清空；runtime-config/restart 也清', async () => {
    const saved = await admin.put(memberConfig('coder'), {
      body: { patch: { gateway: { port: 19_999 } } },
    });
    expect(saved.status).toBe(200);
    expect(at(saved.body, 'pendingRestart')).toEqual(['gateway.port']);

    await admin.post(worker('coder', 'sleep/'));
    // 休眠本身不算重启：还挂着。
    expect(
      at(await bodyOf(admin.get(memberConfig('coder'))), 'pendingRestart'),
    ).toEqual(['gateway.port']);
    await admin.post(worker('coder', 'wake/'));
    expect(
      at(await bodyOf(admin.get(memberConfig('coder'))), 'pendingRestart'),
    ).toEqual(['gateway.port']);
    await advance(4000);
    expect(
      at(await bodyOf(admin.get(memberConfig('coder'))), 'pendingRestart'),
    ).toEqual([]);

    const again = await admin.put(memberConfig('coder'), {
      body: { patch: { gateway: { port: 20_001 } } },
    });
    expect(at(again.body, 'pendingRestart')).toEqual(['gateway.port']);
    expect(
      await statusOf(admin.post(worker('coder', 'runtime-config/restart/'))),
    ).toBe(200);
    expect(
      at(await bodyOf(admin.get(memberConfig('coder'))), 'pendingRestart'),
    ).toEqual([]);
  });

  it('换 runtime：配置面按新 runtime 重新开始，运行面换成新 runtime 的那一套', async () => {
    await patch('resources', { timing: { updateMs: 0 } });
    const events: unknown[] = [];
    mock.ctx.events.on('worker.runtime-changed', (payload) =>
      events.push(payload),
    );
    expect(await statusOf(admin.get(worker('scout', 'channels/')))).not.toBe(
      200,
    );
    const reply = await admin.put(worker('scout'), {
      body: { runtime: 'qwenpaw' },
    });
    expect(reply.status).toBe(200);
    expect(events).toEqual([
      { name: 'scout', previous: 'openhuman', runtime: 'qwenpaw' },
    ]);
    expect(await phaseOf('scout')).toBe('Running');
    // qwenpaw 才有的面：频道、工具、runtime-config。
    expect(await statusOf(admin.get(worker('scout', 'channels/')))).toBe(200);
    expect(await statusOf(admin.get(worker('scout', 'tools/')))).toBe(200);
  });
});

describe('目录（MCP）跟着 Worker 的 spec 走', () => {
  it('用 PUT /workers/:name 改 mcpServers → 目录里的接入关系跟着变', async () => {
    const workersOf = async (server: string): Promise<string[]> => {
      const body = await bodyOf(admin.get(`${API}/mcp-catalog/`));
      const entry = list(body, 'servers').find(
        (item) => text(item, 'name') === server,
      );
      return list(entry, 'workers').map((ref) => text(ref, 'name'));
    };
    expect(await workersOf('legacy-search')).toEqual(['night-owl']);
    const reply = await admin.put(worker('tester'), {
      body: {
        mcpServers: [
          {
            name: 'legacy-search',
            url: 'http://legacy/mcp',
            transport: 'http',
          },
        ],
      },
    });
    expect(reply.status).toBe(200);
    const users = await workersOf('legacy-search');
    expect(users.toSorted()).toEqual(['night-owl', 'tester']);
    // 网关探测（mcp）认的也是 spec：声明了才探，没声明回「不存在」。
    const declared = await admin.post(worker('tester', 'gateway-probe/'), {
      body: { kind: 'mcp', server: 'legacy-search' },
    });
    expect(declared.body).toEqual({ success: true, message: 'verified' });
    const missing = await admin.post(worker('tester', 'gateway-probe/'), {
      body: { kind: 'mcp', server: 'nope' },
    });
    expect([missing.status, missing.body]).toEqual([
      200,
      { success: false, message: 'mcp server nope not found' },
    ]);
  });
});
