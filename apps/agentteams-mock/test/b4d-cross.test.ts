import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { listWorkers } from '../src/state/resource-lookup';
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
const W = `${API}/workers/alpha-lead`;
const T = `${API}/teams/alpha`;

/** 本域的全部端点（盘点 03 §5、§6 部分、§9.1）：方法 + 一条能命中的具体路径 + 路由名。 */
const ENDPOINTS: [method: string, path: string, name: string][] = [
  ['GET', `${W}/channels/`, 'workerRuntime.channels.list'],
  ['GET', `${W}/channels/types/`, 'workerRuntime.channels.types'],
  ['GET', `${W}/channels/schemas/`, 'workerRuntime.channels.schemas'],
  ['GET', `${W}/channels/qq/`, 'workerRuntime.channels.get'],
  ['PUT', `${W}/channels/qq/`, 'workerRuntime.channels.update'],
  [
    'POST',
    `${W}/channels/qq/conflict-check/`,
    'workerRuntime.channels.conflictCheck',
  ],
  ['POST', `${W}/channels/qq/restart/`, 'workerRuntime.channels.restart'],
  ['GET', `${W}/channels/qq/health/`, 'workerRuntime.channels.health'],
  ['GET', `${W}/channels/qq/qrcode/`, 'workerRuntime.channels.qrcode'],
  [
    'GET',
    `${W}/channels/qq/qrcode/status/?token=qr-1`,
    'workerRuntime.channels.qrcodeStatus',
  ],
  ['GET', `${W}/chats/`, 'workerRuntime.chats.list'],
  ['GET', `${W}/chats/c1/`, 'workerRuntime.chats.get'],
  ['GET', `${W}/chats/c1/status/`, 'workerRuntime.chats.status'],
  ['GET', `${W}/checkpoints/status/`, 'workerRuntime.checkpoints.status'],
  ['GET', `${W}/checkpoints/graph/`, 'workerRuntime.checkpoints.graph'],
  ['GET', `${W}/mcp/`, 'workerRuntime.mcp.list'],
  ['GET', `${W}/approval/`, 'workerRuntime.approval.get'],
  ['PUT', `${W}/approval/`, 'workerRuntime.approval.update'],
  ['GET', `${W}/workspace-files/tree/`, 'workerRuntime.workspaceFiles.tree'],
  [
    'GET',
    `${W}/workspace-files/file-content/?path=MEMORY.md`,
    'workerRuntime.workspaceFiles.content',
  ],
  [
    'GET',
    `${W}/workspace-files/file-metadata/?path=MEMORY.md`,
    'workerRuntime.workspaceFiles.metadata',
  ],
  [
    'PUT',
    `${W}/workspace-files/file-content/?path=MEMORY.md`,
    'workerRuntime.workspaceFiles.write',
  ],
  ['GET', `${W}/files/`, 'workerRuntime.files.list'],
  [
    'GET',
    `${W}/files/download/?key=alpha-lead/AGENTS.md`,
    'workerRuntime.files.download',
  ],
  ['POST', `${W}/files/upload/`, 'workerRuntime.files.upload'],
  ['GET', `${W}/skills/`, 'workerRuntime.skills.list'],
  ['POST', `${W}/skills/`, 'workerRuntime.skills.upload'],
  ['GET', `${W}/plugins/`, 'workerRuntime.plugins.list'],
  ['POST', `${W}/plugins/install/`, 'workerRuntime.plugins.install'],
  ['POST', `${W}/gateway-probe/`, 'workerRuntime.gatewayProbe.run'],
  ['GET', `${T}/files/`, 'workerRuntime.teamFiles.list'],
  [
    'GET',
    `${T}/files/download/?key=teams/alpha/readme.md`,
    'workerRuntime.teamFiles.download',
  ],
  ['POST', `${T}/files/upload/`, 'workerRuntime.teamFiles.upload'],
  ['GET', `${T}/modules/`, 'workerRuntime.teamModules.list'],
  [
    'POST',
    `${T}/modules/teamharness/install/`,
    'workerRuntime.teamModules.install',
  ],
  ['POST', `${API}/packages/`, 'workerRuntime.packages.upload'],
];

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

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

const worker = (name: string, rest: string): string =>
  `${API}/workers/${name}/${rest}`;

