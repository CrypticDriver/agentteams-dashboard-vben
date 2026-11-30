import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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
const STORAGE = `${API}/storage`;
const MAIN = 'agentteams-fs';
const NOW = '2026-01-15T08:00:00.000Z';
const NOW_STRING =
  'Thu Jan 15 2026 08:00:00 GMT+0000 (Coordinated Universal Time)';
const MINIO_NOT_CONFIGURED = {
  error:
    'MinIO is not configured. Set AGENTTEAMS_FS_ENDPOINT, AGENTTEAMS_FS_ACCESS_KEY and AGENTTEAMS_FS_SECRET_KEY.',
};
const README =
  '# 团队共享盘\n\n- docs/ 设计文档\n- images/ 图片素材\n- bin/ 二进制产物\n';
/** 每个字节值各出现一次再加几个容易被文本通道弄坏的序列。 */
const BINARY = new Uint8Array([
  ...Array.from({ length: 256 }, (_, index) => index),
  0,
  255,
  254,
  13,
  10,
  0,
  239,
  187,
  191,
]);

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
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

const md5 = (bytes: string | Uint8Array): string =>
  createHash('md5').update(bytes).digest('hex');

const cookieOf = (client: Client): string =>
  `at_dash_sess=${client.cookie('at_dash_sess') ?? ''}`;

interface Raw {
  body: unknown;
  bytes: Uint8Array;
  headers: Headers;
  status: number;
  text: string;
}

/** 原始字节进出：请求体不经 JSON / 文本转换，响应按字节读。 */
async function raw(
  path: string,
  init: {
    body?: Uint8Array;
    client?: Client;
    headers?: Record<string, string>;
    method?: string;
  } = {},
): Promise<Raw> {
  const headers = new Headers(init.headers);
  if (init.client) headers.set('cookie', cookieOf(init.client));
  const response = await mock.app.request(path, {
    method: init.method ?? 'GET',
    headers,
    ...(init.body === undefined ? {} : { body: init.body }),
  });
  const bytes = new Uint8Array(await response.arrayBuffer());
  const decoded = new TextDecoder().decode(bytes);
  let body: unknown;
  try {
    body = JSON.parse(decoded) as unknown;
  } catch {
    body = undefined;
  }
  return {
    status: response.status,
    headers: response.headers,
    bytes,
    body,
    text: decoded,
  };
}

const query = (params: Record<string, string>): string =>
  new URLSearchParams(params).toString();

const upload = (
  bucket: string,
  key: string,
  bytes: Uint8Array,
  contentType?: string,
  client: Client = admin,
): Promise<Raw> =>
  raw(
    `${STORAGE}/upload/?${query({ bucket, key, ...(contentType ? { contentType } : {}) })}`,
    { method: 'POST', body: bytes, client },
  );

const downloadObject = (
  bucket: string,
  key: string,
  client: Client = admin,
): Promise<Raw> =>
  raw(`${STORAGE}/download/?${query({ bucket, key })}`, { client });

const objects = async (bucket: string, prefix?: string): Promise<unknown[]> => {
  const suffix = prefix === undefined ? '' : `?${query({ prefix })}`;
  const reply = await admin.get(
    `${STORAGE}/buckets/${bucket}/objects/${suffix}`,
  );
  expect(reply.status).toBe(200);
  return list(reply.body, 'objects');
};

const keysOf = (entries: unknown[]): string[] =>
  entries.map((entry) => text(entry, 'key'));

const bucketNames = async (client: Client = admin): Promise<string[]> => {
  const reply = await client.get(`${STORAGE}/buckets/`);
  return list(reply.body, 'buckets').map((bucket) => text(bucket, 'name'));
};

/** 预签名 URL 是绝对地址；测试里只取路径部分直接打到 app 上。 */
const pathOf = (url: unknown): string => new URL(String(url)).pathname;

