import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
const NACOS = `${API}/skills/nacos`;
const NOW = '2026-01-15T08:00:00.000Z';
const NOW_MS = Date.parse(NOW);
/** 种子里「上次同步」= 启动前一天（盘点时间整体平移到启动时刻）。 */
const SEED_SYNC_AT = '2026-01-14T08:00:00.000Z';
const SEED_URL = 'nacos://nacos.corp.example:8848/public';

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  vi.useRealTimers();
  mock.ctx.reset();
});

async function control(path: string, body: unknown): Promise<void> {
  const reply = await admin.post(path, { body });
  expect(reply.status).toBe(200);
}

async function patchAssets(body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/assets', { body });
  expect(reply.status).toBe(200);
}

function denial(
  level: number,
  action: string,
  resourceType: string,
  resourceName: string,
): Record<string, unknown> {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "${action}" ${resourceType} 操作`,
    action,
    resourceType,
    resourceName,
  };
}

const cookieOf = (client: Client): string =>
  `at_dash_sess=${client.cookie('at_dash_sess') ?? ''}`;

async function download(
  path: string,
): Promise<{ bytes: Uint8Array; headers: Headers; status: number }> {
  const response = await mock.app.request(path, {
    headers: { cookie: cookieOf(admin) },
  });
  return {
    status: response.status,
    headers: response.headers,
    bytes: new Uint8Array(await response.arrayBuffer()),
  };
}

const skillNamed = async (name: string): Promise<unknown> => {
  const reply = await admin.get(`${API}/skills/`);
  return list(reply.body, 'skills').find(
    (skill) => text(skill, 'name') === name,
  );
};

const removeConfig = () =>
  admin.delete(
    `${API}/storage/buckets/agentteams-fs/objects/skills/config/nacos.json/`,
  );

/** 打开 SSE 流，返回逐帧读取的函数。 */
async function openEvents(client: Client, signal: AbortSignal) {
  const response = await mock.app.request(`${NACOS}/events/`, {
    headers: { cookie: cookieOf(client) },
    signal,
  });
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const nextFrame = async (): Promise<string> => {
    while (!buffer.includes('\n\n')) {
      const chunk = await reader?.read();
      if (!chunk || chunk.done) return '';
      buffer += decoder.decode(chunk.value, { stream: true });
    }
    const end = buffer.indexOf('\n\n');
    const frame = buffer.slice(0, end);
    buffer = buffer.slice(end + 2);
    return frame;
  };
  const nextEvent = async (): Promise<unknown> => {
    const frame = await nextFrame();
    return frame.startsWith('data: ')
      ? (JSON.parse(frame.slice(6)) as unknown)
      : frame;
  };
  return { response, nextFrame, nextEvent };
}

describe('nacos 配置 (#23 #24)', () => {
  it('种子：读出的密码是占位符', async () => {
    const reply = await admin.get(`${NACOS}/config/`);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      config: {
        registryUrl: SEED_URL,
        namespace: 'public',
        alias: 'corp-nacos',
        protocol: 'http',
        apiPrefix: '/nacos',
        mode: 'skills',
        username: 'reader',
        password: '__nacos-saved__',
        lastSyncAt: SEED_SYNC_AT,
        lastSyncStatus: 'success',
      },
    });
  });

  it('保存后处处读到新配置；传回占位符 = 保留原密码；上次同步结果被清掉', async () => {
    const saved = await admin.put(`${NACOS}/config/`, {
      body: {
        registryUrl: 'nacos://nacos-2.corp.example/team-a',
        alias: 'team-a',
        username: 'writer',
        password: '__nacos-saved__',
      },
    });
    expect(saved.status).toBe(200);
    const expected = {
      registryUrl: 'nacos://nacos-2.corp.example/team-a',
      namespace: 'public',
      protocol: 'http',
      apiPrefix: '/nacos',
      mode: 'services',
      alias: 'team-a',
      username: 'writer',
      password: '__nacos-saved__',
    };
    expect(saved.body).toEqual({ success: true, config: expected });
    expect(await bodyOf(admin.get(`${NACOS}/config/`))).toEqual({
      config: expected,
    });
    // 真实密码沿用种子里的那个（落在主桶的配置对象里）。
    const stored = await admin.get('/__mock/state/assets');
    const object = at(
      stored.body,
      'state',
      'storage',
      'buckets',
      'agentteams-fs',
      'objects',
      'skills/config/nacos.json',
      'base64',
    );
    const decoded: unknown = JSON.parse(atob(String(object)));
    expect(at(decoded, 'nacos', 'password')).toBe('s3cret');
    expect(at(decoded, 'updatedAt')).toBe(NOW);

    expect(await bodyOf(admin.get(`${NACOS}/status/`))).toMatchObject({
      nacosConfigured: true,
      lastSyncAt: null,
      lastSyncStatus: null,
    });
    // 新配置真的被同步用上：新同步进来的技能带新的来源别名。
    await admin.post(`${NACOS}/sync/`);
    expect(await skillNamed('nacos-incident-report')).toMatchObject({
      source: 'nacos',
      sourceAlias: 'team-a',
    });
  });

  it('换新密码、不带密码', async () => {
    await admin.put(`${NACOS}/config/`, {
      body: { registryUrl: SEED_URL, password: 'new-pass' },
    });
    const withPassword = await admin.get(`${NACOS}/config/`);
    expect(at(withPassword.body, 'config', 'password')).toBe('__nacos-saved__');
    await admin.put(`${NACOS}/config/`, { body: { registryUrl: SEED_URL } });
    expect(await bodyOf(admin.get(`${NACOS}/config/`))).toEqual({
      config: {
        registryUrl: SEED_URL,
        namespace: 'public',
        protocol: 'http',
        apiPrefix: '/nacos',
        mode: 'services',
      },
    });
  });

  it('校验：请求体、URL 格式；对象存储没配时保存 500', async () => {
    const invalid = await admin.put(`${NACOS}/config/`, { body: 'x' });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ error: '请求体格式错误' });
    for (const registryUrl of [
      'http://nacos:8848/public',
      'nacos://nacos:8848',
      '',
    ]) {
      const reply = await admin.put(`${NACOS}/config/`, {
        body: { registryUrl },
      });
      expect(reply.status).toBe(400);
      expect(reply.body).toEqual({
        error:
          'Nacos 注册中心 URL 格式无效（须为 nacos://host[:port]/namespace 格式）',
      });
    }
    expect(
      at(await bodyOf(admin.get(`${NACOS}/config/`)), 'config', 'alias'),
    ).toBe('corp-nacos');

    await patchAssets({ storage: { configured: false } });
    const unconfigured = await admin.put(`${NACOS}/config/`, {
      body: { registryUrl: SEED_URL },
    });
    expect(unconfigured.status).toBe(500);
    expect(await bodyOf(admin.get(`${NACOS}/config/`))).toEqual({
      config: null,
    });
  });

  it('等级 1 / 2 可读配置、不可保存', async () => {
    for (const [name, level] of [
      ['viewer', 1],
      ['operator', 2],
    ] as const) {
      const client = await loginAs(mock.app, name);
      const read = await client.get(`${NACOS}/config/`);
      expect(read.status).toBe(200);
      expect(at(read.body, 'config', 'password')).toBe('__nacos-saved__');
      const write = await client.put(`${NACOS}/config/`, {
        body: { registryUrl: 'nacos://evil/x' },
      });
      expect(write.status).toBe(403);
      expect(write.body).toEqual(
        denial(level, 'update', 'skill.nacos.config', 'config'),
      );
    }
    expect(
      at(await bodyOf(admin.get(`${NACOS}/config/`)), 'config', 'registryUrl'),
    ).toBe(SEED_URL);
    const anonymous = new Browser(mock.app);
    expect(await statusOf(anonymous.get(`${NACOS}/config/`))).toBe(401);
  });

  it('空种子：没有配置', async () => {
    await control('/__mock/reset', { seed: 'empty' });
    const fresh = await loginAs(mock.app, 'admin');
    expect(await bodyOf(fresh.get(`${NACOS}/config/`))).toEqual({
      config: null,
    });
    expect(await bodyOf(fresh.get(`${NACOS}/status/`))).toEqual({
      nacosConfigured: false,
      lastSyncAt: null,
      lastSyncStatus: null,
      versionCacheSize: 0,
      versionCache: {},
    });
    const sync = await fresh.post(`${NACOS}/sync/`);
    expect(sync.status).toBe(400);
    expect(sync.body).toEqual({ error: 'Nacos 未配置' });
  });
});

describe('nacos 元数据同步与状态 (#27 #28)', () => {
  it('种子状态；同步后技能列表、状态、配置一起变；再同步不重复计数', async () => {
    expect(await bodyOf(admin.get(`${NACOS}/status/`))).toEqual({
      nacosConfigured: true,
      lastSyncAt: SEED_SYNC_AT,
      lastSyncStatus: 'success',
      versionCacheSize: 1,
      versionCache: { 'nacos-code-review': '0.4.1' },
    });

    const first = await admin.post(`${NACOS}/sync/`);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ success: true, synced: 2, totalNacos: 2 });

    expect(await skillNamed('nacos-incident-report')).toEqual({
      name: 'nacos-incident-report',
      description: '故障复盘报告模板',
      source: 'nacos',
      sourceAlias: 'corp-nacos',
      nacosVersion: '1.0.0',
      createdAt: NOW,
      updatedAt: NOW,
      fileCount: 0,
    });
    expect(await skillNamed('nacos-code-review')).toMatchObject({
      nacosVersion: '0.4.2',
      updatedAt: NOW,
      fileCount: 2,
    });
    expect(
      at(await bodyOf(admin.get(`${API}/skills/?source=nacos`)), 'total'),
    ).toBe(2);
    expect(await bodyOf(admin.get(`${NACOS}/status/`))).toMatchObject({
      lastSyncAt: NOW,
      lastSyncStatus: 'success',
      versionCacheSize: 1,
    });
    expect(
      at(await bodyOf(admin.get(`${NACOS}/config/`)), 'config', 'lastSyncAt'),
    ).toBe(NOW);

    expect(await bodyOf(admin.post(`${NACOS}/sync/`))).toEqual({
      success: true,
      synced: 0,
      totalNacos: 0,
    });
  });

  it('注册中心多了 / 改了技能，下一次同步跟上', async () => {
    await admin.post(`${NACOS}/sync/`);
    await patchAssets({
      skills: {
        nacosRemote: {
          skills: {
            'nacos-oncall': {
              description: '值班手册',
              version: '2.0.0',
              files: {},
            },
            'nacos-code-review': { description: '代码审查规范 v2' },
          },
        },
      },
    });
    expect(await bodyOf(admin.post(`${NACOS}/sync/`))).toEqual({
      success: true,
      synced: 2,
      totalNacos: 2,
    });
    expect(await skillNamed('nacos-oncall')).toMatchObject({
      description: '值班手册',
      nacosVersion: '2.0.0',
    });
    expect(await skillNamed('nacos-code-review')).toMatchObject({
      description: '代码审查规范 v2',
      nacosVersion: '0.4.2',
    });
  });

  it('注册中心里与自定义技能同名的条目不覆盖内容，也不计数', async () => {
    await patchAssets({
      skills: {
        nacosRemote: {
          skills: {
            'release-notes': {
              description: '远端版',
              version: '9.9.9',
              files: {},
            },
          },
        },
      },
    });
    expect(at(await bodyOf(admin.post(`${NACOS}/sync/`)), 'synced')).toBe(2);
    expect(await skillNamed('release-notes')).toMatchObject({
      source: 'custom',
      description: '',
      sourceAlias: 'corp-nacos',
      updatedAt: NOW,
    });
  });

  it('首次同步（配置里没有 lastSyncAt）totalNacos 恒为 0', async () => {
    await admin.put(`${NACOS}/config/`, { body: { registryUrl: SEED_URL } });
    expect(await bodyOf(admin.post(`${NACOS}/sync/`))).toEqual({
      success: true,
      synced: 2,
      totalNacos: 0,
    });
    // 没有 alias 时来源别名取 namespace。
    expect(await skillNamed('nacos-incident-report')).toMatchObject({
      sourceAlias: 'public',
    });
  });

  it('注册中心连不上：仍回 200，失败记在状态与配置里；恢复后清掉', async () => {
    await patchAssets({ skills: { nacosRemote: { reachable: false } } });
    const reply = await admin.post(`${NACOS}/sync/`);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ success: true, synced: 0, totalNacos: 0 });
    expect(await bodyOf(admin.get(`${NACOS}/status/`))).toMatchObject({
      lastSyncAt: NOW,
      lastSyncStatus: 'error',
    });
    expect(
      at(
        await bodyOf(admin.get(`${NACOS}/config/`)),
        'config',
        'lastSyncError',
      ),
    ).toBe('fetch failed');
    expect(await skillNamed('nacos-incident-report')).toBeUndefined();

    await patchAssets({ skills: { nacosRemote: { reachable: true } } });
    await admin.post(`${NACOS}/sync/`);
    const config = await admin.get(`${NACOS}/config/`);
    expect(at(config.body, 'config', 'lastSyncStatus')).toBe('success');
    expect(at(config.body, 'config', 'lastSyncError')).toBeUndefined();
  });

  it('配置被删掉后：同步 / 全量同步 400，状态显示未配置', async () => {
    expect(await statusOf(removeConfig())).toBe(200);
    for (const path of ['sync', 'full-sync']) {
      const reply = await admin.post(`${NACOS}/${path}/`);
      expect(reply.status).toBe(400);
      expect(reply.body).toEqual({ error: 'Nacos 未配置' });
    }
    expect(await bodyOf(admin.get(`${NACOS}/status/`))).toMatchObject({
      nacosConfigured: false,
      lastSyncAt: null,
      lastSyncStatus: null,
    });
  });

  it('状态没有等级门槛；同步 / 全量同步需要 update 权限', async () => {
    for (const [name, level] of [
      ['viewer', 1],
      ['operator', 2],
    ] as const) {
      const client = await loginAs(mock.app, name);
      expect(await statusOf(client.get(`${NACOS}/status/`))).toBe(200);
      const sync = await client.post(`${NACOS}/sync/`);
      expect(sync.status).toBe(403);
      expect(sync.body).toEqual(denial(level, 'update', 'skill.nacos', 'sync'));
      const full = await client.post(`${NACOS}/full-sync/`);
      expect(full.status).toBe(403);
      expect(full.body).toEqual(
        denial(level, 'update', 'skill.nacos', 'full-sync'),
      );
    }
    expect(await skillNamed('nacos-incident-report')).toBeUndefined();
    expect(
      at(await bodyOf(admin.get(`${NACOS}/status/`)), 'versionCacheSize'),
    ).toBe(1);
  });
});

describe('nacos 全量同步与事件流 (#25 #26)', () => {
  it('全量同步：下载内容、推进版本缓存；第二次全部跳过；版本变了再下', async () => {
    const first = await admin.post(`${NACOS}/full-sync/`);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({
      success: true,
      downloaded: 2,
      skipped: 0,
      failed: 0,
    });
    expect(await bodyOf(admin.get(`${NACOS}/status/`))).toEqual({
      nacosConfigured: true,
      // 全量同步不动 lastSync*。
      lastSyncAt: SEED_SYNC_AT,
      lastSyncStatus: 'success',
      versionCacheSize: 2,
      versionCache: {
        'nacos-code-review': '0.4.2',
        'nacos-incident-report': '1.0.0',
      },
    });
    // 内容真的进了 skills 桶：旧缓存（rules.md）被整个换掉。
    expect(
      at(await bodyOf(admin.get(`${API}/skills/nacos-code-review/`)), 'files'),
    ).toEqual(['SKILL.md']);
    const zip = await download(`${NACOS}/nacos-code-review/download/`);
    expect(
      new TextDecoder().decode(unzipSync(zip.bytes)['SKILL.md']),
    ).toContain('v0.4.2');
    // 全量同步不写元数据：新技能要等元数据同步才进列表。
    expect(await skillNamed('nacos-incident-report')).toBeUndefined();

    expect(await bodyOf(admin.post(`${NACOS}/full-sync/`))).toEqual({
      success: true,
      downloaded: 0,
      skipped: 2,
      failed: 0,
    });

    await patchAssets({
      skills: {
        nacosRemote: {
          skills: {
            'nacos-incident-report': { version: '1.1.0' },
            'nacos-broken': {
              description: '没有文件',
              version: '0.0.1',
              files: {},
            },
            'nacos-untagged': {
              description: '没有版本',
              files: { 'SKILL.md': 'x' },
            },
          },
        },
      },
    });
    expect(await bodyOf(admin.post(`${NACOS}/full-sync/`))).toEqual({
      success: true,
      downloaded: 1,
      skipped: 2,
      failed: 1,
    });
    expect(
      at(
        await bodyOf(admin.get(`${NACOS}/status/`)),
        'versionCache',
        'nacos-incident-report',
      ),
    ).toBe('1.1.0');
  });

  it('注册中心连不上：502', async () => {
    await patchAssets({
      skills: { nacosRemote: { reachable: false, error: 'connect ETIMEDOUT' } },
    });
    const reply = await admin.post(`${NACOS}/full-sync/`);
    expect(reply.status).toBe(502);
    expect(reply.body).toEqual({ error: 'connect ETIMEDOUT' });
    expect(
      at(await bodyOf(admin.get(`${NACOS}/status/`)), 'versionCacheSize'),
    ).toBe(1);
  });

  it('事件流：全量同步的每一步按顺序推给所有订阅者', async () => {
    const abort = new AbortController();
    const viewer = await loginAs(mock.app, 'viewer');
    const stream = await openEvents(admin, abort.signal);
    const second = await openEvents(viewer, abort.signal);
    expect(stream.response.status).toBe(200);
    expect(stream.response.headers.get('content-type')).toBe(
      'text/event-stream',
    );
    expect(stream.response.headers.get('cache-control')).toBe(
      'no-cache, no-transform',
    );

    await admin.post(`${NACOS}/full-sync/`);
    const expected = [
      { type: 'full-sync-start', timestamp: NOW_MS, message: '开始全量同步' },
      {
        type: 'skill-updated',
        skillName: 'nacos-code-review',
        version: '0.4.2',
        timestamp: NOW_MS,
        message: '技能 "nacos-code-review" 已更新到 0.4.2',
      },
      {
        type: 'skill-updated',
        skillName: 'nacos-incident-report',
        version: '1.0.0',
        timestamp: NOW_MS,
        message: '技能 "nacos-incident-report" 已更新到 1.0.0',
      },
      {
        type: 'full-sync-end',
        timestamp: NOW_MS,
        message: '全量同步完成',
        synced: 2,
        skipped: 0,
        failed: 0,
      },
    ];
    for (const event of expected) {
      expect(await stream.nextEvent()).toEqual(event);
      expect(await second.nextEvent()).toEqual(event);
    }

    // 第二轮：两个没变、一个新登记但没有文件（失败）。
    await patchAssets({
      skills: {
        nacosRemote: {
          skills: {
            'nacos-zz-broken': {
              description: '没有文件',
              version: '0.0.1',
              files: {},
            },
          },
        },
      },
    });
    await admin.post(`${NACOS}/full-sync/`);
    expect(await stream.nextEvent()).toMatchObject({ type: 'full-sync-start' });
    expect(await stream.nextEvent()).toEqual({
      type: 'skill-unchanged',
      skillName: 'nacos-code-review',
      version: '0.4.2',
      timestamp: NOW_MS,
      message: '技能 "nacos-code-review" 无更新',
    });
    expect(await stream.nextEvent()).toMatchObject({
      type: 'skill-unchanged',
      skillName: 'nacos-incident-report',
    });
    const failed = await stream.nextEvent();
    expect(failed).toMatchObject({
      type: 'skill-failed',
      skillName: 'nacos-zz-broken',
      version: '0.0.1',
    });
    expect(text(failed, 'message')).toMatch(
      /^技能 "nacos-zz-broken" 同步失败: 无法从 Nacos 获取技能/,
    );
    expect(await stream.nextEvent()).toEqual({
      type: 'full-sync-end',
      timestamp: NOW_MS,
      message: '全量同步完成',
      synced: 0,
      skipped: 2,
      failed: 1,
    });

    abort.abort();
    expect(await stream.nextFrame()).toBe('');
  });

  it('事件流：15 秒一条心跳；reset 会关掉还开着的流', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const abort = new AbortController();
    const stream = await openEvents(admin, abort.signal);
    vi.advanceTimersByTime(15_000);
    expect(await stream.nextFrame()).toBe(': heartbeat');
    vi.advanceTimersByTime(15_000);
    expect(await stream.nextFrame()).toBe(': heartbeat');
    mock.ctx.reset();
    expect(await stream.nextFrame()).toBe('');
  });

  it('事件流需要登录，但没有等级门槛', async () => {
    const anonymous = new Browser(mock.app);
    expect(await statusOf(anonymous.get(`${NACOS}/events/`))).toBe(401);
  });
});

describe('nacos 技能下载 GET /skills/nacos/[name]/download (#22)', () => {
  it('有缓存给缓存；没有就现拉并缓存，之后断网也能下', async () => {
    const cached = await download(`${NACOS}/nacos-code-review/download/`);
    expect(cached.status).toBe(200);
    expect(cached.headers.get('content-type')).toBe('application/zip');
    expect(cached.headers.get('content-disposition')).toBe(
      'attachment; filename="nacos-code-review.zip"',
    );
    expect(Object.keys(unzipSync(cached.bytes)).toSorted()).toEqual([
      'SKILL.md',
      'rules.md',
    ]);

    await admin.post(`${NACOS}/sync/`);
    const fetched = await download(`${NACOS}/nacos-incident-report/download/`);
    expect(fetched.status).toBe(200);
    expect(
      new TextDecoder().decode(unzipSync(fetched.bytes)['SKILL.md']),
    ).toContain('# 故障复盘');
    await patchAssets({ skills: { nacosRemote: { reachable: false } } });
    const again = await download(`${NACOS}/nacos-incident-report/download/`);
    expect(again.status).toBe(200);
    expect([...again.bytes]).toEqual([...fetched.bytes]);
  });

  it('错误分支：名字、未配置、不存在、非 nacos 来源、拉取失败', async () => {
    const invalid = await admin.get(
      `${NACOS}/${encodeURIComponent('a b')}/download/`,
    );
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ error: '非法技能名称' });
    const missing = await admin.get(`${NACOS}/nope/download/`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: '技能不存在' });
    const custom = await admin.get(`${NACOS}/release-notes/download/`);
    expect(custom.status).toBe(400);
    expect(custom.body).toEqual({
      error: '此接口仅用于下载 Nacos 来源的技能',
    });

    await admin.post(`${NACOS}/sync/`);
    await patchAssets({ skills: { nacosRemote: { reachable: false } } });
    const failed = await admin.get(`${NACOS}/nacos-incident-report/download/`);
    expect(failed.status).toBe(502);
    expect(failed.body).toEqual({
      error:
        '无法从 Nacos 获取技能 "nacos-incident-report" 的内容。诊断: {"mode":"skills"}',
    });

    await removeConfig();
    const unconfigured = await admin.get(
      `${NACOS}/nacos-code-review/download/`,
    );
    expect(unconfigured.status).toBe(400);
    expect(unconfigured.body).toEqual({ error: 'Nacos 未配置' });

    await patchAssets({ storage: { configured: false } });
    expect(
      await statusOf(admin.get(`${NACOS}/nacos-code-review/download/`)),
    ).toBe(503);
  });
});

describe('无状态部署', () => {
  it('nacos 技能目录整组 501', async () => {
    await control('/__mock/deployment', { authMode: 'stateless' });
    for (const pending of [
      admin.get(`${NACOS}/status/`),
      admin.get(`${NACOS}/config/`),
      admin.post(`${NACOS}/sync/`),
      admin.post(`${NACOS}/full-sync/`),
      admin.get(`${NACOS}/nacos-code-review/download/`),
    ]) {
      const reply = await pending;
      expect(reply.status).toBe(501);
      expect(reply.body).toMatchObject({
        success: false,
        code: 'STATIC_MODE_UNAVAILABLE',
        capability: 'nacos',
      });
    }
  });
});