describe('路由登记', () => {
  it('每个端点都登记了具名路由，路由名不重复', async () => {
    const routes = list(await bodyOf(admin.get('/__mock/routes')), 'routes');
    const mine = routes.filter((route) =>
      text(route, 'name').startsWith('workerRuntime.'),
    );
    const names = new Set(mine.map((route) => text(route, 'name')));
    expect(
      ENDPOINTS.map((endpoint) => endpoint[2]).filter(
        (name) => !names.has(name),
      ),
    ).toEqual([]);
    expect(names.size).toBe(mine.length);
  });

  it('没有一个端点落到 501 / 404；只有经代理的写请求留下审计', async () => {
    const statuses: [string, number][] = [];
    for (const [method, path] of ENDPOINTS) {
      const reply = await admin.call(
        method,
        path,
        method === 'GET' ? {} : { body: {} },
      );
      statuses.push([`${method} ${path}`, reply.status]);
    }
    expect(statuses.filter(([, status]) => status === 501)).toEqual([]);
    expect(statuses.filter(([, status]) => status === 404)).toEqual([]);
    const unimplemented = await bodyOf(admin.get('/__mock/unimplemented'));
    expect(
      list(unimplemented, 'unimplemented').filter((entry) =>
        JSON.stringify(entry).includes('/api/agentteams/'),
      ),
    ).toEqual([]);

    // 审批 PUT 的空 body 在 BFF 本地 400（不记）；上传 / 探测 / 工作区写不经代理（不记）。
    expect(
      mock.ctx.state.governance.audit.events
        .filter((event) => !event.id.startsWith('audit-seed-'))
        .map((event) => event.details),
    ).toEqual([
      'PUT /api/v1/workers/alpha-lead/channels/qq → upstream 200',
      'POST /api/v1/workers/alpha-lead/channels/qq/conflict-check → upstream 200',
      'POST /api/v1/workers/alpha-lead/channels/qq/restart → upstream 200',
      'POST /api/v1/workers/alpha-lead/plugins/install → upstream 400',
      'POST /api/v1/workers/alpha-lead/gateway-probe → upstream 400',
      'POST /api/v1/teams/alpha/modules/teamharness/install → upstream 400',
    ]);
  });

  it('未登录一律 401', async () => {
    const statuses = new Set<number>();
    const bodies = new Set<string>();
    for (const [method, path] of ENDPOINTS) {
      const response = await mock.app.request(path, { method });
      statuses.add(response.status);
      bodies.add(await response.text());
    }
    expect([...statuses]).toEqual([401]);
    expect([...bodies]).toEqual(['{"error":"Unauthorized"}']);
  });
});

describe('任意 Worker 都有运行面数据', () => {
  it('新出现的 qwenpaw Worker：各面按缺省懒创建，写入后读回', async () => {
    await addWorker('qp-new', 'qwenpaw');
    expect(Object.keys(mock.ctx.state.workerRuntime.workers)).not.toContain(
      'qp-new',
    );

    expect(
      at(await bodyOf(admin.get(worker('qp-new', 'channels/'))), 'console'),
    ).toEqual({ enabled: true, isBuiltin: true });
    expect(await bodyOf(admin.get(worker('qp-new', 'chats/')))).toEqual([]);
    expect(
      at(
        await bodyOf(admin.get(worker('qp-new', 'checkpoints/status/'))),
        'has_checkpoints',
      ),
    ).toBe(false);
    expect(await bodyOf(admin.get(worker('qp-new', 'mcp/')))).toEqual({
      available: true,
      worker: 'qp-new',
      items: [],
    });
    expect(await bodyOf(admin.get(worker('qp-new', 'approval/')))).toEqual({
      approval_level: 'AUTO',
      source: 'controller',
    });
    expect(await bodyOf(admin.get(worker('qp-new', 'plugins/')))).toEqual([]);
    expect(await bodyOf(admin.get(worker('qp-new', 'files/')))).toEqual({
      objects: [],
      prefix: '',
    });
    expect(await bodyOf(admin.get(worker('qp-new', 'skills/')))).toEqual({
      skills: [],
    });
    expect(
      list(
        await bodyOf(admin.get(worker('qp-new', 'workspace-files/tree/'))),
        'entries',
      ).map((entry) => text(entry, 'path')),
    ).toEqual(['MEMORY.md']);

    await admin.put(worker('qp-new', 'approval/'), {
      body: { approval_level: 'STRICT' },
    });
    await admin.post(worker('qp-new', 'plugins/install/'), {
      body: { module: 'teamharness', version: '0.1.0' },
    });
    expect(
      at(
        await bodyOf(admin.get(worker('qp-new', 'approval/'))),
        'approval_level',
      ),
    ).toBe('STRICT');
    expect(
      at(await bodyOf(admin.get(worker('qp-new', 'plugins/'))), 0, 'id'),
    ).toBe('teamharness');
    expect(Object.keys(mock.ctx.state.workerRuntime.workers)).toContain(
      'qp-new',
    );
  });

  it('新出现的其它 runtime Worker：只有通用面（工作区 / 文件 / 技能 / 探测）', async () => {
    await addWorker('oc-new', 'openclaw');
    expect(await statusOf(admin.get(worker('oc-new', 'channels/')))).toBe(404);
    expect(await statusOf(admin.get(worker('oc-new', 'chats/')))).toBe(404);
    expect(await statusOf(admin.get(worker('oc-new', 'mcp/')))).toBe(400);
    expect(await statusOf(admin.get(worker('oc-new', 'approval/')))).toBe(403);
    expect(await statusOf(admin.get(worker('oc-new', 'plugins/')))).toBe(404);
    expect(
      await statusOf(admin.get(worker('oc-new', 'workspace-files/tree/'))),
    ).toBe(200);
    expect(await statusOf(admin.get(worker('oc-new', 'files/')))).toBe(200);
    expect(
      await bodyOf(
        admin.post(worker('oc-new', 'gateway-probe/'), {
          body: { kind: 'model' },
        }),
      ),
    ).toEqual({ success: true, message: 'verified' });
  });
});