describe('桶 (#29 #30 #31 #35)', () => {
  it('种子：三个桶按名字排序，带创建时间', async () => {
    const reply = await admin.get(`${STORAGE}/buckets/`);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      buckets: [
        { name: MAIN, creationDate: '2025-09-25T08:00:00.000Z' },
        { name: 'scratch', creationDate: '2026-01-04T08:00:00.000Z' },
        { name: 'skills', creationDate: '2025-09-25T08:00:05.000Z' },
      ],
    });
  });

  it('新建 → 列表 / 统计 / 上传都认；删除后处处消失', async () => {
    const created = await admin.post(`${STORAGE}/buckets/`, {
      body: { name: 'reports' },
    });
    expect(created.status).toBe(201);
    expect(created.body).toEqual({ success: true, name: 'reports' });
    expect(await bucketNames()).toEqual([MAIN, 'reports', 'scratch', 'skills']);
    const listed = await admin.get(`${STORAGE}/buckets/`);
    expect(at(listed.body, 'buckets', 1)).toEqual({
      name: 'reports',
      creationDate: NOW,
    });
    expect(
      await bodyOf(admin.get(`${STORAGE}/buckets/reports/stats/`)),
    ).toEqual({ bucket: 'reports', objectCount: 0, totalSize: 0 });
    expect(await objects('reports')).toEqual([]);

    const removed = await admin.delete(`${STORAGE}/buckets/reports/`);
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ success: true });
    expect(await bucketNames()).toEqual([MAIN, 'scratch', 'skills']);
    const again = await admin.delete(`${STORAGE}/buckets/reports/`);
    expect(again.status).toBe(404);
    expect(again.body).toEqual({ error: 'Bucket "reports" does not exist' });
    const gone = await admin.get(`${STORAGE}/buckets/reports/objects/`);
    expect(gone.status).toBe(502);
    expect(gone.body).toEqual({ error: 'The specified bucket does not exist' });
    expect(await statusOf(admin.get(`${STORAGE}/buckets/reports/stats/`))).toBe(
      502,
    );
  });

  it('请求体里用 bucket 字段也行；重名 409；缺名字 / 非 JSON 是 400', async () => {
    const alias = await admin.post(`${STORAGE}/buckets/`, {
      body: { bucket: 'alias-bucket' },
    });
    expect(alias.status).toBe(201);
    expect(alias.body).toEqual({ success: true, name: 'alias-bucket' });

    const duplicate = await admin.post(`${STORAGE}/buckets/`, {
      body: { name: 'scratch' },
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toEqual({
      error: 'Bucket "scratch" already exists',
    });

    const unnamed = await admin.post(`${STORAGE}/buckets/`, { body: {} });
    expect(unnamed.status).toBe(400);
    expect(unnamed.body).toEqual({ error: 'Bucket name is required' });
    const invalid = await admin.post(`${STORAGE}/buckets/`, {
      body: '{oops',
      headers: { 'content-type': 'application/json' },
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ error: 'Invalid JSON body' });
    expect(await bucketNames()).toEqual([
      MAIN,
      'alias-bucket',
      'scratch',
      'skills',
    ]);
  });

  it('非空桶删不掉；清空之后才能删', async () => {
    await upload('scratch', 'a.txt', new TextEncoder().encode('a'));
    const blocked = await admin.delete(`${STORAGE}/buckets/scratch/`);
    expect(blocked.status).toBe(502);
    expect(blocked.body).toEqual({
      error: 'The bucket you tried to delete is not empty',
    });
    expect(await bucketNames()).toContain('scratch');
    await admin.delete(`${STORAGE}/buckets/scratch/objects/a.txt/`);
    expect(await statusOf(admin.delete(`${STORAGE}/buckets/scratch/`))).toBe(
      200,
    );
    expect(await bucketNames()).toEqual([MAIN, 'skills']);
  });

  it('统计是递归的，敏感文件也算；没有等级门槛', async () => {
    const stored = mock.ctx.state.assets.storage.buckets[MAIN]?.objects ?? {};
    const expectedSize = Object.values(stored).reduce(
      (sum, object) => sum + atob(object.base64).length,
      0,
    );
    const expectedCount = Object.keys(stored).length;
    const reply = await admin.get(`${STORAGE}/buckets/${MAIN}/stats/`);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      bucket: MAIN,
      objectCount: expectedCount,
      totalSize: expectedSize,
    });
    expect(Object.keys(stored)).toContain('shared/package.lock');

    await upload(MAIN, 'shared/new.bin', BINARY);
    expect(
      await bodyOf(admin.get(`${STORAGE}/buckets/${MAIN}/stats/`)),
    ).toEqual({
      bucket: MAIN,
      objectCount: expectedCount + 1,
      totalSize: expectedSize + BINARY.byteLength,
    });
    const viewer = await loginAs(mock.app, 'viewer');
    expect(
      await statusOf(viewer.get(`${STORAGE}/buckets/scratch/stats/`)),
    ).toBe(200);
  });

  it('空种子：只有空的主桶', async () => {
    await control('/__mock/reset', { seed: 'empty' });
    const fresh = await loginAs(mock.app, 'admin');
    expect(await bucketNames(fresh)).toEqual([MAIN]);
    expect(
      await bodyOf(fresh.get(`${STORAGE}/buckets/${MAIN}/objects/`)),
    ).toEqual({ objects: [] });
    expect(
      await bodyOf(fresh.get(`${STORAGE}/buckets/${MAIN}/stats/`)),
    ).toEqual({ bucket: MAIN, objectCount: 0, totalSize: 0 });
  });
});

