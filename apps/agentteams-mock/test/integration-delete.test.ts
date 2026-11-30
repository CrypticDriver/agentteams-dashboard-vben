import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { Buffer } from 'node:buffer';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  bodyOf,
  createTestApp,
  list,
  loginAs,
  mxid,
  roomId,
  statusOf,
  text,
} from './helpers';

/**
 * 接缝 3：资源删除之后，各切片里挂在它名下的数据是否清干净——全部走真实的 DELETE 路由。
 *
 * - Worker：配置面（B4b）、运行面与对象（B4d）、Human 的授权引用（B4c）、可观测下发记录（B5b）、
 *   MCP 接入关系（B5a）、Matrix 房间成员（见 integration-matrix）都清；
 * - Worker 删除是异步的（`timing.deleteMs` 之后才真的移除）：窗口内的行为单独一组；
 * - Team：attention、`teams/<name>/` 对象、Human 的授权引用、房间清掉，成员 Worker 留下；
 *   项目 / 任务看板 / trace 不动（源是纯代理，盘点只列了 attention / files / modules）；
 * - Human / Manager：只删自己那一行，不联动别的切片（没有依据说上游会联动）。
 */
const API = '/api/agentteams';
const MAIN = 'agentteams-fs';
const worker = (name: string, rest = ''): string =>
  `${API}/workers/${name}/${rest}`;
const team = (name: string, rest = ''): string =>
  `${API}/teams/${name}/${rest}`;

