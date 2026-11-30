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
  statusOf,
  text,
  waitFor,
} from './helpers';

const HUMANS = '/api/agentteams/humans/';
const human = (name: string): string => `/api/agentteams/humans/${name}/`;

const PROXY_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';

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

async function setSwitches(switches: Record<string, unknown>): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/people', {
    body: { switches },
  });
  expect(reply.status).toBe(200);
}

async function names(): Promise<string[]> {
  const body = await bodyOf(admin.get(HUMANS));
  return list(body).map((row) => text(row, 'name'));
}

describe('humans：列表与详情（03 §7.1）', () => {
  it('列表：13 人，种子目录的三个在最前；行不带初始密码与授权表', async () => {
    const reply = await admin.get(HUMANS);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toContain('application/json');
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.headers.get('pragma')).toBe('no-cache');
    expect(reply.headers.get('expires')).toBe('0');
    expect(list(reply.body).map((row) => text(row, 'name'))).toEqual([
      'admin',
      'alice',
      'observer',
      'operator',
      'viewer',
      'l1',
      'l2',
      'l3',
      'legacy',
      'nolevel',
      'timeout',
      'wang-pending',
      'zhao-failed',
    ]);
    const alice = list(reply.body).find((row) => at(row, 'name') === 'alice');
    expect(alice).toEqual({
      name: 'alice',
      displayName: 'Alice',
      phase: 'Active',
      permissionLevel: 2,
      matrixUserID: mxid('alice'),
      initialPassword: '',
      rooms: at(alice, 'rooms'),
      message: '',
      accessibleTeams: ['alpha'],
      accessibleWorkers: ['coder'],
      email: 'alice@example.test',
      note: 'alpha 团队业务对接人',
    });
    // 不带尾斜杠也是同一条路由。
    expect(await statusOf(admin.get('/api/agentteams/humans'))).toBe(200);
  });

  it('列表覆盖三种 phase、缺省等级与系统管理员行', async () => {
    const rows = list(await bodyOf(admin.get(HUMANS)));
    const row = (name: string) => rows.find((r) => at(r, 'name') === name);
    expect(at(row('admin'), 'systemAdmin')).toBe(true);
    expect(at(row('admin'), 'permissionLevel')).toBe(1);
    expect(at(row('wang-pending'), 'phase')).toBe('Pending');
    expect(at(row('zhao-failed'), 'phase')).toBe('Failed');
    expect(at(row('zhao-failed'), 'message')).toBe(
      'matrix account provisioning failed: M_USER_IN_USE',
    );
    expect(row('zhao-failed')).not.toHaveProperty('permissionLevel');
    expect(row('nolevel')).not.toHaveProperty('permissionLevel');
    // Dashboard 3 级账号 l1 = CR 1 级；1 级账号 l3 = CR 3 级。
    expect(at(row('l1'), 'permissionLevel')).toBe(1);
    expect(at(row('l3'), 'permissionLevel')).toBe(3);
  });

  it('详情：带初始密码、modelAccess、workspaceAccess；不存在 404 {message}', async () => {
    const reply = await admin.get(human('alice'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(at(reply.body, 'initialPassword')).toBe('Al1ce-Init-7f3a9c');
    expect(at(reply.body, 'modelAccess', 'scopes', 1)).toEqual({
      role: 'team_leader',
      table: 'shared-grants',
    });
    expect(at(reply.body, 'workspaceAccess', 'grants')).toEqual([
      { team: 'alpha', paths: ['files/shared/**'], mode: 'read' },
    ]);

    const missing = await admin.get(human('nobody'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'human nobody not found' });
    expect(missing.headers.get('cache-control')).toBe(PROXY_CACHE);
  });

  it('只读账号（1 级 / 2 级）也能读列表与详情', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    expect(await statusOf(viewer.get(HUMANS))).toBe(200);
    expect(await statusOf(viewer.get(human('alice')))).toBe(200);
    const operator = await loginAs(mock.app, 'operator');
    expect(await statusOf(operator.get(HUMANS))).toBe(200);
  });
});

