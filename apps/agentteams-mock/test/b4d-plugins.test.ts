import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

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

const PROXY_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';

const plugins = (worker: string): string =>
  `/api/agentteams/workers/${worker}/plugins/`;
const install = (worker: string): string =>
  `/api/agentteams/workers/${worker}/plugins/install/`;
const probe = (worker: string): string =>
  `/api/agentteams/workers/${worker}/gateway-probe/`;
const modules = (team: string): string =>
  `/api/agentteams/teams/${team}/modules/`;
const teamInstall = (team: string, module: string): string =>
  `/api/agentteams/teams/${team}/modules/${module}/install/`;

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

async function patchRuntime(body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/workerRuntime', {
    body,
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
    .map(
      (event) => `${event.entity_type}:${event.entity_name} ${event.details}`,
    );
}

function denied(
  level: number,
  resourceType: string,
  resourceName: string,
): unknown {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "update" 操作`,
    action: 'update',
    resourceType,
    resourceName,
  };
}

/** `[{id, version, loaded}]` → `id@version` / `id@version!`（未加载）。 */
async function pluginVersions(worker: string): Promise<string[]> {
  const reply = await viewer.get(plugins(worker));
  return list(reply.body).map(
    (item) =>
      `${text(item, 'id')}@${text(item, 'version')}${at(item, 'loaded') === true ? '' : '!'}`,
  );
}

/** 模块聚合压成一行一条，便于整表比较。 */
async function moduleRows(team: string): Promise<string[]> {
  const reply = await viewer.get(modules(team));
  return list(reply.body, 'modules').map((item) => {
    const members = list(item, 'members')
      .map((member) => `${text(member, 'worker')}=${text(member, 'version')}`)
      .join(',');
    return `${text(item, 'module')} consistent=${String(at(item, 'consistent'))} [${members}]`;
  });
}

async function moduleRow(team: string, index: number): Promise<string> {
  const rows = await moduleRows(team);
  return rows[index] ?? '';
}

describe('worker 插件清单', () => {
  it('qwenpaw / copaw 有插件端点，数组原样返回并带代理头', async () => {
    const reply = await viewer.get(plugins('alpha-lead'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(at(reply.body, 0)).toEqual({
      id: 'teamharness',
      name: 'Team Harness',
      version: '0.1.0',
      enabled: true,
      loaded: true,
      plugin_type: 'module',
    });
    expect(await pluginVersions('alpha-lead')).toEqual([
      'teamharness@0.1.0',
      'up-to-date-mod@1.0.0',
      'inconsistent-mod@0.1.0',
      'qwen-code-bridge@0.2.0',
      'legacy-local-mod@0.0.9!',
    ]);
    expect(await pluginVersions('reviewer')).toEqual([
      'teamharness@0.1.0',
      'up-to-date-mod@1.0.0',
      'inconsistent-mod@0.2.0',
    ]);
    // 没预置的 qwenpaw Worker：空清单。
    expect(await bodyOf(viewer.get(plugins('night-owl')))).toEqual([]);
  });

  it('其它 runtime 404、未知 Worker 404、Controller 不可达 502', async () => {
    const coder = await admin.get(plugins('coder'));
    expect(coder.status).toBe(404);
    expect(coder.body).toEqual({
      message: 'plugins endpoint not available (runtime openclaw)',
    });
    const ghost = await admin.get(plugins('ghost'));
    expect(ghost.status).toBe(404);
    expect(ghost.body).toEqual({ message: 'worker not found' });
    await controllerDown();
    const down = await admin.get(plugins('alpha-lead'));
    expect(down.status).toBe(502);
    expect(text(down.body, 'error')).toContain('后端地址全部不可达');
  });
});

describe('worker 插件安装', () => {
  it('新装 → 清单读回；再装别的版本带 previous_version；同版本不带', async () => {
    const fresh = await admin.post(install('alpha-lead'), {
      body: { module: 'new-mod', version: '1.2.3' },
    });
    expect(fresh.status).toBe(200);
    expect(fresh.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(fresh.body).toEqual({ installed: true, loaded: true });
    expect(await pluginVersions('alpha-lead')).toContain('new-mod@1.2.3');

    const upgraded = await admin.post(install('alpha-lead'), {
      body: { module: 'new-mod', version: '1.3.0' },
    });
    expect(upgraded.body).toEqual({
      installed: true,
      loaded: true,
      previous_version: '1.2.3',
    });
    const same = await admin.post(install('alpha-lead'), {
      body: { module: 'new-mod', version: '1.3.0' },
    });
    expect(same.body).toEqual({ installed: true, loaded: true });
    const installed = await pluginVersions('alpha-lead');
    expect(installed.filter((row) => row.startsWith('new-mod@'))).toEqual([
      'new-mod@1.3.0',
    ]);
    // 别的 Worker 不受影响。
    expect(await pluginVersions('reviewer')).toHaveLength(3);
  });

  it('模块名与插件 id 不同名时按映射落到同一条；重装会把未加载的拉起', async () => {
    const bridge = await admin.post(install('alpha-lead'), {
      body: { module: 'qwenpaw-qwencode-bridge', version: '0.3.0' },
    });
    expect(bridge.body).toEqual({
      installed: true,
      loaded: true,
      previous_version: '0.2.0',
    });
    await admin.post(install('alpha-lead'), {
      body: { module: 'legacy-local-mod', version: '0.0.9' },
    });
    expect(await pluginVersions('alpha-lead')).toEqual([
      'teamharness@0.1.0',
      'up-to-date-mod@1.0.0',
      'inconsistent-mod@0.1.0',
      'qwen-code-bridge@0.3.0',
      'legacy-local-mod@0.0.9',
    ]);
  });

  it('等级门：L1 / L2 被拒，清单不变', async () => {
    const byViewer = await viewer.post(install('alpha-lead'), {
      body: { module: 'new-mod', version: '1.0.0' },
    });
    expect(byViewer.status).toBe(403);
    expect(byViewer.body).toEqual(denied(1, 'worker', 'alpha-lead'));
    const byOperator = await operator.post(install('alpha-lead'), {
      body: { module: 'new-mod', version: '1.0.0' },
    });
    expect(byOperator.status).toBe(403);
    expect(byOperator.body).toEqual(denied(2, 'worker', 'alpha-lead'));
    expect(await pluginVersions('alpha-lead')).toHaveLength(5);
  });

  it('入参、没有插件端点、未运行、未知 Worker', async () => {
    const post = async (worker: string, body: unknown): Promise<unknown> => {
      const reply = await admin.post(install(worker), { body });
      return [reply.status, reply.body];
    };
    expect(await post('alpha-lead', { version: '1.0.0' })).toEqual([
      400,
      { message: 'module is required' },
    ]);
    expect(await post('alpha-lead', { module: 'new-mod' })).toEqual([
      400,
      { message: 'version is required' },
    ]);
    expect(await post('coder', { module: 'new-mod', version: '1' })).toEqual([
      404,
      { message: 'plugins endpoint not available (runtime openclaw)' },
    ]);
    expect(await post('ghost', { module: 'new-mod', version: '1' })).toEqual([
      404,
      { message: 'worker not found' },
    ]);
    await patchRuntime({ offline: { 'alpha-lead': true } });
    expect(
      await post('alpha-lead', { module: 'new-mod', version: '1' }),
    ).toEqual([502, { error: 'worker not running' }]);
    expect(await pluginVersions('alpha-lead')).toHaveLength(5);
  });

  it('经代理：到达上游的请求记审计（含上游 4xx）', async () => {
    await admin.post(install('alpha-lead'), {
      body: { module: 'new-mod', version: '1.0.0' },
    });
    await admin.post(install('coder'), {
      body: { module: 'new-mod', version: '1.0.0' },
    });
    await viewer.post(install('alpha-lead'), {
      body: { module: 'new-mod', version: '1.0.0' },
    });
    expect(audits()).toEqual([
      'worker:alpha-lead POST /api/v1/workers/alpha-lead/plugins/install → upstream 200',
      'worker:coder POST /api/v1/workers/coder/plugins/install → upstream 404',
      // 等级门拒绝由 RBAC 自己记一条拒绝事件，不是代理审计。
      'worker:alpha-lead 权限等级 1 不允许 "update" 操作',
    ]);
  });
});

describe('team 模块聚合', () => {
  it('alpha：按成员插件现算版本分布，没有插件端点的成员进 errors', async () => {
    const reply = await viewer.get(modules('alpha'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(at(reply.body, 'team')).toBe('alpha');
    expect(at(reply.body, 'modules', 0)).toEqual({
      module: 'teamharness',
      versions: { '0.1.0': 2 },
      consistent: true,
      members: [
        { worker: 'alpha-lead', version: '0.1.0', loaded: true },
        { worker: 'reviewer', version: '0.1.0', loaded: true },
      ],
    });
    expect(at(reply.body, 'modules', 2)).toEqual({
      module: 'inconsistent-mod',
      versions: { '0.1.0': 1, '0.2.0': 1 },
      consistent: false,
      members: [
        { worker: 'alpha-lead', version: '0.1.0', loaded: true },
        { worker: 'reviewer', version: '0.2.0', loaded: true },
      ],
    });
    expect(await moduleRows('alpha')).toEqual([
      'teamharness consistent=true [alpha-lead=0.1.0,reviewer=0.1.0]',
      'up-to-date-mod consistent=true [alpha-lead=1.0.0,reviewer=1.0.0]',
      'inconsistent-mod consistent=false [alpha-lead=0.1.0,reviewer=0.2.0]',
      // 插件 id `qwen-code-bridge` 聚合时换回模块名。
      'qwenpaw-qwencode-bridge consistent=true [alpha-lead=0.2.0]',
      'legacy-local-mod consistent=true [alpha-lead=0.0.9]',
    ]);
    expect(at(reply.body, 'modules', 4, 'members', 0, 'loaded')).toBe(false);
    expect(at(reply.body, 'errors')).toEqual([
      {
        worker: 'coder',
        error: 'plugins endpoint not available (runtime openclaw)',
      },
      {
        worker: 'tester',
        error: 'plugins endpoint not available (runtime hermes)',
      },
    ]);
  });

  it('其它团队：全是不支持的成员时 modules 为空；没有错误时不带 errors', async () => {
    expect(await bodyOf(viewer.get(modules('beta')))).toEqual({
      team: 'beta',
      modules: [],
      errors: [
        {
          worker: 'beta-lead',
          error: 'plugins endpoint not available (runtime openclaw)',
        },
      ],
    });
    expect(await bodyOf(viewer.get(modules('gamma')))).toEqual({
      team: 'gamma',
      modules: [],
      errors: [
        {
          worker: 'deployer',
          error: 'plugins endpoint not available (runtime openclaw)',
        },
      ],
    });
    expect(await bodyOf(viewer.get(modules('delta')))).toEqual({
      team: 'delta',
      modules: [],
    });
  });

  it('worker 侧装的插件立即反映到 Team 聚合里', async () => {
    // reviewer 在种子里是 Sleeping；「未运行」现在跟 phase 走，显式覆盖成在跑。
    await patchRuntime({ offline: { reviewer: false } });
    await admin.post(install('reviewer'), {
      body: { module: 'inconsistent-mod', version: '0.1.0' },
    });
    await admin.post(install('gamma-lead'), {
      body: { module: 'agentteams-matrix', version: '2.0.0' },
    });
    expect(await moduleRow('alpha', 2)).toBe(
      'inconsistent-mod consistent=true [alpha-lead=0.1.0,reviewer=0.1.0]',
    );
    expect(await moduleRows('gamma')).toEqual([
      'agentteams-matrix consistent=true [gamma-lead=2.0.0]',
    ]);
    expect(await pluginVersions('gamma-lead')).toEqual([
      'agentteams-matrix-channel@2.0.0',
    ]);
  });

  it('未知 Team 404、Controller 不可达 502', async () => {
    const ghost = await admin.get(modules('ghost'));
    expect(ghost.status).toBe(404);
    expect(ghost.body).toEqual({ message: 'team not found' });
    await controllerDown();
    expect(await statusOf(admin.get(modules('alpha')))).toBe(502);
  });
});

describe('team 模块批量安装', () => {
  it('对齐版本：能装的进 updated，其余进 failed；聚合与各 Worker 清单读回', async () => {
    // reviewer 在种子里是 Sleeping；显式覆盖成在跑（否则会进 failed）。
    await patchRuntime({ offline: { reviewer: false } });
    const reply = await admin.post(teamInstall('alpha', 'inconsistent-mod'), {
      body: { module: 'inconsistent-mod', version: '0.2.0' },
    });
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.body).toEqual({
      updated: ['alpha-lead', 'reviewer'],
      target_version: '0.2.0',
      failed: {
        coder: 'plugins endpoint not available (runtime openclaw)',
        tester: 'plugins endpoint not available (runtime hermes)',
      },
    });
    expect(await moduleRow('alpha', 2)).toBe(
      'inconsistent-mod consistent=true [alpha-lead=0.2.0,reviewer=0.2.0]',
    );
    expect(await pluginVersions('alpha-lead')).toContain(
      'inconsistent-mod@0.2.0',
    );
    expect(audits()).toEqual([
      'team:alpha POST /api/v1/teams/alpha/modules/inconsistent-mod/install → upstream 200',
    ]);
  });

  it('新模块装到所有支持的成员上；未运行的成员进 failed；路径里的模块名说了算', async () => {
    await patchRuntime({ offline: { reviewer: true } });
    const reply = await admin.post(
      teamInstall('alpha', 'qwenpaw-qwencode-bridge'),
      { body: { module: 'ignored', version: '0.4.0' } },
    );
    expect(reply.body).toEqual({
      updated: ['alpha-lead'],
      target_version: '0.4.0',
      failed: {
        coder: 'plugins endpoint not available (runtime openclaw)',
        reviewer: 'worker not running',
        tester: 'plugins endpoint not available (runtime hermes)',
      },
    });
    expect(await pluginVersions('alpha-lead')).toContain(
      'qwen-code-bridge@0.4.0',
    );
    expect(await pluginVersions('reviewer')).toHaveLength(3);

    // 全员成功时不带 failed（delta-lead 在种子里是 Updating，显式覆盖成在跑）。
    await patchRuntime({ offline: { 'delta-lead': false } });
    expect(
      await bodyOf(
        admin.post(teamInstall('delta', 'teamharness'), {
          body: { version: '0.1.0' },
        }),
      ),
    ).toEqual({ updated: ['delta-lead'], target_version: '0.1.0' });
    expect(await moduleRows('delta')).toEqual([
      'teamharness consistent=true [delta-lead=0.1.0]',
    ]);
  });

  it('等级门（resourceType=team）、缺 version、未知 Team', async () => {
    const byViewer = await viewer.post(teamInstall('alpha', 'teamharness'), {
      body: { version: '9.9.9' },
    });
    expect(byViewer.status).toBe(403);
    expect(byViewer.body).toEqual(denied(1, 'team', 'alpha'));
    const byOperator = await operator.post(
      teamInstall('alpha', 'teamharness'),
      {
        body: { version: '9.9.9' },
      },
    );
    expect(byOperator.status).toBe(403);
    expect(byOperator.body).toEqual(denied(2, 'team', 'alpha'));

    const noVersion = await admin.post(teamInstall('alpha', 'teamharness'), {
      body: {},
    });
    expect(noVersion.status).toBe(400);
    expect(noVersion.body).toEqual({ message: 'version is required' });
    const ghost = await admin.post(teamInstall('ghost', 'teamharness'), {
      body: { version: '1.0.0' },
    });
    expect(ghost.status).toBe(404);
    expect(ghost.body).toEqual({ message: 'team not found' });
    expect(await moduleRow('alpha', 0)).toBe(
      'teamharness consistent=true [alpha-lead=0.1.0,reviewer=0.1.0]',
    );
  });
});

describe('网关探测', () => {
  it('model / mcp 探测成功；任何 runtime 都能探', async () => {
    const model = await admin.post(probe('alpha-lead'), {
      body: { kind: 'model' },
    });
    expect(model.status).toBe(200);
    expect(model.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(model.body).toEqual({ success: true, message: 'verified' });
    expect(
      await bodyOf(
        admin.post(probe('coder'), {
          body: { kind: 'mcp', server: 'github-mcp' },
        }),
      ),
    ).toEqual({ success: true, message: 'verified' });
  });

  it('只看等级（gateway.consumer）：L1 / L2 被拒', async () => {
    const body = (level: number): unknown => ({
      success: false,
      error: `权限等级 ${level} 不允许 "update" gateway.consumer 操作`,
      action: 'update',
      resourceType: 'gateway.consumer',
      resourceName: 'alpha-lead',
    });
    const byViewer = await viewer.post(probe('alpha-lead'), {
      body: { kind: 'model' },
    });
    expect(byViewer.status).toBe(403);
    expect(byViewer.body).toEqual(body(1));
    const byOperator = await operator.post(probe('alpha-lead'), {
      body: { kind: 'model' },
    });
    expect(byOperator.status).toBe(403);
    expect(byOperator.body).toEqual(body(2));
  });

  it('入参 400、未知 Worker 404、未运行 / 预置失败 502、Controller 不可达 502', async () => {
    const post = async (worker: string, body: unknown): Promise<unknown> => {
      const reply = await admin.post(probe(worker), { body });
      return [reply.status, reply.body];
    };
    expect(await post('alpha-lead', { kind: 'dns' })).toEqual([
      400,
      { message: 'kind must be "model" or "mcp"' },
    ]);
    expect(await post('alpha-lead', {})).toEqual([
      400,
      { message: 'kind must be "model" or "mcp"' },
    ]);
    expect(await post('alpha-lead', { kind: 'mcp' })).toEqual([
      400,
      { message: 'server is required for kind "mcp"' },
    ]);
    expect(await post('ghost', { kind: 'model' })).toEqual([
      404,
      { message: 'worker not found' },
    ]);

    await patchRuntime({ probeFailures: { coder: 'upstream returned 401' } });
    expect(await post('coder', { kind: 'model' })).toEqual([
      502,
      { error: 'probe failed: upstream returned 401' },
    ]);
    await patchRuntime({ offline: { 'alpha-lead': true } });
    expect(await post('alpha-lead', { kind: 'model' })).toEqual([
      502,
      { error: 'probe failed: worker not running' },
    ]);

    await controllerDown();
    const down = await admin.post(probe('night-owl'), {
      body: { kind: 'model' },
    });
    expect(down.status).toBe(502);
    expect(text(down.body, 'error')).toContain('后端地址全部不可达');
  });

  it('探测记一条代理审计（上游路径是 gateway-probe，不在 /probe 跳过名单里）', async () => {
    await admin.post(probe('alpha-lead'), { body: { kind: 'model' } });
    expect(audits()).toEqual([
      'worker:alpha-lead POST /api/v1/workers/alpha-lead/gateway-probe → upstream 200',
    ]);
  });

  it('kind=mcp：server 不在 Worker 已保存的 mcpServers 里 → success:false；保存后再探通过', async () => {
    const missing = await admin.post(probe('alpha-lead'), {
      body: { kind: 'mcp', server: 'jira' },
    });
    expect(missing.status).toBe(200);
    expect(missing.body).toEqual({
      success: false,
      message: 'mcp server jira not found',
    });
    expect(
      await bodyOf(
        admin.post(probe('alpha-lead'), {
          body: { kind: 'mcp', server: 'github' },
        }),
      ),
    ).toEqual({ success: true, message: 'verified' });

    await admin.put('/api/agentteams/workers/alpha-lead/', {
      body: {
        mcpServers: [
          { name: 'jira', url: 'http://jira/mcp', transport: 'http' },
        ],
      },
    });
    expect(
      await bodyOf(
        admin.post(probe('alpha-lead'), {
          body: { kind: 'mcp', server: 'jira' },
        }),
      ),
    ).toEqual({ success: true, message: 'verified' });
    // 整表替换之后原来的 github 不在了。
    expect(
      await bodyOf(
        admin.post(probe('alpha-lead'), {
          body: { kind: 'mcp', server: 'github' },
        }),
      ),
    ).toEqual({ success: false, message: 'mcp server github not found' });
  });
});