describe('对象列表 GET /storage/buckets/[bucket]/objects (#33)', () => {
  it('根目录只有「目录」；一层一层往下，先文件后目录，敏感文件不出现', async () => {
    // alpha-lead/、coder/、teams/ 是 Worker / Team 文件区的种子对象，启动时就在主桶里。
    expect(await objects(MAIN)).toEqual([
      { key: 'agents/', size: 0, isPrefix: true },
      { key: 'alpha-lead/', size: 0, isPrefix: true },
      { key: 'coder/', size: 0, isPrefix: true },
      { key: 'mcp-servers/', size: 0, isPrefix: true },
      { key: 'shared/', size: 0, isPrefix: true },
      { key: 'skills/', size: 0, isPrefix: true },
      { key: 'teams/', size: 0, isPrefix: true },
    ]);
    expect(await objects(MAIN, 'shared/')).toEqual([
      {
        key: 'shared/README.md',
        size: new TextEncoder().encode(README).byteLength,
        lastModified:
          'Sun Jan 04 2026 16:00:00 GMT+0000 (Coordinated Universal Time)',
        etag: md5(README),
      },
      { key: 'shared/bin/', size: 0, isPrefix: true },
      { key: 'shared/docs/', size: 0, isPrefix: true },
      { key: 'shared/images/', size: 0, isPrefix: true },
    ]);
    // shared/package.lock、agents/coder/openclaw.json 在桶里，但列表里看不到。
    expect(keysOf(await objects(MAIN, 'agents/coder/'))).toEqual([
      'agents/coder/notes/',
    ]);
    expect(keysOf(await objects(MAIN, 'shared/docs/'))).toEqual([
      'shared/docs/设计方案.md',
      'shared/docs/api/',
    ]);
    expect(await objects(MAIN, 'shared/bin/')).toEqual([
      {
        key: 'shared/bin/model.bin',
        size: 8,
        lastModified: expect.stringMatching(/GMT\+0000/) as unknown,
        etag: md5(new Uint8Array([0, 1, 2, 3, 255, 0, 16, 0])),
      },
    ]);
    expect(keysOf(await objects(MAIN, 'mcp-servers/'))).toEqual([
      'mcp-servers/filesystem-sse.json',
      'mcp-servers/flaky-search.json',
      'mcp-servers/github-mcp.json',
    ]);
    expect(await objects(MAIN, 'nope/')).toEqual([]);
    expect(await objects('scratch')).toEqual([]);
  });

  it('前缀不必以斜杠结尾（按字符串前缀匹配）', async () => {
    expect(keysOf(await objects(MAIN, 'shared/R'))).toEqual([
      'shared/README.md',
    ]);
    expect(keysOf(await objects(MAIN, 'sh'))).toEqual(['shared/']);
  });
});