describe('humans：创建（POST）', () => {
  it('创建 → 201，列表 / 详情立刻可见，Pending 过一会儿变 Active', async () => {
    await setSwitches({ transitionDelayMs: 20 });
    const reply = await admin.post(HUMANS, {
      body: {
        name: 'bob',
        displayName: '鲍勃',
        permissionLevel: 3,
        accessibleTeams: ['beta'],
        accessibleWorkers: ['tester'],
        email: 'bob@example.test',
        note: '外包',
      },
    });
    expect(reply.status).toBe(201);
    expect(reply.headers.get('content-type')).toContain('application/json');
    expect(reply.body).toEqual({
      name: 'bob',
      displayName: '鲍勃',
      phase: 'Pending',
      permissionLevel: 3,
      matrixUserID: mxid('bob'),
      initialPassword: 'Init-bob-0001',
      rooms: [],
      message: '',
      accessibleTeams: ['beta'],
      accessibleWorkers: ['tester'],
      email: 'bob@example.test',
      note: '外包',
    });

    expect(await names()).toContain('bob');
    const detail = await bodyOf(admin.get(human('bob')));
    expect(at(detail, 'initialPassword')).toBe('Init-bob-0001');
    const row = list(await bodyOf(admin.get(HUMANS))).find(
      (r) => at(r, 'name') === 'bob',
    );
    expect(at(row, 'initialPassword')).toBe('');

    await waitFor(() => mock.ctx.state.people.humans.bob?.phase === 'Active');
    expect(at(await bodyOf(admin.get(human('bob'))), 'phase')).toBe('Active');
    expect(
      at(
        await bodyOf(admin.get('/api/agentteams/cluster-status/')),
        'totalHumans',
      ),
    ).toBe(14);
  });

  it('只给 name：等级缺省 2、显示名 = name、授权为空', async () => {
    const reply = await admin.post(HUMANS, { body: { name: 'carol' } });
    expect(reply.status).toBe(201);
    expect(reply.body).toEqual({
      name: 'carol',
      displayName: 'carol',
      phase: 'Pending',
      permissionLevel: 2,
      matrixUserID: mxid('carol'),
      initialPassword: 'Init-carol-0001',
      rooms: [],
      message: '',
      accessibleTeams: [],
      accessibleWorkers: [],
    });
  });

  it('校验：缺 name / 非法 name / 重名 / 非法等级 / 悬空引用', async () => {
    const cases: [unknown, number, string][] = [
      [{}, 400, 'name is required'],
      [{ name: '  ' }, 400, 'name is required'],
      [{ name: 'a/b' }, 400, 'invalid human name: a/b'],
      [{ name: '..' }, 400, 'invalid human name: ..'],
      [{ name: 'alice' }, 409, 'human alice already exists'],
      [
        { name: 'dave', permissionLevel: 9 },
        400,
        'permissionLevel must be 1, 2 or 3',
      ],
      [
        { name: 'dave', accessibleTeams: ['ghost'] },
        400,
        'team ghost not found',
      ],
      [
        { name: 'dave', accessibleWorkers: ['ghost'] },
        400,
        'worker ghost not found',
      ],
    ];
    const seen: [number, unknown][] = [];
    for (const [body] of cases) {
      const reply = await admin.post(HUMANS, { body });
      seen.push([reply.status, reply.body]);
    }
    expect(seen).toEqual(
      cases.map(([, status, message]) => [status, { message }]),
    );
    expect(await names()).not.toContain('dave');

    const garbage = await admin.post(HUMANS, {
      body: 'not json',
      headers: { 'content-type': 'application/json' },
    });
    expect(garbage.status).toBe(400);
    expect(garbage.body).toEqual({ message: 'invalid request body' });
  });
});

