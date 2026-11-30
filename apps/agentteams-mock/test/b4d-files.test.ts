import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';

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

const SPECIAL_NAME = '设计 稿 #2 50%.png';

const workerFiles = (name: string, prefix = ''): string =>
  `/api/agentteams/workers/${name}/files/?prefix=${encodeURIComponent(prefix)}`;
const workerDownload = (name: string, key: string): string =>
  `/api/agentteams/workers/${name}/files/download/?key=${encodeURIComponent(key)}`;
const workerUpload = (name: string, prefix = ''): string =>
  `/api/agentteams/workers/${name}/files/upload/?prefix=${encodeURIComponent(prefix)}`;
const teamFiles = (name: string, prefix = ''): string =>
  `/api/agentteams/teams/${name}/files/?prefix=${encodeURIComponent(prefix)}`;
const teamDownload = (name: string, key: string): string =>
  `/api/agentteams/teams/${name}/files/download/?key=${encodeURIComponent(key)}`;
const teamUpload = (name: string, prefix = ''): string =>
  `/api/agentteams/teams/${name}/files/upload/?prefix=${encodeURIComponent(prefix)}`;

const md5 = (bytes: string | Uint8Array): string =>
  createHash('md5').update(bytes).digest('hex');
const sha256 = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

/** 含全部 256 个字节值的确定性内容（NUL、0xFF、非法 UTF-8 序列都在里面）。 */
function sample(size: number, salt = 0): Uint8Array {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 7 + salt) % 256;
  return bytes;
}

function formWith(name: string, bytes: Uint8Array, type = ''): FormData {
  const form = new FormData();
  form.append('file', new File([Buffer.from(bytes)], name, { type }));
  return form;
}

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

/** 逐字节读响应。 */
async function fetchBytes(
  client: Client,
  path: string,
): Promise<{ bytes: Uint8Array; headers: Headers; status: number }> {
  const response = await mock.app.request(path, {
    headers: { cookie: `at_dash_sess=${client.cookie('at_dash_sess') ?? ''}` },
  });
  return {
    status: response.status,
    headers: response.headers,
    bytes: new Uint8Array(await response.arrayBuffer()),
  };
}

async function patchRuntime(body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/workerRuntime', {
    body,
  });
  expect(reply.status).toBe(200);
}

function keys(body: unknown): string[] {
  return list(body, 'objects').map((entry) => text(entry, 'key'));
}