describe('上传 / 下载 / 删除对象 (#34 #36 #39)', () => {
  it('二进制上传后逐字节读回；列表、统计、etag 同步更新', async () => {
    const key = 'uploads/2026/模型 权重 (v1).bin';
    const uploaded = await upload(
      'scratch',
      key,
      BINARY,
      'application/x-model',
    );
    expect(uploaded.status).toBe(200);
    expect(uploaded.body).toEqual({ success: true, key });

    const fetched = await downloadObject('scratch', key);
    expect(fetched.status).toBe(200);
    expect(fetched.bytes.byteLength).toBe(BINARY.byteLength);
    expect([...fetched.bytes]).toEqual([...BINARY]);
    expect(fetched.headers.get('content-type')).toBe('application/x-model');
    expect(fetched.headers.get('content-length')).toBe(
      String(BINARY.byteLength),
    );
    expect(fetched.headers.get('content-disposition')).toBe(
      `attachment; filename="${encodeURIComponent('模型 权重 (v1).bin')}"`,
    );

    expect(await objects('scratch')).toEqual([
      { key: 'uploads/', size: 0, isPrefix: true },
    ]);
    expect(await objects('scratch', 'uploads/2026/')).toEqual([
      {
        key,
        size: BINARY.byteLength,
        lastModified: NOW_STRING,
        etag: md5(BINARY),
      },
    ]);
    expect(
      await bodyOf(admin.get(`${STORAGE}/buckets/scratch/stats/`)),
    ).toEqual({
      bucket: 'scratch',
      objectCount: 1,
      totalSize: BINARY.byteLength,
    });
  });

  it('同键再传 = 覆盖；不带 contentType 时按 octet-stream；空文件也行', async () => {
    const encoder = new TextEncoder();
    await upload('scratch', 'note.txt', encoder.encode('第一版'), 'text/plain');
    await control('/__mock/clock', { advance_ms: 90_000 });
    await upload('scratch', 'note.txt', encoder.encode('第二版，更长'));
    const fetched = await downloadObject('scratch', 'note.txt');
    expect(new TextDecoder().decode(fetched.bytes)).toBe('第二版，更长');
    expect(fetched.headers.get('content-type')).toBe(
      'application/octet-stream',
    );
    expect(at(await objects('scratch'), 0)).toMatchObject({
      key: 'note.txt',
      lastModified:
        'Thu Jan 15 2026 08:01:30 GMT+0000 (Coordinated Universal Time)',
      etag: md5('第二版，更长'),
    });

    await upload('scratch', 'empty', new Uint8Array());
    const empty = await downloadObject('scratch', 'empty');
    expect(empty.status).toBe(200);
    expect(empty.bytes.byteLength).toBe(0);
    expect(empty.headers.get('content-length')).toBe('0');
  });

  it('种子对象下载：文本、中文名、二进制', async () => {
    const readme = await downloadObject(MAIN, 'shared/README.md');
    expect(readme.status).toBe(200);
    expect(new TextDecoder().decode(readme.bytes)).toBe(README);
    expect(readme.headers.get('content-type')).toBe('text/markdown');
    expect(readme.headers.get('content-disposition')).toBe(
      'attachment; filename="README.md"',
    );
    const doc = await downloadObject(MAIN, 'shared/docs/设计方案.md');
    expect(doc.headers.get('content-disposition')).toBe(
      `attachment; filename="${encodeURIComponent('设计方案.md')}"`,
    );
    const model = await downloadObject(MAIN, 'shared/bin/model.bin');
    expect([...model.bytes]).toEqual([0, 1, 2, 3, 255, 0, 16, 0]);
    const logo = await downloadObject(MAIN, 'shared/images/logo.png');
    expect(logo.headers.get('content-type')).toBe('image/png');
    expect([...logo.bytes.slice(0, 8)]).toEqual([
      137, 80, 78, 71, 13, 10, 26, 10,
    ]);
  });

  it('下载的错误分支：缺参数 400；不存在、敏感文件、桶不存在都是 404', async () => {
    for (const suffix of ['', '?bucket=scratch', '?key=a.txt']) {
      const reply = await admin.get(`${STORAGE}/download/${suffix}`);
      expect(reply.status).toBe(400);
      expect(reply.body).toEqual({ error: 'bucket and key are required' });
    }
    for (const [bucket, key] of [
      [MAIN, 'shared/nope.txt'],
      [MAIN, 'shared/package.lock'],
      [MAIN, 'agents/coder/openclaw.json'],
      ['nope', 'a.txt'],
    ] as const) {
      const reply = await downloadObject(bucket, key);
      expect(reply.status).toBe(404);
      expect(reply.body).toEqual({ error: '文件不存在' });
    }
  });

  it('上传的错误分支：缺参数 400；桶不存在 502', async () => {
    const missing = await raw(`${STORAGE}/upload/?bucket=scratch`, {
      method: 'POST',
      body: BINARY,
      client: admin,
    });
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({ error: 'bucket and key are required' });
    const noBucket = await upload('nope', 'a.bin', BINARY);
    expect(noBucket.status).toBe(502);
    expect(noBucket.body).toEqual({
      error: 'The specified bucket does not exist',
    });
    expect(await objects('scratch')).toEqual([]);
  });

  it('删除对象：多级键、中文键；不存在也回成功；桶不存在 502', async () => {
    const removed = await admin.delete(
      `${STORAGE}/buckets/${MAIN}/objects/shared/docs/${encodeURIComponent('设计方案.md')}/`,
    );
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ success: true });
    expect(keysOf(await objects(MAIN, 'shared/docs/'))).toEqual([
      'shared/docs/api/',
    ]);
    expect(
      await statusOf(downloadObject(MAIN, 'shared/docs/设计方案.md')),
    ).toBe(404);

    await admin.delete(
      `${STORAGE}/buckets/${MAIN}/objects/shared/docs/api/openapi.json/`,
    );
    // 目录里最后一个对象没了，「目录」本身也就没了。
    expect(keysOf(await objects(MAIN, 'shared/'))).toEqual([
      'shared/README.md',
      'shared/bin/',
      'shared/images/',
    ]);

    const absent = await admin.delete(
      `${STORAGE}/buckets/${MAIN}/objects/shared/nope.txt/`,
    );
    expect(absent.status).toBe(200);
    expect(absent.body).toEqual({ success: true });
    const noBucket = await admin.delete(
      `${STORAGE}/buckets/nope/objects/a.txt/`,
    );
    expect(noBucket.status).toBe(502);
    expect(noBucket.body).toEqual({
      error: 'The specified bucket does not exist',
    });
  });

  it('桶浏览器删掉的登记对象，业务接口也跟着没了（同一份存储）', async () => {
    await admin.delete(
      `${STORAGE}/buckets/${MAIN}/objects/mcp-servers/github-mcp.json/`,
    );
    expect(await statusOf(admin.get(`${API}/mcps/github-mcp/`))).toBe(404);
    const servers = await admin.get(`${API}/mcps/`);
    expect(
      list(servers.body, 'servers').map((server) => text(server, 'name')),
    ).toEqual(['filesystem-sse', 'flaky-search']);
  });
});