describe('humans：更新（PUT / PATCH）', () => {
  it('合并语义：缺省键不变、出现的键整体替换、[] 清空、null 删除、只读键忽略', async () => {
    const reply = await admin.put(human('alice'), {
      body: {
        // 只读键与未知键：原样回传也不生效。
        name: 'mallory',
        phase: 'Failed',
        matrixUserID: '@mallory:evil',
        initialPassword: 'hacked',
        rooms: ['!x:y'],
        systemAdmin: true,
        capabilities: ['x'],
        // 可写键。
        displayName: '爱丽丝',
        permissionLevel: 1,
        accessibleTeams: ['alpha', 'beta'],
        accessibleWorkers: [],
        groupAllowFrom: ['@bob:agentteams.local'],
        note: null,
        modelAccess: { scopes: [] },
      },
    });
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    const detail = await bodyOf(admin.get(human('alice')));
    expect(reply.body).toEqual(detail);
    expect(detail).toEqual({
      name: 'alice',
      displayName: '爱丽丝',
      phase: 'Active',
      permissionLevel: 1,
      matrixUserID: mxid('alice'),
      initialPassword: 'Al1ce-Init-7f3a9c',
      rooms: at(detail, 'rooms'),
      message: '',
      accessibleTeams: ['alpha', 'beta'],
      accessibleWorkers: [],
      groupAllowFrom: ['@bob:agentteams.local'],
      email: 'alice@example.test',
      modelAccess: { scopes: [] },
      workspaceAccess: at(detail, 'workspaceAccess'),
    });
    expect(at(detail, 'workspaceAccess', 'restrictions', 0, 'team')).toBe(
      'beta',
    );
    expect(mock.ctx.state.people.humans).not.toHaveProperty('mallory');

    // 列表同步可见。
    const row = list(await bodyOf(admin.get(HUMANS))).find(
      (r) => at(r, 'name') === 'alice',
    );
    expect(at(row, 'displayName')).toBe('爱丽丝');
    expect(at(row, 'accessibleTeams')).toEqual(['alpha', 'beta']);
    expect(row).not.toHaveProperty('note');
  });

  it('pATCH：顶层与 spec.* 等价，同名时顶层优先；null 清掉等级与授权表', async () => {
    const reply = await admin.call('PATCH', human('observer'), {
      body: {
        spec: { displayName: 'from-spec', email: 'o@example.test' },
        displayName: '观察员',
        permissionLevel: null,
        workspaceAccess: {
          grants: [{ team: 'beta', paths: ['files/**'], mode: 'write' }],
        },
      },
    });
    expect(reply.status).toBe(200);
    const detail = await bodyOf(admin.get(human('observer')));
    expect(reply.body).toEqual(detail);
    expect(at(detail, 'displayName')).toBe('观察员');
    expect(at(detail, 'email')).toBe('o@example.test');
    expect(detail).not.toHaveProperty('permissionLevel');
    expect(at(detail, 'workspaceAccess', 'grants', 0, 'mode')).toBe('write');

    const cleared = await admin.call('PATCH', human('observer'), {
      body: { workspaceAccess: null, email: '' },
    });
    expect(cleared.body).not.toHaveProperty('workspaceAccess');
    expect(cleared.body).not.toHaveProperty('email');
  });

  it('校验：不存在 404、非对象 400、非法等级 400、新加的悬空引用 400', async () => {
    const missing = await admin.put(human('nobody'), { body: {} });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'human nobody not found' });

    const garbage = await admin.put(human('alice'), {
      body: '[1]',
      headers: { 'content-type': 'application/json' },
    });
    expect(garbage.status).toBe(400);
    expect(garbage.body).toEqual({ message: 'invalid request body' });

    const level = await admin.put(human('alice'), {
      body: { permissionLevel: 0 },
    });
    expect(level.status).toBe(400);
    expect(level.body).toEqual({
      message: 'permissionLevel must be 1, 2 or 3',
    });

    const dangling = await admin.call('PATCH', human('alice'), {
      body: { accessibleTeams: ['alpha', 'ghost'] },
    });
    expect(dangling.status).toBe(400);
    expect(dangling.body).toEqual({ message: 'team ghost not found' });
    expect(
      at(await bodyOf(admin.get(human('alice'))), 'accessibleTeams'),
    ).toEqual(['alpha']);
  });

  it('开关 humanPutStatus=405：PUT 被拒，PATCH 仍然可用（客户端回落路径）', async () => {
    await setSwitches({ humanPutStatus: 405 });
    const put = await admin.put(human('alice'), { body: { note: 'x' } });
    expect(put.status).toBe(405);
    expect(put.body).toEqual({ message: 'method not allowed' });
    const patch = await admin.call('PATCH', human('alice'), {
      body: { note: 'via patch' },
    });
    expect(patch.status).toBe(200);
    expect(at(await bodyOf(admin.get(human('alice'))), 'note')).toBe(
      'via patch',
    );

    await setSwitches({ humanPutStatus: 404 });
    const gone = await admin.put(human('alice'), { body: { note: 'x' } });
    expect(gone.status).toBe(404);
    expect(gone.body).toEqual({ message: 'not found' });
  });
});

describe('humans：删除（DELETE）', () => {
  it('删除 → 204 空体，列表 / 详情不再可见，发出 human.deleted；文件区保留给同名重建', async () => {
    const events: string[] = [];
    mock.ctx.events.on('human.deleted', ({ name }) => {
      events.push(name);
    });
    const reply = await admin.delete(human('alice'));
    expect(reply.status).toBe(204);
    expect(reply.text).toBe('');
    expect(events).toEqual(['alice']);
    expect(await names()).not.toContain('alice');
    expect(await statusOf(admin.get(human('alice')))).toBe(404);
    expect(
      at(
        await bodyOf(admin.get('/api/agentteams/cluster-status/')),
        'totalHumans',
      ),
    ).toBe(12);

    // 文件类接口跟着 404；重复删除 404。
    const files = await admin.get(`${human('alice')}files/`);
    expect(files.status).toBe(404);
    expect(files.body).toEqual({
      code: 'not_found',
      message: 'human alice not found',
    });
    const again = await admin.delete(human('alice'));
    expect(again.status).toBe(404);
    expect(again.body).toEqual({ message: 'human alice not found' });

    // 同名重建：之前的对象还在。
    expect(
      await statusOf(admin.post(HUMANS, { body: { name: 'alice' } })),
    ).toBe(201);
    const listing = await bodyOf(admin.get(`${human('alice')}files/`));
    expect(list(listing, 'entries').map((e) => text(e, 'name'))).toContain(
      'readme.md',
    );
  });

  it('系统管理员行不能删', async () => {
    const reply = await admin.delete(human('admin'));
    expect(reply.status).toBe(403);
    expect(reply.body).toEqual({
      message: 'system admin human cannot be deleted',
    });
    expect(await names()).toContain('admin');
  });

  it('团队 / Worker 被删后，授权引用跟着清掉', async () => {
    mock.ctx.events.emit('team.deleted', { name: 'alpha' });
    mock.ctx.events.emit('worker.deleted', { name: 'coder' });
    const detail = await bodyOf(admin.get(human('alice')));
    expect(at(detail, 'accessibleTeams')).toEqual([]);
    expect(at(detail, 'accessibleWorkers')).toEqual([]);
    expect(
      at(await bodyOf(admin.get(human('observer'))), 'accessibleWorkers'),
    ).toEqual(['tester']);
  });
});