const CONFIG_TABLES = [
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

async function patch(slice: string, body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', `/__mock/state/${slice}`, { body });
  expect(reply.status).toBe(200);
}

const advance = async (ms: number): Promise<void> => {
  const reply = await admin.post('/__mock/clock', { body: { advance_ms: ms } });
  expect(reply.status).toBe(200);
};

/** 配置面里哪些表有这个 Worker 的数据。 */
function configTables(name: string): string[] {
  const slice = mock.ctx.state.workerConfig;
  return CONFIG_TABLES.filter((table) => Object.hasOwn(slice[table], name));
}

/** 主桶里某前缀下的全部对象键。 */
function bucketKeys(prefix: string): string[] {
  const objects = mock.ctx.state.assets.storage.buckets[MAIN]?.objects ?? {};
  return Object.keys(objects)
    .filter((key) => key.startsWith(prefix))
    .toSorted();
}

function fileForm(name: string, content: string): FormData {
  const form = new FormData();
  form.append('file', new File([Buffer.from(content)], name));
  return form;
}

async function catalogWorkers(server: string): Promise<string[]> {
  const reply = await admin.get(`${API}/mcp-catalog/`);
  expect(reply.status).toBe(200);
  const entry = list(reply.body, 'servers').find(
    (item) => text(item, 'name') === server,
  );
  return list(entry, 'workers').map((ref) => text(ref, 'name'));
}

/**
 * 给 night-owl（独立的 qwenpaw Worker）在每个切片里都留下数据。
 * 先唤醒：可观测下发只对在运行的 Worker 记账。
 */
async function dirtyNightOwl(): Promise<void> {
  await patch('resources', { timing: { wakeMs: 0 } });
  expect(await statusOf(admin.post(worker('night-owl', 'wake/')))).toBe(200);
  expect(at(await bodyOf(admin.get(worker('night-owl'))), 'phase')).toBe(
    'Running',
  );

  // B4b 配置面。
  const config = await Promise.all([
    admin.put(worker('night-owl', 'runtime-config/'), {
      body: { max_iters: 99 },
      headers: { 'if-match': '"rev-1"' },
    }),
    admin.call('PATCH', worker('night-owl', 'tools/read_file/'), {
      body: { enabled: false },
    }),
    admin.post(worker('night-owl', 'loops/custom/'), {
      body: { id: 'extra', name: 'Extra', slash_command: 'extra' },
    }),
    admin.put(worker('night-owl', 'coding-cli/opencode/settings/'), {
      body: { model: 'x' },
    }),
    admin.post(worker('night-owl', 'coding-cli/opencode/install/'), {
      body: { action: 'install' },
    }),
  ]);
  expect(config.map((reply) => reply.status)).toEqual([
    200, 200, 201, 200, 202,
  ]);
  await patch('workerConfig', {
    switches: {
      codingCliUnavailable: ['reviewer', 'night-owl'],
      restartConflict: ['night-owl', 'coder'],
    },
  });

  // B4d 运行面与对象。
  const runtime = await Promise.all([
    admin.put(worker('night-owl', 'channels/qq/'), {
      body: { enabled: true, app_id: 'changed' },
    }),
    admin.put(worker('night-owl', 'approval/'), {
      body: { approval_level: 'OFF' },
    }),
    admin.post(worker('night-owl', 'files/upload/'), {
      body: fileForm('memo.txt', 'x'),
    }),
  ]);
  expect(runtime.map((reply) => reply.status)).toEqual([200, 200, 200]);
  await patch('workerRuntime', {
    probeFailures: { 'night-owl': 'timeout' },
    objects: {
      'night-owl/AGENTS.md': {
        base64: Buffer.from('# AGENTS\n').toString('base64'),
        contentType: 'text/markdown',
        lastModified: '2026-01-15T00:00:00.000Z',
      },
    },
  });

  // B4c：Human 的授权引用。
  const human = await admin.put(`${API}/humans/alice/`, {
    body: { accessibleWorkers: ['coder', 'night-owl'] },
  });
  expect(human.status).toBe(200);

  // B5b：可观测配置下发记录 + 强制未运行名单。
  const applied = await admin.post(`${API}/observability/`, {
    body: { action: 'apply', workers: ['night-owl', 'coder'] },
  });
  expect(applied.status).toBe(200);
  await patch('governance', {
    observability: { offlineWorkers: ['night-owl', 'tester'] },
  });

  // B5a：spec 之外额外加的 MCP 接入关系。
  await patch('assets', {
    mcp: { workerRefs: { 'flaky-search': ['night-owl', 'coder'] } },
  });
  // 运行面的显式离线开关放最后（它会让上面的下发报「未运行」）。
  await patch('workerRuntime', { offline: { 'night-owl': true } });
}

function expectNightOwlDirty(): void {
  const { state } = mock.ctx;
  expect(configTables('night-owl')).toEqual([
    'runtimeConfig',
    'tools',
    'loopCustoms',
    'codingCli',
  ]);
  expect(Object.keys(state.workerConfig.installTasks)).toHaveLength(1);
  expect(Object.keys(state.workerRuntime.workers)).toContain('night-owl');
  expect(bucketKeys('night-owl/')).toEqual(['night-owl/AGENTS.md']);
  expect(bucketKeys('agents/night-owl/')).toEqual([
    'agents/night-owl/memo.txt',
  ]);
  expect(state.people.humans.alice?.accessibleWorkers).toEqual([
    'coder',
    'night-owl',
  ]);
  expect(
    Object.keys(state.governance.observability.applied).toSorted(),
  ).toEqual(['coder', 'night-owl']);
}

function expectNightOwlGone(): void {
  const { state } = mock.ctx;
  // B4a
  expect(state.resources.workers['night-owl']).toBeUndefined();
  expect(state.resources.souls['night-owl']).toBeUndefined();
  expect(
    state.resources.transitions.filter((item) => item.name === 'night-owl'),
  ).toEqual([]);
  // B4b
  expect(configTables('night-owl')).toEqual([]);
  expect(state.workerConfig.installTasks).toEqual({});
  expect(state.workerConfig.switches.codingCliUnavailable).toEqual([
    'reviewer',
  ]);
  expect(state.workerConfig.switches.restartConflict).toEqual(['coder']);
  // B4d
  expect(Object.keys(state.workerRuntime.workers)).not.toContain('night-owl');
  expect(state.workerRuntime.offline).toEqual({});
  expect(state.workerRuntime.probeFailures).toEqual({});
  expect(bucketKeys('night-owl/')).toEqual([]);
  expect(bucketKeys('agents/night-owl/')).toEqual([]);
  // B4c
  expect(state.people.humans.alice?.accessibleWorkers).toEqual(['coder']);
  // B5b
  expect(Object.keys(state.governance.observability.applied)).toEqual([
    'coder',
  ]);
  expect(state.governance.observability.offlineWorkers).toEqual(['tester']);
  // B5a
  expect(state.assets.mcp.workerRefs).toEqual({ 'flaky-search': ['coder'] });
}

describe('删除 Worker：每个切片都清干净', () => {
  it('night-owl 在各切片留了数据 → DELETE 之后一处不剩，别的 Worker 不受影响', async () => {
    await dirtyNightOwl();
    expectNightOwlDirty();
    expect(await catalogWorkers('legacy-search')).toEqual(['night-owl']);
    const coderConfig = structuredClone(
      mock.ctx.state.workerConfig.memberConfig.coder,
    );
    const coderFiles = bucketKeys('coder/');

    await patch('resources', { timing: { deleteMs: 0 } });
    expect(await statusOf(admin.delete(worker('night-owl')))).toBe(204);
    expect(await statusOf(admin.get(worker('night-owl')))).toBe(404);

    expectNightOwlGone();
    // 只在它的 spec 里声明的 MCP Server 不再出现在目录里；别人还引用的照常。
    const catalog = await bodyOf(admin.get(`${API}/mcp-catalog/`));
    expect(
      list(catalog, 'servers').map((item) => text(item, 'name')),
    ).not.toContain('legacy-search');
    expect(await catalogWorkers('flaky-search')).toEqual(['coder']);
    // 别的 Worker 的数据原样。
    expect(mock.ctx.state.workerConfig.memberConfig.coder).toEqual(coderConfig);
    expect(bucketKeys('coder/')).toEqual(coderFiles);

    // 名下的子资源端点：Worker 不存在。
    const gone = await Promise.all([
      statusOf(admin.get(worker('night-owl', 'runtime-config/'))),
      statusOf(admin.get(worker('night-owl', 'tools/'))),
      statusOf(admin.get(worker('night-owl', 'channels/'))),
      statusOf(admin.get(worker('night-owl', 'plugins/'))),
    ]);
    expect(gone).toEqual([404, 404, 404, 404]);
    // 文件区按源不查 Worker 是否存在：空目录。
    expect(await bodyOf(admin.get(worker('night-owl', 'files/')))).toEqual({
      objects: [],
      prefix: '',
    });
  });

  it('同名重建是一张白纸：不带上一个 Worker 的配置、文件、故障开关', async () => {
    await dirtyNightOwl();
    await patch('resources', { timing: { deleteMs: 0, createMs: 0 } });
    expect(await statusOf(admin.delete(worker('night-owl')))).toBe(204);
    expect(await statusOf(admin.get(worker('night-owl')))).toBe(404);

    const created = await admin.post(`${API}/workers/`, {
      body: { name: 'night-owl', runtime: 'qwenpaw' },
    });
    expect(created.status).toBe(201);
    const config = await admin.get(worker('night-owl', 'runtime-config/'));
    expect(config.headers.get('etag')).toBe('"rev-1"');
    expect(at(config.body, 'max_iters')).not.toBe(99);
    expect(await bodyOf(admin.get(worker('night-owl', 'approval/')))).toEqual({
      approval_level: 'AUTO',
      source: 'controller',
    });
    expect(await bodyOf(admin.get(worker('night-owl', 'files/')))).toEqual({
      objects: [],
      prefix: '',
    });
    // 探测不再带着旧的故障开关。
    expect(
      await bodyOf(
        admin.post(worker('night-owl', 'gateway-probe/'), {
          body: { kind: 'model' },
        }),
      ),
    ).toEqual({ success: true, message: 'verified' });
  });
});

describe('删除 Worker 的异步窗口（deleteMs 之内）', () => {
  it('窗口内读照常、主表写 409、其它域的写被接受但随删除一起丢掉；到点后全部 404', async () => {
    await dirtyNightOwl();
    expect(await statusOf(admin.delete(worker('night-owl')))).toBe(204);

    // 读：主表与各子资源都还在（phase 不变）。
    expect(at(await bodyOf(admin.get(worker('night-owl'))), 'phase')).toBe(
      'Running',
    );
    expect(
      await statusOf(admin.get(worker('night-owl', 'runtime-config/'))),
    ).toBe(200);
    expect(await statusOf(admin.get(worker('night-owl', 'channels/')))).toBe(
      200,
    );
    expectNightOwlDirty();

    // 主表的写与两条重启：409 / 失败，不改状态。
    const refused = await admin.post(worker('night-owl', 'sleep/'));
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({
      message: 'worker night-owl is being deleted',
    });
    await patch('workerConfig', { switches: { restartConflict: [] } });
    const restart = await admin.post(
      worker('night-owl', 'runtime-config/restart/'),
    );
    expect(restart.status).toBe(409);
    // 重复删除幂等。
    expect(await statusOf(admin.delete(worker('night-owl')))).toBe(204);

    // 其它域的写不拦（上游的子资源接口不知道 Worker 正在删）：照常成功…
    const late = await Promise.all([
      admin.put(worker('night-owl', 'approval/'), {
        body: { approval_level: 'AUTO' },
      }),
      admin.call('PATCH', worker('night-owl', 'tools/read_file/'), {
        body: { enabled: true },
      }),
      admin.post(worker('night-owl', 'files/upload/'), {
        body: fileForm('late.txt', 'y'),
      }),
    ]);
    expect(late.map((reply) => reply.status)).toEqual([200, 200, 200]);
    // （此时 `night-owl/` 目录已存在，上传落在它下面。）
    expect(bucketKeys('night-owl/')).toEqual([
      'night-owl/AGENTS.md',
      'night-owl/late.txt',
    ]);

    // …到点后和别的数据一起清掉。
    await patch('workerConfig', {
      switches: { restartConflict: ['night-owl', 'coder'] },
    });
    await advance(3000);
    expect(await statusOf(admin.get(worker('night-owl')))).toBe(404);
    expectNightOwlGone();
    expect(
      await statusOf(
        admin.put(worker('night-owl', 'approval/'), {
          body: { approval_level: 'OFF' },
        }),
      ),
    ).toBe(404);
  });

  it('窗口内不能把正在删除的 Worker 编进新团队', async () => {
    expect(await statusOf(admin.delete(worker('night-owl')))).toBe(204);
    const reply = await admin.post(`${API}/teams/`, {
      body: {
        name: 'omega',
        workerMembers: [
          { name: 'scout', role: 'team_leader' },
          { name: 'night-owl', role: 'worker' },
        ],
      },
    });
    expect(reply.status).toBeGreaterThanOrEqual(400);
    expect(mock.ctx.state.resources.teams.omega).toBeUndefined();
  });
});

describe('删除 Team', () => {
  it('alpha：attention、团队文件、Human 授权引用、房间清掉；成员 Worker 留下并脱离团队；项目与任务看板不动', async () => {
    const { state } = mock.ctx;
    expect(Object.keys(state.resources.attention)).toContain('alpha');
    expect(bucketKeys('teams/alpha/').length).toBeGreaterThan(0);
    expect(state.people.humans.alice?.accessibleTeams).toEqual(['alpha']);
    const projects = structuredClone(state.projects);
    const board = structuredClone(state.resources.taskBoard);
    const coderConfig = structuredClone(state.workerConfig.memberConfig.coder);
    const leadFiles = bucketKeys('alpha-lead/');

    expect(await statusOf(admin.delete(team('alpha')))).toBe(204);
    expect(
      list(await bodyOf(admin.get(`${API}/teams/`)), 'teams').map((item) =>
        text(item, 'name'),
      ),
    ).not.toContain('alpha');

    expect(Object.keys(state.resources.attention)).not.toContain('alpha');
    expect(bucketKeys('teams/alpha/')).toEqual([]);
    expect(state.people.humans.alice?.accessibleTeams).toEqual([]);
    // 团队房间与负责人私聊关闭（成员全部离开）。
    for (const room of [roomId('alpha-team'), roomId('alpha-lead-dm')]) {
      const members = state.matrix.rooms[room]?.members ?? {};
      expect(
        Object.values(members).every((entry) => entry.membership === 'leave'),
      ).toBe(true);
    }

    // 成员 Worker：还在，team / role 置空，自己的数据不动。
    for (const name of ['alpha-lead', 'coder', 'reviewer']) {
      const body = await bodyOf(admin.get(worker(name)));
      expect([name, at(body, 'team'), at(body, 'role')]).toEqual([
        name,
        '',
        '',
      ]);
    }
    expect(state.workerConfig.memberConfig.coder).toEqual(coderConfig);
    expect(bucketKeys('alpha-lead/')).toEqual(leadFiles);
    expect(state.matrix.rooms[roomId('coder')]?.members[mxid('coder')]).toEqual(
      expect.objectContaining({ membership: 'join' }),
    );

    // 不联动的部分：团队名下的项目、任务看板原样保留。
    expect(state.projects).toEqual(projects);
    expect(state.resources.taskBoard).toEqual(board);
    expect(
      list(await bodyOf(admin.get(`${API}/projects/`)), 'projects').map(
        (project) => text(project, 'project_id'),
      ),
    ).toContain('proj-login');

    // 团队名下的子资源端点。
    expect(await statusOf(admin.get(team('alpha', 'modules/')))).toBe(404);
    expect(await bodyOf(admin.get(team('alpha', 'files/')))).toEqual({
      objects: [],
      prefix: '',
      root: 'teams/alpha/',
    });
  });

  it('解散团队后成员可以单独删除（之前被团队占着删不了）', async () => {
    await patch('resources', { timing: { deleteMs: 0 } });
    expect(await statusOf(admin.delete(worker('reviewer')))).toBe(409);
    expect(await statusOf(admin.delete(team('alpha')))).toBe(204);
    expect(await statusOf(admin.delete(worker('reviewer')))).toBe(204);
    expect(await statusOf(admin.get(worker('reviewer')))).toBe(404);
    expect(configTables('reviewer')).toEqual([]);
    expect(Object.keys(mock.ctx.state.workerRuntime.workers)).not.toContain(
      'reviewer',
    );
  });
});

describe('删除 Human / Manager：只删自己，不联动', () => {
  it('human：行没了；文件区 / 回收站保留；团队里的引用、Matrix 账号与房间不动', async () => {
    const { state } = mock.ctx;
    const areas = structuredClone(state.people.fileAreas);
    const teams = structuredClone(state.resources.teams);
    const matrix = structuredClone(state.matrix);
    const emitted: unknown[] = [];
    mock.ctx.events.on('human.deleted', (payload) => emitted.push(payload));

    expect(await statusOf(admin.delete(`${API}/humans/alice/`))).toBe(204);
    expect(await statusOf(admin.get(`${API}/humans/alice/`))).toBe(404);
    expect(emitted).toEqual([{ name: 'alice' }]);

    expect(state.people.fileAreas).toEqual(areas);
    expect(state.resources.teams).toEqual(teams);
    expect(state.matrix).toEqual(matrix);
  });

  it('manager：行没了；Worker / Team / Human 三张表不动', async () => {
    const { state } = mock.ctx;
    const names = Object.keys(state.people.managers);
    const target = names.find((name) => name !== 'default') ?? names[0] ?? '';
    const workers = structuredClone(state.resources.workers);
    const teams = structuredClone(state.resources.teams);
    const humans = structuredClone(state.people.humans);
    const emitted: unknown[] = [];
    mock.ctx.events.on('manager.deleted', (payload) => emitted.push(payload));

    const reply = await admin.delete(`${API}/managers/${target}/`);
    expect(reply.status).toBe(204);
    expect(emitted).toEqual([{ name: target }]);
    expect(Object.keys(state.people.managers)).not.toContain(target);
    expect(state.resources.workers).toEqual(workers);
    expect(state.resources.teams).toEqual(teams);
    expect(state.people.humans).toEqual(humans);
  });
});