describe('批量删除 POST /storage/buckets/[bucket]/bulk-delete (#32)', () => {
  const bulk = (bucket: string, body: unknown) =>
    admin.post(`${STORAGE}/buckets/${bucket}/bulk-delete/`, { body });

  it('逐个删并逐个报告；删完列表里就没有了', async () => {
    const reply = await bulk(MAIN, {
      keys: ['shared/README.md', 'shared/images/logo.png', 'shared/nope'],
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      success: true,
      deleted: 3,
      failed: 0,
      results: [
        { key: 'shared/README.md', success: true },
        { key: 'shared/images/logo.png', success: true },
        { key: 'shared/nope', success: true },
      ],
    });
    expect(keysOf(await objects(MAIN, 'shared/'))).toEqual([
      'shared/bin/',
      'shared/docs/',
    ]);
  });

  it('桶不存在：每个键各自失败，整体仍是 200', async () => {
    const reply = await bulk('nope', { keys: ['a', 'b'] });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      success: true,
      deleted: 0,
      failed: 2,
      results: [
        {
          key: 'a',
          success: false,
          error: 'The specified bucket does not exist',
        },
        {
          key: 'b',
          success: false,
          error: 'The specified bucket does not exist',
        },
      ],
    });
  });

  it('keys 缺失或为空 400；请求体不是 JSON 落到兜底 502', async () => {
    for (const body of [{}, { keys: [] }, { keys: 'a' }]) {
      const reply = await bulk(MAIN, body);
      expect(reply.status).toBe(400);
      expect(reply.body).toEqual({ error: 'keys array is required' });
    }
    const invalid = await bulk(MAIN, '{oops');
    expect(invalid.status).toBe(502);
    expect(typeof at(invalid.body, 'error')).toBe('string');
  });
});

describe('预签名 URL (#37 #38)', () => {
  it('下载链接：不带登录态也能取到同样的字节；15 分钟后失效', async () => {
    const reply = await admin.get(
      `${STORAGE}/presign/?${query({ bucket: MAIN, key: 'shared/bin/model.bin' })}`,
    );
    expect(reply.status).toBe(200);
    const url = text(reply.body, 'url');
    expect(url).toMatch(/^http.+\/api\/mock-storage\/presigned\/psn-1$/);

    const fetched = await raw(pathOf(url));
    expect(fetched.status).toBe(200);
    expect([...fetched.bytes]).toEqual([0, 1, 2, 3, 255, 0, 16, 0]);
    expect(fetched.headers.get('content-type')).toBe(
      'application/octet-stream',
    );
    expect(fetched.headers.get('etag')).toBe(
      `"${md5(new Uint8Array([0, 1, 2, 3, 255, 0, 16, 0]))}"`,
    );
    // 下载链接不能拿来上传。
    const misuse = await raw(pathOf(url), { method: 'PUT', body: BINARY });
    expect(misuse.status).toBe(403);

    await control('/__mock/clock', { advance_ms: 15 * 60 * 1000 - 1 });
    expect(await statusOf(raw(pathOf(url)))).toBe(200);
    await control('/__mock/clock', { advance_ms: 1 });
    const expired = await raw(pathOf(url));
    expect(expired.status).toBe(403);
    expect(expired.body).toEqual({
      error: 'presigned URL is invalid or expired',
    });
    expect(await statusOf(raw('/api/mock-storage/presigned/psn-999'))).toBe(
      403,
    );
  });

  it('上传链接：PUT 字节后，桶里读回同样的内容', async () => {
    const key = 'direct/大文件.bin';
    const reply = await admin.post(`${STORAGE}/presign/`, {
      body: { bucket: 'scratch', key, contentType: 'application/x-big' },
    });
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'fields')).toEqual({
      'Content-Type': 'application/x-big',
    });
    const url = pathOf(at(reply.body, 'url'));

    const put = await raw(url, { method: 'PUT', body: BINARY });
    expect(put.status).toBe(200);
    expect(put.body).toEqual({ success: true });
    expect(put.headers.get('etag')).toBe(`"${md5(BINARY)}"`);

    const fetched = await downloadObject('scratch', key);
    expect([...fetched.bytes]).toEqual([...BINARY]);
    expect(fetched.headers.get('content-type')).toBe('application/x-big');
    expect(keysOf(await objects('scratch', 'direct/'))).toEqual([key]);
    // 上传链接不能拿来下载。
    expect(await statusOf(raw(url))).toBe(403);

    const plain = await admin.post(`${STORAGE}/presign/`, {
      body: { bucket: 'scratch', key: 'direct/b.bin' },
    });
    expect(at(plain.body, 'fields')).toEqual({});
    expect(at(plain.body, 'url')).not.toBe(at(reply.body, 'url'));
  });

  it('签发时不查对象在不在：链接拿到了，取的时候才 404；之后传上去就能取', async () => {
    const reply = await admin.get(
      `${STORAGE}/presign/?${query({ bucket: 'scratch', key: 'later.txt' })}`,
    );
    expect(reply.status).toBe(200);
    const url = pathOf(at(reply.body, 'url'));
    const missing = await raw(url);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      error: 'The specified key does not exist.',
    });
    await upload('scratch', 'later.txt', new TextEncoder().encode('到了'));
    const fetched = await raw(url);
    expect(new TextDecoder().decode(fetched.bytes)).toBe('到了');
  });

  it('错误分支：缺参数 400、敏感文件 404、非 JSON 400', async () => {
    const noKey = await admin.get(`${STORAGE}/presign/?bucket=scratch`);
    expect(noKey.status).toBe(400);
    expect(noKey.body).toEqual({ error: 'bucket and key are required' });
    const sensitive = await admin.get(
      `${STORAGE}/presign/?${query({ bucket: MAIN, key: 'agents/coder/openclaw.json' })}`,
    );
    expect(sensitive.status).toBe(404);
    expect(sensitive.body).toEqual({ error: '文件不存在' });

    const post = (body: unknown) =>
      admin.post(`${STORAGE}/presign/`, {
        body,
        headers: { 'content-type': 'application/json' },
      });
    const invalid = await post('{oops');
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ error: 'Invalid JSON body' });
    for (const body of [{}, { bucket: 'scratch' }, { key: 'a' }]) {
      const reply = await post(body);
      expect(reply.status).toBe(400);
      expect(reply.body).toEqual({ error: 'bucket and key are required' });
    }
    const sensitivePut = await post({ bucket: 'scratch', key: 'x/yarn.lock' });
    expect(sensitivePut.status).toBe(404);
    expect(sensitivePut.body).toEqual({ error: '文件不存在' });
  });
});