describe('worker.deleted 之后同名重建是一张白纸', () => {
  it('频道 / 审批 / 插件 / 工作区的改动都不残留', async () => {
    await admin.put(worker('alpha-lead', 'channels/qq/'), {
      body: { enabled: false, app_id: 'changed' },
    });
    await admin.put(worker('alpha-lead', 'approval/'), {
      body: { approval_level: 'OFF' },
    });
    await admin.post(worker('alpha-lead', 'plugins/install/'), {
      body: { module: 'new-mod', version: '1.0.0' },
    });
    await admin.put(
      worker('alpha-lead', 'workspace-files/file-content/?path=memory/a.md'),
      { body: { content: 'changed' } },
    );

    mock.ctx.events.emit('worker.deleted', { name: 'alpha-lead' });
    expect(Object.keys(mock.ctx.state.workerRuntime.workers)).not.toContain(
      'alpha-lead',
    );
    // 别的 Worker 的记录还在。
    expect(Object.keys(mock.ctx.state.workerRuntime.workers)).toContain(
      'reviewer',
    );

    // 目录里这个名字仍在（本测试只发事件），再访问得到的是缺省而不是旧数据。
    expect(
      await bodyOf(admin.get(worker('alpha-lead', 'channels/qq/'))),
    ).toEqual({ enabled: false, app_id: '', client_secret: '' });
    expect(await bodyOf(admin.get(worker('alpha-lead', 'approval/')))).toEqual({
      approval_level: 'AUTO',
      source: 'controller',
    });
    expect(await bodyOf(admin.get(worker('alpha-lead', 'plugins/')))).toEqual(
      [],
    );
    expect(await bodyOf(admin.get(worker('alpha-lead', 'chats/')))).toEqual([]);
    expect(
      await statusOf(
        admin.get(
          worker(
            'alpha-lead',
            'workspace-files/file-content/?path=memory/a.md',
          ),
        ),
      ),
    ).toBe(404);
    // Team 聚合跟着变。
    expect(
      list(await bodyOf(admin.get(`${T}/modules/`)), 'modules').map((item) =>
        text(item, 'module'),
      ),
    ).toEqual(['teamharness', 'up-to-date-mod', 'inconsistent-mod']);
  });
});

describe("seed: 'empty'", () => {
  it('没有预置记录与对象；开关保持缺省', async () => {
    await admin.post('/__mock/reset', { body: { seed: 'empty' } });
    admin = await loginAs(mock.app, 'admin');
    const slice = at(
      await bodyOf(admin.get('/__mock/state/workerRuntime')),
      'state',
    );
    expect(at(slice, 'workers')).toEqual({});
    expect(at(slice, 'objects')).toEqual({});
    expect(at(slice, 'offline')).toEqual({});
    expect(at(slice, 'probeFailures')).toEqual({});
    expect(at(slice, 'qrSessions')).toEqual({});
    expect(at(slice, 'toggles', 'minioConfigured')).toBe(true);

    expect(await bodyOf(admin.get(worker('alpha-lead', 'skills/')))).toEqual({
      skills: [],
    });
    expect(await bodyOf(admin.get(`${T}/files/`))).toEqual({
      objects: [],
      prefix: '',
      root: 'teams/alpha/',
    });
  });
});