describe('humans：权限与环境', () => {
  it('1 级账号：写操作 403，body 与源逐字一致，状态不变', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const create = await viewer.post(HUMANS, { body: { name: 'eve' } });
    expect(create.status).toBe(403);
    expect(create.body).toEqual(denied(1, 'create', '*'));

    const put = await viewer.put(human('alice'), { body: { note: 'x' } });
    expect(put.status).toBe(403);
    expect(put.body).toEqual(denied(1, 'update', 'alice'));

    const patch = await viewer.call('PATCH', human('alice'), {
      body: { note: 'x' },
    });
    expect(patch.status).toBe(403);
    expect(patch.body).toEqual(denied(1, 'update', 'alice'));

    const remove = await viewer.delete(human('alice'));
    expect(remove.status).toBe(403);
    expect(remove.body).toEqual(denied(1, 'delete', 'alice'));

    expect(await names()).toHaveLength(13);
    expect(at(await bodyOf(admin.get(human('alice'))), 'note')).toBe(
      'alpha 团队业务对接人',
    );
  });

  it('2 级账号：同样不能写；3 级 Matrix 账号（l1）可以', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const create = await operator.post(HUMANS, { body: { name: 'eve' } });
    expect(create.status).toBe(403);
    expect(create.body).toEqual(denied(2, 'create', '*'));
    const remove = await operator.delete(human('alice'));
    expect(remove.body).toEqual(denied(2, 'delete', 'alice'));
    // RBAC 先于存在性：不存在的名字也是 403。
    const ghost = await operator.put(human('nobody'), { body: {} });
    expect(ghost.status).toBe(403);

    const l1 = await loginAs(mock.app, 'l1', 'l1pass');
    expect(await statusOf(l1.post(HUMANS, { body: { name: 'eve' } }))).toBe(
      201,
    );
    expect(await statusOf(l1.delete(human('eve')))).toBe(204);
  });

  it('未登录 401', async () => {
    const anonymous = new Browser(mock.app);
    const cases: [string, string][] = [
      ['GET', HUMANS],
      ['POST', HUMANS],
      ['GET', human('alice')],
      ['PUT', human('alice')],
      ['PATCH', human('alice')],
      ['DELETE', human('alice')],
    ];
    const seen: [number, unknown][] = [];
    for (const [method, path] of cases) {
      const reply = await anonymous.call(method, path);
      seen.push([reply.status, reply.body]);
    }
    expect(seen).toEqual(cases.map(() => [401, { error: 'Unauthorized' }]));
  });

  it('controller 不可达：读写都 502', async () => {
    const down = await admin.post('/__mock/deployment', {
      body: { controllerHealthy: false },
    });
    expect(down.status).toBe(200);
    expect(await statusOf(admin.get(HUMANS))).toBe(502);
    expect(await statusOf(admin.get(human('alice')))).toBe(502);
    expect(await statusOf(admin.post(HUMANS, { body: { name: 'x' } }))).toBe(
      502,
    );
    expect(await statusOf(admin.put(human('alice'), { body: {} }))).toBe(502);
    expect(await statusOf(admin.delete(human('alice')))).toBe(502);
    expect(mock.ctx.state.people.humans).toHaveProperty('alice');
  });

  it('seed: "empty"：没有人，创建之后才出现', async () => {
    await admin.post('/__mock/reset', { body: { seed: 'empty' } });
    admin = await loginAs(mock.app, 'admin');
    expect(await bodyOf(admin.get(HUMANS))).toEqual([]);
    expect(await statusOf(admin.get(human('alice')))).toBe(404);
    expect(await statusOf(admin.post(HUMANS, { body: { name: 'solo' } }))).toBe(
      201,
    );
    expect(await names()).toEqual(['solo']);
    expect(
      at(await bodyOf(admin.get(`${human('solo')}quota/`)), 'quotaBytes'),
    ).toBeNull();
  });
});