describe('对象存储的权限等级', () => {
  it('等级 1 / 2：能看、能下载、能拿下载链接；建桶、上传、删除一律 403 且数据不变', async () => {
    for (const [name, level] of [
      ['viewer', 1],
      ['operator', 2],
    ] as const) {
      const client = await loginAs(mock.app, name);
      expect(await bucketNames(client)).toEqual([MAIN, 'scratch', 'skills']);
      expect(
        await statusOf(client.get(`${STORAGE}/buckets/${MAIN}/objects/`)),
      ).toBe(200);
      const fetched = await downloadObject(MAIN, 'shared/README.md', client);
      expect(fetched.status).toBe(200);
      const link = await client.get(
        `${STORAGE}/presign/?${query({ bucket: MAIN, key: 'shared/README.md' })}`,
      );
      expect(link.status).toBe(200);
      expect(await statusOf(raw(pathOf(at(link.body, 'url'))))).toBe(200);

      const create = await client.post(`${STORAGE}/buckets/`, {
        body: { name: 'sneaky' },
      });
      expect(create.status).toBe(403);
      expect(create.body).toEqual(
        denial(level, 'create', 'storage.bucket', 'sneaky'),
      );
      const unnamed = await client.post(`${STORAGE}/buckets/`, { body: {} });
      expect(unnamed.body).toEqual(
        denial(level, 'create', 'storage.bucket', 'new-bucket'),
      );
      const removeBucket = await client.delete(`${STORAGE}/buckets/scratch/`);
      expect(removeBucket.status).toBe(403);
      expect(removeBucket.body).toEqual(
        denial(level, 'delete', 'storage.bucket', 'scratch'),
      );
      const bulk = await client.post(
        `${STORAGE}/buckets/${MAIN}/bulk-delete/`,
        { body: { keys: ['shared/README.md'] } },
      );
      expect(bulk.status).toBe(403);
      expect(bulk.body).toEqual(
        denial(level, 'delete', 'storage.bucket', MAIN),
      );
      const removeObject = await client.delete(
        `${STORAGE}/buckets/${MAIN}/objects/shared/README.md/`,
      );
      expect(removeObject.status).toBe(403);
      expect(removeObject.body).toEqual(
        denial(level, 'delete', 'storage.object', `${MAIN}/shared/README.md`),
      );
      const uploaded = await upload('scratch', 'x.bin', BINARY, '', client);
      expect(uploaded.status).toBe(403);
      expect(uploaded.body).toEqual(
        denial(level, 'create', 'storage', 'upload'),
      );
      const presignPut = await client.post(`${STORAGE}/presign/`, {
        body: { bucket: 'scratch', key: 'x.bin' },
      });
      expect(presignPut.status).toBe(403);
      expect(presignPut.body).toEqual(
        denial(level, 'create', 'storage', 'presign'),
      );
    }
    expect(await bucketNames()).toEqual([MAIN, 'scratch', 'skills']);
    expect(await objects('scratch')).toEqual([]);
    expect(await statusOf(downloadObject(MAIN, 'shared/README.md'))).toBe(200);
  });

  it('未登录 401；建桶时非法 JSON 的 400 先于权限检查', async () => {
    const anonymous = new Browser(mock.app);
    expect(await statusOf(anonymous.get(`${STORAGE}/buckets/`))).toBe(401);
    expect(
      await statusOf(
        anonymous.get(
          `${STORAGE}/download/?bucket=${MAIN}&key=shared/README.md`,
        ),
      ),
    ).toBe(401);
    const viewer = await loginAs(mock.app, 'viewer');
    const invalid = await viewer.post(`${STORAGE}/buckets/`, {
      body: '{oops',
      headers: { 'content-type': 'application/json' },
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ error: 'Invalid JSON body' });
  });

  it('权限拒绝进审计；桶级写操作本身不写审计（源如此）', async () => {
    const before = mock.ctx.state.governance.audit.events.length;
    await admin.post(`${STORAGE}/buckets/`, { body: { name: 'audited' } });
    const viewer = await loginAs(mock.app, 'viewer');
    await viewer.delete(`${STORAGE}/buckets/audited/`);
    const events = mock.ctx.state.governance.audit.events.slice(before);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor: 'viewer',
      actor_level: 1,
      entity_name: 'audited',
      action: 'rbac.deny.delete',
      severity: 'warning',
    });
  });
});