function denied(
  level: number,
  action: string,
  resourceType: string,
  resourceName: string,
): unknown {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "${action}" 操作`,
    action,
    resourceType,
    resourceName,
  };
}

function mainBucketKeys(): string[] {
  const { storage } = mock.ctx.state.assets;
  return Object.keys(storage.buckets[storage.mainBucket]?.objects ?? {});
}

describe('worker 文件列表', () => {
  it('根目录：目录项在前，文件带 size / lastModified / etag', async () => {
    const reply = await viewer.get(workerFiles('alpha-lead'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toContain('application/json');
    expect(at(reply.body, 'prefix')).toBe('');
    expect(keys(reply.body)).toEqual([
      'alpha-lead/logs/',
      'alpha-lead/output/',
      'alpha-lead/AGENTS.md',
      'alpha-lead/SOUL.md',
    ]);
    expect(at(reply.body, 'objects', 0)).toEqual({
      key: 'alpha-lead/logs/',
      size: 0,
      isPrefix: true,
    });
    const soul =
      '# SOUL\n\n稳健、简洁，先确认再动手；对不确定的结论明确标注。\n';
    expect(at(reply.body, 'objects', 3)).toEqual({
      key: 'alpha-lead/SOUL.md',
      size: Buffer.byteLength(soul),
      lastModified:
        'Wed Jan 14 2026 08:00:00 GMT+0000 (Coordinated Universal Time)',
      etag: md5(soul),
    });
  });

  it('prefix 可以是相对路径或完整 key；空目录是空列表', async () => {
    const relative = await admin.get(workerFiles('alpha-lead', 'output/'));
    expect(at(relative.body, 'prefix')).toBe('output/');
    expect(keys(relative.body)).toEqual([
      'alpha-lead/output/diagram.png',
      'alpha-lead/output/report.html',
    ]);
    const full = await admin.get(
      workerFiles('alpha-lead', 'alpha-lead/output/'),
    );
    expect(at(full.body, 'prefix')).toBe('alpha-lead/output/');
    expect(keys(full.body)).toEqual(keys(relative.body));
    expect(await bodyOf(admin.get(workerFiles('tester')))).toEqual({
      objects: [],
      prefix: '',
    });
    // 不查 Worker 是否存在：没有对象就是空目录。
    expect(await bodyOf(admin.get(workerFiles('ghost', 'x/')))).toEqual({
      objects: [],
      prefix: 'x/',
    });
  });

  it('敏感对象不进列表', async () => {
    await patchRuntime({
      objects: {
        'alpha-lead/openclaw.json': {
          base64: 'e30=',
          contentType: 'application/json',
          lastModified: '2026-01-15T00:00:00.000Z',
        },
        'alpha-lead/credentials/minio.json': {
          base64: 'e30=',
          contentType: 'application/json',
          lastModified: '2026-01-15T00:00:00.000Z',
        },
        'alpha-lead/.ssh/id_rsa': {
          base64: 'eA==',
          contentType: 'text/plain',
          lastModified: '2026-01-15T00:00:00.000Z',
        },
      },
    });
    const reply = await admin.get(workerFiles('alpha-lead'));
    expect(keys(reply.body)).toEqual([
      'alpha-lead/logs/',
      'alpha-lead/output/',
      'alpha-lead/AGENTS.md',
      'alpha-lead/SOUL.md',
    ]);
  });

  it('非法名 400；MinIO 未配置 503（本域开关或平台域开关任一）', async () => {
    const badName = await admin.get(
      '/api/agentteams/workers/bad%20name/files/',
    );
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({ error: '非法 Worker 名' });

    await patchRuntime({ toggles: { minioConfigured: false } });
    const off = await admin.get(workerFiles('alpha-lead'));
    expect(off.status).toBe(503);
    expect(off.body).toEqual({ error: 'MinIO 未配置' });
    await patchRuntime({ toggles: { minioConfigured: true } });
    expect(await statusOf(admin.get(workerFiles('alpha-lead')))).toBe(200);

    await admin.call('PATCH', '/__mock/state/assets', {
      body: { storage: { configured: false } },
    });
    expect(await bodyOf(admin.get(workerFiles('alpha-lead')))).toEqual({
      error: 'MinIO 未配置',
    });
  });
});

describe('worker 文件下载', () => {
  it('种子文件：逐字节、带类型 / 长度 / 文件名', async () => {
    const reply = await fetchBytes(
      viewer,
      workerDownload('alpha-lead', 'alpha-lead/output/report.html'),
    );
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toBe('text/html');
    expect(reply.headers.get('content-length')).toBe(
      String(reply.bytes.byteLength),
    );
    expect(reply.headers.get('content-disposition')).toBe(
      'attachment; filename="report.html"',
    );
    expect(Buffer.from(reply.bytes).toString('utf8')).toContain(
      '<h1>登录页重构报告</h1>',
    );

    const png = await fetchBytes(
      viewer,
      workerDownload('alpha-lead', 'alpha-lead/output/diagram.png'),
    );
    expect(png.headers.get('content-type')).toBe('image/png');
    expect([...png.bytes.subarray(0, 4)]).toEqual([137, 80, 78, 71]);
  });

  it('错误分支：缺 key / 不存在 404，越界 400，敏感一律 404', async () => {
    const check = async (key: string): Promise<unknown> => {
      const reply = await admin.get(workerDownload('alpha-lead', key));
      return [reply.status, reply.body];
    };
    expect(await check('alpha-lead/none.txt')).toEqual([
      404,
      { error: '文件不存在' },
    ]);
    expect(await check('coder/AGENTS.md')).toEqual([
      400,
      { error: '非法 Worker 文件路径' },
    ]);
    expect(await check('')).toEqual([400, { error: '非法 Worker 文件路径' }]);
    expect(await check('alpha-lead/credentials/minio.json')).toEqual([
      404,
      { error: '文件不存在' },
    ]);
    expect(await check('agents/alpha-lead/openclaw.json')).toEqual([
      404,
      { error: '文件不存在' },
    ]);

    const badName = await admin.get(
      '/api/agentteams/workers/bad%20name/files/download/?key=x',
    );
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({ error: '非法 Worker 名' });

    await patchRuntime({ toggles: { minioConfigured: false } });
    expect(await check('alpha-lead/AGENTS.md')).toEqual([
      503,
      { error: 'MinIO 未配置' },
    ]);
    // 敏感检查先于 MinIO 检查。
    expect(await check('alpha-lead/worker.token')).toEqual([
      404,
      { error: '文件不存在' },
    ]);
  });
});

describe('worker 文件上传', () => {
  it('二进制往返：上传 → 列表立即可见 → 下载 sha256 一致（文件名含中文 / 空格 / # / %）', async () => {
    const bytes = sample(70_000, 3);
    const uploaded = await admin.post(workerUpload('alpha-lead', 'output/'), {
      body: formWith(SPECIAL_NAME, bytes, 'image/png'),
    });
    expect(uploaded.status).toBe(200);
    expect(uploaded.headers.get('content-type')).toContain('application/json');
    const key = `alpha-lead/output/${SPECIAL_NAME}`;
    expect(uploaded.body).toEqual({
      success: true,
      key,
      size: bytes.byteLength,
      name: SPECIAL_NAME,
    });

    const listed = await viewer.get(workerFiles('alpha-lead', 'output/'));
    const entry = list(listed.body, 'objects').find(
      (item) => text(item, 'key') === key,
    );
    expect(entry).toEqual({
      key,
      size: bytes.byteLength,
      lastModified:
        'Thu Jan 15 2026 08:00:00 GMT+0000 (Coordinated Universal Time)',
      etag: md5(bytes),
    });

    const downloaded = await fetchBytes(
      viewer,
      workerDownload('alpha-lead', key),
    );
    expect(downloaded.status).toBe(200);
    expect(sha256(downloaded.bytes)).toBe(sha256(bytes));
    expect(downloaded.headers.get('content-type')).toBe('image/png');
    expect(downloaded.headers.get('content-length')).toBe(
      String(bytes.byteLength),
    );
    expect(downloaded.headers.get('content-disposition')).toBe(
      `attachment; filename="${encodeURIComponent(SPECIAL_NAME)}"`,
    );
    // 落在平台域的主桶里：桶浏览器看到的是同一个对象。
    expect(mainBucketKeys()).toContain(key);
  });

  it('文件名净化、+ 号保留、无类型时 octet-stream、同名覆盖', async () => {
    const first = await admin.post(workerUpload('alpha-lead'), {
      body: formWith('a+b?c:d*.txt', sample(10)),
    });
    expect(first.body).toEqual({
      success: true,
      key: 'alpha-lead/a+b_c_d_.txt',
      size: 10,
      name: 'a+b?c:d*.txt',
    });
    const key = 'alpha-lead/a+b_c_d_.txt';
    const got = await fetchBytes(admin, workerDownload('alpha-lead', key));
    expect(got.headers.get('content-type')).toBe('application/octet-stream');
    expect([...got.bytes]).toEqual([...sample(10)]);

    await admin.post(workerUpload('alpha-lead'), {
      body: formWith('a+b?c:d*.txt', sample(20, 9)),
    });
    const again = await fetchBytes(admin, workerDownload('alpha-lead', key));
    expect([...again.bytes]).toEqual([...sample(20, 9)]);
    const listed = await admin.get(workerFiles('alpha-lead'));
    expect(keys(listed.body).filter((item) => item === key)).toHaveLength(1);
  });

  it('没有 {name}/ 目录的 Worker 落到 agents/{name}/，列表与下载仍以 {name}/ 为键', async () => {
    const bytes = sample(300);
    const uploaded = await admin.post(workerUpload('tester', 'notes/'), {
      body: formWith('笔记.bin', bytes),
    });
    expect(at(uploaded.body, 'key')).toBe('agents/tester/notes/笔记.bin');

    const root = await admin.get(workerFiles('tester'));
    expect(root.body).toEqual({
      objects: [{ key: 'tester/notes/', size: 0, isPrefix: true }],
      prefix: '',
    });
    const sub = await admin.get(workerFiles('tester', 'tester/notes/'));
    expect(keys(sub.body)).toEqual(['tester/notes/笔记.bin']);

    for (const key of [
      'tester/notes/笔记.bin',
      'agents/tester/notes/笔记.bin',
    ]) {
      const got = await fetchBytes(admin, workerDownload('tester', key));
      expect(got.status).toBe(200);
      expect(sha256(got.bytes)).toBe(sha256(bytes));
    }
  });

  it('prefix 带 {name}/ 前缀时不重复拼接', async () => {
    const uploaded = await admin.post(
      workerUpload('alpha-lead', 'alpha-lead/logs/'),
      { body: formWith('x.log', sample(5)) },
    );
    expect(at(uploaded.body, 'key')).toBe('alpha-lead/logs/x.log');
  });

  it('等级门先于名称校验；L1 / L2 被拒且不落盘', async () => {
    const byViewer = await viewer.post(workerUpload('alpha-lead'), {
      body: formWith('x.txt', sample(5)),
    });
    expect(byViewer.status).toBe(403);
    expect(byViewer.body).toEqual(denied(1, 'update', 'worker', 'alpha-lead'));
    const byOperator = await operator.post(workerUpload('alpha-lead'), {
      body: formWith('x.txt', sample(5)),
    });
    expect(byOperator.status).toBe(403);
    expect(byOperator.body).toEqual(
      denied(2, 'update', 'worker', 'alpha-lead'),
    );
    expect(keys(await bodyOf(admin.get(workerFiles('alpha-lead'))))).toEqual([
      'alpha-lead/logs/',
      'alpha-lead/output/',
      'alpha-lead/AGENTS.md',
      'alpha-lead/SOUL.md',
    ]);

    const path = '/api/agentteams/workers/bad%20name/files/upload/';
    const viewerBadName = await viewer.post(path, {
      body: formWith('x.txt', sample(5)),
    });
    expect(viewerBadName.status).toBe(403);
    expect(viewerBadName.body).toEqual(
      denied(1, 'update', 'worker', 'bad name'),
    );
    const adminBadName = await admin.post(path, {
      body: formWith('x.txt', sample(5)),
    });
    expect(adminBadName.status).toBe(400);
    expect(adminBadName.body).toEqual({ error: '非法 Worker 名' });
  });

  it('缺文件 400、字段不是文件 502、敏感路径 403、MinIO 未配置 503', async () => {
    const empty = await admin.post(workerUpload('alpha-lead'), {
      body: new FormData(),
    });
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({ error: '请选择要上传的文件' });

    const stringField = new FormData();
    stringField.append('file', 'just text');
    const notFile = await admin.post(workerUpload('alpha-lead'), {
      body: stringField,
    });
    expect(notFile.status).toBe(502);
    expect(notFile.body).toEqual({
      error:
        "文件上传失败: Cannot read properties of undefined (reading 'replace')",
    });

    const notMultipart = await admin.post(workerUpload('alpha-lead'), {
      body: { file: 'x' },
    });
    expect(notMultipart.status).toBe(502);
    expect(text(notMultipart.body, 'error')).toMatch(/^文件上传失败: /);

    const sensitive = await admin.post(workerUpload('alpha-lead'), {
      body: formWith('credentials.yaml', sample(5)),
    });
    expect(sensitive.status).toBe(403);
    expect(sensitive.body).toEqual({ error: '禁止写入敏感文件路径' });
    const sensitiveDir = await admin.post(workerUpload('alpha-lead', '.ssh/'), {
      body: formWith('id_rsa', sample(5)),
    });
    expect(sensitiveDir.status).toBe(403);

    await patchRuntime({ toggles: { minioConfigured: false } });
    const off = await admin.post(workerUpload('alpha-lead'), {
      body: formWith('x.txt', sample(5)),
    });
    expect(off.status).toBe(503);
    expect(off.body).toEqual({ error: 'MinIO 未配置' });
  });
});

describe('team 文件区', () => {
  it('列表带 root；一层一层往下', async () => {
    const root = await viewer.get(teamFiles('alpha'));
    expect(root.status).toBe(200);
    expect(at(root.body, 'root')).toBe('teams/alpha/');
    expect(at(root.body, 'prefix')).toBe('');
    expect(keys(root.body)).toEqual([
      'teams/alpha/shared/',
      'teams/alpha/readme.md',
    ]);
    expect(at(root.body, 'objects', 1, 'size')).toBe(
      Buffer.byteLength('# Alpha Team'),
    );

    const shared = await viewer.get(teamFiles('alpha', 'shared/'));
    expect(keys(shared.body)).toEqual([
      'teams/alpha/shared/tasks/',
      'teams/alpha/shared/plan.md',
    ]);
    const deep = await viewer.get(
      teamFiles('alpha', 'teams/alpha/shared/tasks/t-1001/'),
    );
    expect(at(deep.body, 'prefix')).toBe('teams/alpha/shared/tasks/t-1001/');
    expect(keys(deep.body)).toEqual([
      'teams/alpha/shared/tasks/t-1001/spec.md',
    ]);

    expect(await bodyOf(viewer.get(teamFiles('beta')))).toEqual({
      objects: [],
      prefix: '',
      root: 'teams/beta/',
    });
  });

  it('下载：种子文本；越界 400、敏感 / 不存在 404', async () => {
    const readme = await fetchBytes(
      viewer,
      teamDownload('alpha', 'teams/alpha/readme.md'),
    );
    expect(readme.status).toBe(200);
    expect(Buffer.from(readme.bytes).toString('utf8')).toBe('# Alpha Team');
    expect(readme.headers.get('content-type')).toBe('text/markdown');
    expect(readme.headers.get('content-disposition')).toBe(
      'attachment; filename="readme.md"',
    );

    const check = async (key: string): Promise<unknown> => {
      const reply = await admin.get(teamDownload('alpha', key));
      return [reply.status, reply.body];
    };
    expect(await check('teams/beta/readme.md')).toEqual([
      400,
      { error: '非法 Team 文件路径' },
    ]);
    expect(await check('')).toEqual([400, { error: '非法 Team 文件路径' }]);
    expect(await check('teams/alpha/none.md')).toEqual([
      404,
      { error: '文件不存在' },
    ]);
    expect(await check('teams/alpha/credentials/key.json')).toEqual([
      404,
      { error: '文件不存在' },
    ]);
  });

  it('二进制往返：上传 → 列表 → 下载 sha256 一致', async () => {
    const bytes = sample(50_000, 11);
    const uploaded = await admin.post(teamUpload('alpha', 'shared/'), {
      body: formWith(SPECIAL_NAME, bytes, 'image/png'),
    });
    expect(uploaded.status).toBe(200);
    const key = `teams/alpha/shared/${SPECIAL_NAME}`;
    expect(uploaded.body).toEqual({
      success: true,
      key,
      size: bytes.byteLength,
      name: SPECIAL_NAME,
    });
    const listed = await viewer.get(teamFiles('alpha', 'shared/'));
    expect(keys(listed.body)).toEqual([
      'teams/alpha/shared/tasks/',
      'teams/alpha/shared/plan.md',
      key,
    ]);
    const downloaded = await fetchBytes(viewer, teamDownload('alpha', key));
    expect(downloaded.status).toBe(200);
    expect(sha256(downloaded.bytes)).toBe(sha256(bytes));
    expect(downloaded.headers.get('content-type')).toBe('image/png');
    expect(downloaded.headers.get('content-disposition')).toBe(
      `attachment; filename="${encodeURIComponent(SPECIAL_NAME)}"`,
    );
    expect(mainBucketKeys()).toContain(key);

    // 完整前缀不重复拼接；Team 上传没有敏感路径检查。
    const full = await admin.post(teamUpload('alpha', 'teams/alpha/new/'), {
      body: formWith('credentials.yaml', sample(4)),
    });
    expect(at(full.body, 'key')).toBe('teams/alpha/new/credentials.yaml');
    // …但列表会把它过滤掉、下载是 404。
    expect(keys(await bodyOf(admin.get(teamFiles('alpha', 'new/'))))).toEqual(
      [],
    );
    expect(
      await statusOf(
        admin.get(teamDownload('alpha', 'teams/alpha/new/credentials.yaml')),
      ),
    ).toBe(404);
  });

  it('名称校验先于等级门；L1 / L2 不能上传', async () => {
    const badName = await viewer.post(
      '/api/agentteams/teams/bad%20name/files/upload/',
      { body: formWith('x.txt', sample(5)) },
    );
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({ error: '非法 Team 名' });
    expect(
      await bodyOf(admin.get('/api/agentteams/teams/bad%20name/files/')),
    ).toEqual({ error: '非法 Team 名' });
    expect(
      await bodyOf(
        admin.get('/api/agentteams/teams/bad%20name/files/download/?key=x'),
      ),
    ).toEqual({ error: '非法 Team 名' });

    const byViewer = await viewer.post(teamUpload('alpha'), {
      body: formWith('x.txt', sample(5)),
    });
    expect(byViewer.status).toBe(403);
    expect(byViewer.body).toEqual(denied(1, 'update', 'team', 'alpha'));
    const byOperator = await operator.post(teamUpload('alpha'), {
      body: formWith('x.txt', sample(5)),
    });
    expect(byOperator.status).toBe(403);
    expect(byOperator.body).toEqual(denied(2, 'update', 'team', 'alpha'));

    const empty = await admin.post(teamUpload('alpha'), {
      body: new FormData(),
    });
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({ error: '请选择要上传的文件' });
  });

  it('minIO 未配置：三条都是 503', async () => {
    await patchRuntime({ toggles: { minioConfigured: false } });
    const off = { error: 'MinIO 未配置' };
    expect(await bodyOf(admin.get(teamFiles('alpha')))).toEqual(off);
    expect(
      await bodyOf(admin.get(teamDownload('alpha', 'teams/alpha/readme.md'))),
    ).toEqual(off);
    const upload = await admin.post(teamUpload('alpha'), {
      body: formWith('x.txt', sample(5)),
    });
    expect(upload.status).toBe(503);
    expect(upload.body).toEqual(off);
  });
});

describe('生命周期联动与种子', () => {
  it('worker.deleted：运行面记录与 {name}/、agents/{name}/ 下的对象一并清掉', async () => {
    await admin.post(workerUpload('alpha-lead'), {
      body: formWith('x.txt', sample(5)),
    });
    await admin.post(workerUpload('tester'), {
      body: formWith('y.txt', sample(5)),
    });
    await patchRuntime({
      offline: { 'alpha-lead': true },
      probeFailures: { 'alpha-lead': 'boom' },
    });
    await admin.get(
      '/api/agentteams/workers/alpha-lead/channels/dingtalk/qrcode/',
    );

    mock.ctx.events.emit('worker.deleted', { name: 'alpha-lead' });

    const slice = mock.ctx.state.workerRuntime;
    expect(Object.keys(slice.workers)).not.toContain('alpha-lead');
    expect(slice.offline).toEqual({});
    expect(slice.probeFailures).toEqual({});
    expect(slice.qrSessions).toEqual({});
    expect(
      mainBucketKeys().filter(
        (key) =>
          key.startsWith('alpha-lead/') || key.startsWith('agents/alpha-lead/'),
      ),
    ).toEqual([]);
    expect(await bodyOf(admin.get(workerFiles('alpha-lead')))).toEqual({
      objects: [],
      prefix: '',
    });
    expect(
      await bodyOf(admin.get('/api/agentteams/workers/alpha-lead/skills/')),
    ).toEqual({ skills: [] });
    // 别的 Worker 与 Team 的对象不受影响。
    expect(mainBucketKeys()).toContain('agents/tester/y.txt');
    expect(mainBucketKeys()).toContain('coder/AGENTS.md');
    expect(mainBucketKeys()).toContain('teams/alpha/readme.md');
  });

  it('team.deleted：teams/{name}/ 下的对象清掉，别的团队不动', async () => {
    await admin.post(teamUpload('beta'), {
      body: formWith('b.txt', sample(5)),
    });
    mock.ctx.events.emit('team.deleted', { name: 'alpha' });
    expect(await bodyOf(admin.get(teamFiles('alpha')))).toEqual({
      objects: [],
      prefix: '',
      root: 'teams/alpha/',
    });
    expect(keys(await bodyOf(admin.get(teamFiles('beta'))))).toEqual([
      'teams/beta/b.txt',
    ]);
    expect(mainBucketKeys()).toContain('alpha-lead/AGENTS.md');
  });

  it('reset 之后订阅仍然作用在新的 state 上', async () => {
    mock.ctx.reset();
    const again = await loginAs(mock.app, 'admin');
    expect(keys(await bodyOf(again.get(teamFiles('alpha'))))).toHaveLength(2);
    mock.ctx.events.emit('team.deleted', { name: 'alpha' });
    expect(keys(await bodyOf(again.get(teamFiles('alpha'))))).toEqual([]);
  });

  it("seed: 'empty'：没有预置对象，上传后照常可用", async () => {
    await admin.post('/__mock/reset', { body: { seed: 'empty' } });
    const root = await loginAs(mock.app, 'admin');
    expect(mock.ctx.state.workerRuntime.workers).toEqual({});
    expect(mock.ctx.state.workerRuntime.objects).toEqual({});
    expect(await bodyOf(root.get(workerFiles('alpha-lead')))).toEqual({
      objects: [],
      prefix: '',
    });
    expect(await bodyOf(root.get(teamFiles('alpha')))).toEqual({
      objects: [],
      prefix: '',
      root: 'teams/alpha/',
    });
    const uploaded = await root.post(teamUpload('alpha'), {
      body: formWith('a.txt', sample(3)),
    });
    expect(uploaded.status).toBe(200);
    expect(keys(await bodyOf(root.get(teamFiles('alpha'))))).toEqual([
      'teams/alpha/a.txt',
    ]);
  });
});