describe('对象存储的部署形态', () => {
  it('没配 MinIO：桶级接口一律 502', async () => {
    await patchAssets({ storage: { configured: false } });
    for (const pending of [
      admin.get(`${STORAGE}/buckets/`),
      admin.post(`${STORAGE}/buckets/`, { body: { name: 'x' } }),
      admin.delete(`${STORAGE}/buckets/scratch/`),
      admin.post(`${STORAGE}/buckets/${MAIN}/bulk-delete/`, {
        body: { keys: ['a'] },
      }),
      admin.get(`${STORAGE}/buckets/${MAIN}/objects/`),
      admin.delete(`${STORAGE}/buckets/${MAIN}/objects/shared/README.md/`),
      admin.get(`${STORAGE}/buckets/${MAIN}/stats/`),
      admin.get(`${STORAGE}/download/?bucket=${MAIN}&key=shared/README.md`),
      admin.get(`${STORAGE}/presign/?bucket=${MAIN}&key=shared/README.md`),
      admin.post(`${STORAGE}/presign/`, {
        body: { bucket: MAIN, key: 'a.bin' },
      }),
      admin.post(`${STORAGE}/upload/?bucket=${MAIN}&key=a.bin`, { body: 'x' }),
    ]) {
      const reply = await pending;
      expect(reply.status).toBe(502);
      expect(reply.body).toEqual(MINIO_NOT_CONFIGURED);
    }
    await patchAssets({ storage: { configured: true } });
    expect(await statusOf(downloadObject(MAIN, 'shared/README.md'))).toBe(200);
  });

  it('无状态部署：整组 501', async () => {
    await control('/__mock/deployment', { authMode: 'stateless' });
    for (const pending of [
      admin.get(`${STORAGE}/buckets/`),
      admin.get(`${STORAGE}/buckets/${MAIN}/objects/`),
      admin.get(`${STORAGE}/download/?bucket=${MAIN}&key=shared/README.md`),
      admin.post(`${STORAGE}/upload/?bucket=${MAIN}&key=a.bin`, { body: 'x' }),
    ]) {
      const reply = await pending;
      expect(reply.status).toBe(501);
      expect(reply.body).toMatchObject({
        success: false,
        code: 'STATIC_MODE_UNAVAILABLE',
        capability: 'storage',
      });
    }
  });

  it('controller 不可达不影响对象存储（BFF 直连 MinIO）', async () => {
    await control('/__mock/deployment', { controllerHealthy: false });
    expect(await bucketNames()).toEqual([MAIN, 'scratch', 'skills']);
    const uploaded = await upload('scratch', 'a.bin', BINARY);
    expect(uploaded.status).toBe(200);
  });
});

describe('b5a 路由覆盖 (#1–#39)', () => {
  const ROUTE_NAMES = [
    'gateway.aiRoutes.list',
    'gateway.consumers.bind',
    'gateway.consumers.create',
    'gateway.consumers.delete',
    'gateway.consumers.list',
    'mcp.catalog.list',
    'mcp.servers.create',
    'mcp.servers.delete',
    'mcp.servers.get',
    'mcp.servers.list',
    'mcp.servers.test',
    'mcp.servers.update',
    'models.accessTables.list',
    'models.probe',
    'models.sglang.list',
    'skills.delete',
    'skills.download',
    'skills.get',
    'skills.list',
    'skills.nacos.config.get',
    'skills.nacos.config.update',
    'skills.nacos.download',
    'skills.nacos.events',
    'skills.nacos.fullSync',
    'skills.nacos.status',
    'skills.nacos.sync',
    'skills.update',
    'skills.upload',
    'storage.buckets.create',
    'storage.buckets.delete',
    'storage.buckets.list',
    'storage.buckets.stats',
    'storage.objects.bulkDelete',
    'storage.objects.delete',
    'storage.objects.download',
    'storage.objects.list',
    'storage.objects.upload',
    'storage.presign.get',
    'storage.presign.put',
  ];

  it('39 条路由都已注册', async () => {
    const reply = await admin.get('/__mock/routes');
    const registered = new Set(
      list(reply.body, 'routes').map((route) => text(route, 'name')),
    );
    expect(ROUTE_NAMES).toHaveLength(39);
    expect(ROUTE_NAMES.filter((name) => !registered.has(name))).toEqual([]);
  });

  it('逐条请求一遍之后，501 兜底一次也没命中', async () => {
    const abort = new AbortController();
    const requests: [string, string, unknown?][] = [
      ['POST', `${API}/models/probe/`, { token: 'sk-1' }],
      ['GET', `${API}/sglang-models/`],
      ['GET', `${API}/model-access-tables/`],
      ['GET', `${API}/gateway/ai-routes/`],
      ['GET', `${API}/gateway/consumers/`],
      ['POST', `${API}/gateway/consumers/`, { name: 'walk' }],
      ['POST', `${API}/gateway/consumers/c-walk/bind/`],
      ['DELETE', `${API}/gateway/consumers/c-walk/`],
      ['GET', `${API}/mcp-catalog/`],
      ['GET', `${API}/mcps/`],
      [
        'POST',
        `${API}/mcps/`,
        { name: 'walk', url: 'http://x', transport: 'sse' },
      ],
      ['GET', `${API}/mcps/walk/`],
      ['PUT', `${API}/mcps/walk/`, { timeout: 3 }],
      ['DELETE', `${API}/mcps/walk/`],
      ['POST', `${API}/mcps/test/`, { url: 'http://x' }],
      ['GET', `${API}/skills/`],
      ['POST', `${API}/skills/`, {}],
      ['GET', `${API}/skills/release-notes/`],
      ['PUT', `${API}/skills/release-notes/`, { description: 'x' }],
      ['GET', `${API}/skills/release-notes/download/`],
      ['DELETE', `${API}/skills/release-notes/`],
      ['GET', `${API}/skills/nacos/nacos-code-review/download/`],
      ['GET', `${API}/skills/nacos/config/`],
      ['PUT', `${API}/skills/nacos/config/`, { registryUrl: 'nacos://h/ns' }],
      ['POST', `${API}/skills/nacos/full-sync/`],
      ['GET', `${API}/skills/nacos/status/`],
      ['POST', `${API}/skills/nacos/sync/`],
      ['GET', `${STORAGE}/buckets/`],
      ['POST', `${STORAGE}/buckets/`, { name: 'walk' }],
      ['POST', `${STORAGE}/upload/?bucket=walk&key=a.txt`, 'x'],
      ['GET', `${STORAGE}/buckets/walk/objects/`],
      ['GET', `${STORAGE}/buckets/walk/stats/`],
      ['GET', `${STORAGE}/download/?bucket=walk&key=a.txt`],
      ['GET', `${STORAGE}/presign/?bucket=walk&key=a.txt`],
      ['POST', `${STORAGE}/presign/`, { bucket: 'walk', key: 'b.txt' }],
      ['POST', `${STORAGE}/buckets/walk/bulk-delete/`, { keys: ['nope'] }],
      ['DELETE', `${STORAGE}/buckets/walk/objects/a.txt/`],
      ['DELETE', `${STORAGE}/buckets/walk/`],
    ];
    const statuses: number[] = [];
    for (const [method, path, body] of requests) {
      const reply = await admin.call(
        method,
        path,
        body === undefined ? {} : { body },
      );
      statuses.push(reply.status);
    }
    const events = await mock.app.request(`${API}/skills/nacos/events/`, {
      headers: { cookie: cookieOf(admin) },
      signal: abort.signal,
    });
    statuses.push(events.status);
    abort.abort();

    expect(statuses).toHaveLength(39);
    expect(
      statuses.filter((status) => status === 501 || status === 404),
    ).toEqual([]);
    const unimplemented = await admin.get('/__mock/unimplemented');
    expect(at(unimplemented.body, 'count')).toBe(0);
  });
});
