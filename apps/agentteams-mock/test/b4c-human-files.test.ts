import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { Buffer } from 'node:buffer';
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

const PROXY_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';

const base = (name: string): string => `/api/agentteams/humans/${name}`;
/** 与源 `encodeHumanFilePath` 相同：按 `/` 切段、丢空段、逐段 encodeURIComponent。 */
const encodeRel = (rel: string): string =>
  rel
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
/** 字节读 / 写 / 删的 URL（不带尾斜杠，同 `humanFileDownloadUrl`）。 */
const file = (name: string, rel: string): string =>
  `${base(name)}/files/${encodeRel(rel)}`;
const files = (name: string): string => `${base(name)}/files/`;
const trash = (name: string, id = ''): string =>
  id === '' ? `${base(name)}/trash/` : `${base(name)}/trash/${id}/`;
const restore = (name: string, id: string): string =>
  `${base(name)}/trash/${id}/restore/`;
const quota = (name: string): string => `${base(name)}/quota/`;

const sha256 = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

/** 含全部 256 个字节值的确定性内容（NUL、0xFF、非法 UTF-8 序列都在里面）。 */
function sample(size: number, salt = 0): Uint8Array {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 7 + salt) % 256;
  return bytes;
}

let mock: MockAppInstance;
let admin: Client;
let alice: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
  alice = await loginAs(mock.app, 'alice');
});

afterEach(() => {
  mock.ctx.reset();
});

interface RawOptions {
  body?: Uint8Array;
  headers?: Record<string, string>;
}

/** 原始请求（二进制 body / 逐字节读响应）。 */
function raw(
  client: Client,
  method: string,
  path: string,
  options: RawOptions = {},
): Promise<Response> {
  return Promise.resolve(
    mock.app.request(path, {
      method,
      headers: {
        cookie: `at_dash_sess=${client.cookie('at_dash_sess') ?? ''}`,
        ...options.headers,
      },
      ...(options.body === undefined ? {} : { body: options.body }),
    }),
  );
}

async function upload(
  client: Client,
  name: string,
  rel: string,
  body: Uint8Array,
  headers: Record<string, string> = {},
): Promise<{ body: unknown; status: number }> {
  const response = await raw(client, 'PUT', file(name, rel), {
    body,
    headers: { 'content-type': 'application/octet-stream', ...headers },
  });
  const parsed: unknown = await response.json();
  return { status: response.status, body: parsed };
}

async function download(
  client: Client,
  name: string,
  rel: string,
  headers: Record<string, string> = {},
): Promise<{ bytes: Uint8Array; headers: Headers; status: number }> {
  const response = await raw(client, 'GET', file(name, rel), { headers });
  return {
    status: response.status,
    headers: response.headers,
    bytes: new Uint8Array(await response.arrayBuffer()),
  };
}

async function setSwitches(switches: Record<string, unknown>): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/people', {
    body: { switches },
  });
  expect(reply.status).toBe(200);
}

async function entryNames(client: Client, path: string): Promise<string[]> {
  const body = await bodyOf(client.get(path));
  return list(body, 'entries').map((entry) => text(entry, 'name'));
}

async function trashIds(client: Client, name: string): Promise<string[]> {
  const body = await bodyOf(client.get(trash(name)));
  return list(body, 'entries').map((entry) => text(entry, 'id'));
}

describe('human files：列表（03 §7.2）', () => {
  it('根目录：目录在前、文件在后，带 etag / updatedAt 与代理防缓存头', async () => {
    const reply = await alice.get(files('alice'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toContain('application/json');
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.headers.get('pragma')).toBe('no-cache');
    expect(reply.body).toEqual({
      path: 'files/',
      entries: [
        { name: 'big', type: 'directory', size: 0 },
        { name: 'docs', type: 'directory', size: 0 },
        { name: 'empty-dir', type: 'directory', size: 0 },
        {
          name: 'readme.md',
          type: 'file',
          size: 2048,
          etag: '"h1"',
          updatedAt: '2026-01-12T08:00:00Z',
        },
      ],
    });
  });

  it('子目录 ?list=1；不存在的目录 404；多层目录与中文名', async () => {
    const docs = await alice.get(`${file('alice', 'docs')}?list=1`);
    expect(docs.status).toBe(200);
    expect(at(docs.body, 'path')).toBe('files/docs/');
    // 占位对象 .keep 不出现在目录列表里。
    expect(list(docs.body, 'entries').map((e) => text(e, 'name'))).toEqual([
      'guide.md',
    ]);

    const missing = await alice.get(`${file('alice', 'nope')}?list=1`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      code: 'not_found',
      message: 'path not found',
    });

    expect(await entryNames(admin, files('admin'))).toEqual([
      'bin',
      'docs',
      'drafts',
      'images',
      'README.md',
    ]);
    expect(await entryNames(admin, `${file('admin', 'docs')}/?list=1`)).toEqual(
      ['api', '设计方案.md'],
    );
    const nested = await admin.get(`${file('admin', 'docs/api/v2')}?list=1`);
    expect(at(nested.body, 'path')).toBe('files/docs/api/v2/');
    expect(at(nested.body, 'entries', 0, 'name')).toBe('changes.txt');
  });

  it('递归平铺 ?recursive=1：limit + cursor 翻页', async () => {
    const first = await alice.get(`${files('alice')}?recursive=1&limit=2`);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({
      entries: [
        {
          path: 'files/big/dataset.bin',
          size: 9_437_184,
          etag: '"h5"',
          updatedAt: '2026-01-15T02:00:00Z',
        },
        {
          path: 'files/docs/.keep',
          size: 0,
          etag: '"h3"',
          updatedAt: '2026-01-12T08:00:00Z',
        },
      ],
      nextKey: 'files/docs/.keep',
    });
    const cursor = encodeURIComponent(text(first.body, 'nextKey'));
    const rest = await alice.get(
      `${files('alice')}?recursive=1&limit=10&cursor=${cursor}`,
    );
    expect(list(rest.body, 'entries').map((e) => text(e, 'path'))).toEqual([
      'files/docs/guide.md',
      'files/empty-dir/.keep',
      'files/readme.md',
    ]);
    expect(rest.body).not.toHaveProperty('nextKey');

    // 子目录范围内的递归。
    const scoped = await alice.get(`${file('alice', 'docs')}?recursive=1`);
    expect(list(scoped.body, 'entries')).toHaveLength(2);
  });
});

describe('human files：下载与 HEAD', () => {
  it('gET 字节：Content-Type / Disposition / Length / ETag / Last-Modified，流式分支只有 cache-control', async () => {
    const got = await download(alice, 'alice', 'readme.md');
    expect(got.status).toBe(200);
    expect(got.bytes.byteLength).toBe(2048);
    expect(got.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(got.headers.get('content-length')).toBe('2048');
    expect(got.headers.get('etag')).toBe('"h1"');
    expect(got.headers.get('last-modified')).toBe(
      'Mon, 12 Jan 2026 08:00:00 GMT',
    );
    expect(got.headers.get('accept-ranges')).toBe('bytes');
    expect(got.headers.get('content-disposition')).toBe(
      `attachment; filename="readme.md"; filename*=UTF-8''readme.md`,
    );
    expect(got.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(got.headers.get('pragma')).toBeNull();
    expect(Buffer.from(got.bytes).toString('utf8')).toContain(
      '# Alice 的文件区',
    );

    const png = await download(admin, 'admin', 'images/logo.png');
    expect(png.headers.get('content-type')).toBe('image/png');
    expect([...png.bytes.subarray(0, 4)]).toEqual([137, 80, 78, 71]);
    const json = await download(admin, 'admin', 'docs/api/openapi.json');
    expect(json.headers.get('content-type')).toBe('application/json');
    const bin = await download(admin, 'admin', 'bin/model.bin');
    expect(bin.headers.get('content-type')).toBe('application/octet-stream');
    expect([...bin.bytes]).toEqual([0, 1, 2, 3, 255, 0, 16, 0]);
  });

  it('hEAD：没有 body，头与 GET 一致（外加代理的三个防缓存头）', async () => {
    const response = await raw(alice, 'HEAD', file('alice', 'docs/guide.md'));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
    expect(response.headers.get('content-length')).toBe('5120');
    expect(response.headers.get('etag')).toBe('"h2"');
    expect(response.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(response.headers.get('pragma')).toBe('no-cache');

    // HEAD 不看 query：?list=1 也按文件处理。
    const listed = await raw(
      alice,
      'HEAD',
      `${file('alice', 'docs/guide.md')}?list=1`,
    );
    expect(listed.headers.get('content-length')).toBe('5120');

    const missing = await raw(alice, 'HEAD', file('alice', 'nope.txt'));
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe('');
  });

  it('不存在的文件 / 目录当文件读：404 {code,message}', async () => {
    const missing = await alice.get(file('alice', 'nope.txt'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      code: 'not_found',
      message: 'file not found',
    });
    expect(await statusOf(alice.get(file('alice', 'docs')))).toBe(404);
  });

  it('条件读：If-None-Match 命中 304（空体 + etag + no-store），不命中 200；If-Match 不符 412', async () => {
    const hit = await download(alice, 'alice', 'readme.md', {
      'if-none-match': '"h1"',
    });
    expect(hit.status).toBe(304);
    expect(hit.bytes.byteLength).toBe(0);
    expect(hit.headers.get('etag')).toBe('"h1"');
    expect(hit.headers.get('cache-control')).toBe('no-store');

    const weak = await download(alice, 'alice', 'readme.md', {
      'if-none-match': 'W/"zzz", W/"h1"',
    });
    expect(weak.status).toBe(304);

    const miss = await download(alice, 'alice', 'readme.md', {
      'if-none-match': '"stale"',
    });
    expect(miss.status).toBe(200);
    expect(miss.bytes.byteLength).toBe(2048);

    const head = await raw(alice, 'HEAD', file('alice', 'readme.md'), {
      headers: { 'if-none-match': '"h1"' },
    });
    expect(head.status).toBe(304);

    const precondition = await alice.get(file('alice', 'readme.md'), {
      headers: { 'if-match': '"stale"' },
    });
    expect(precondition.status).toBe(412);
    expect(precondition.body).toEqual({
      code: 'precondition_failed',
      message: 'etag mismatch',
    });
  });

  it('range：206 + Content-Range、后缀范围、越界 416、If-Range 不符回全量；大文件按需生成', async () => {
    const full = await download(alice, 'alice', 'readme.md');
    const part = await download(alice, 'alice', 'readme.md', {
      range: 'bytes=10-19',
    });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe('bytes 10-19/2048');
    expect(part.headers.get('content-length')).toBe('10');
    expect([...part.bytes]).toEqual([...full.bytes.subarray(10, 20)]);

    const suffix = await download(alice, 'alice', 'readme.md', {
      range: 'bytes=-5',
    });
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get('content-range')).toBe('bytes 2043-2047/2048');
    expect([...suffix.bytes]).toEqual([...full.bytes.subarray(2043)]);

    const open = await download(alice, 'alice', 'readme.md', {
      range: 'bytes=2040-',
    });
    expect(open.headers.get('content-range')).toBe('bytes 2040-2047/2048');

    const beyond = await download(alice, 'alice', 'readme.md', {
      range: 'bytes=5000-',
    });
    expect(beyond.status).toBe(416);
    expect(beyond.headers.get('content-range')).toBe('bytes */2048');

    const stale = await download(alice, 'alice', 'readme.md', {
      range: 'bytes=0-9',
      'if-range': '"stale"',
    });
    expect(stale.status).toBe(200);
    expect(stale.bytes.byteLength).toBe(2048);
    const fresh = await download(alice, 'alice', 'readme.md', {
      range: 'bytes=0-9',
      'if-range': '"h1"',
    });
    expect(fresh.status).toBe(206);

    // 9 MiB 的对象不存内容：HEAD 给大小，Range 读到确定性字节（i % 251）。
    const head = await raw(alice, 'HEAD', file('alice', 'big/dataset.bin'));
    expect(head.headers.get('content-length')).toBe('9437184');
    const slice = await download(alice, 'alice', 'big/dataset.bin', {
      range: 'bytes=249-253',
    });
    expect(slice.status).toBe(206);
    expect([...slice.bytes]).toEqual([249, 250, 0, 1, 2]);
  });
});

describe('human files：上传（PUT）', () => {
  it('二进制往返：sha256 一致，列表 / HEAD / 配额同步可见', async () => {
    const body = sample(70_000);
    const put = await upload(alice, 'alice', 'uploads/blob.bin', body);
    expect(put.status).toBe(200);
    expect(put.body).toEqual({
      path: 'files/uploads/blob.bin',
      size: 70_000,
      etag: '"w1"',
    });

    const got = await download(alice, 'alice', 'uploads/blob.bin');
    expect(got.status).toBe(200);
    expect(got.bytes.byteLength).toBe(70_000);
    expect(sha256(got.bytes)).toBe(sha256(body));
    expect(got.headers.get('etag')).toBe('"w1"');
    expect(got.headers.get('content-length')).toBe('70000');
    expect(got.headers.get('last-modified')).toBe(
      'Thu, 15 Jan 2026 08:00:00 GMT',
    );

    const listing = await bodyOf(
      alice.get(`${file('alice', 'uploads')}?list=1`),
    );
    expect(at(listing, 'entries')).toEqual([
      {
        name: 'blob.bin',
        type: 'file',
        size: 70_000,
        etag: '"w1"',
        updatedAt: '2026-01-15T08:00:00Z',
      },
    ]);
    expect(await entryNames(alice, files('alice'))).toContain('uploads');
    expect(at(await bodyOf(alice.get(quota('alice'))), 'usedBytes')).toBe(
      9_444_352 + 70_000,
    );

    // 空文件也能存。
    const empty = await upload(
      alice,
      'alice',
      'uploads/empty',
      new Uint8Array(),
    );
    expect(empty.body).toEqual({
      path: 'files/uploads/empty',
      size: 0,
      etag: '"w2"',
    });
    const back = await download(alice, 'alice', 'uploads/empty');
    expect(back.status).toBe(200);
    expect(back.bytes.byteLength).toBe(0);
  });

  it('特殊文件名：中文、空格、#、%、+、多层目录，编码与源一致', async () => {
    const rel = '归档/2026 Q1/a+b/报告 #1 100%.pdf';
    expect(file('alice', rel)).toBe(
      '/api/agentteams/humans/alice/files/%E5%BD%92%E6%A1%A3/2026%20Q1/a%2Bb/%E6%8A%A5%E5%91%8A%20%231%20100%25.pdf',
    );
    const body = sample(4096, 3);
    const put = await upload(alice, 'alice', rel, body);
    expect(put.status).toBe(200);
    expect(at(put.body, 'path')).toBe(`files/${rel}`);

    const got = await download(alice, 'alice', rel);
    expect(got.status).toBe(200);
    expect(sha256(got.bytes)).toBe(sha256(body));
    expect(got.headers.get('content-type')).toBe('application/pdf');
    expect(got.headers.get('content-disposition')).toBe(
      `attachment; filename="__ #1 100_.pdf"; filename*=UTF-8''%E6%8A%A5%E5%91%8A%20%231%20100%25.pdf`,
    );

    expect(
      await entryNames(alice, `${file('alice', '归档/2026 Q1/a+b')}?list=1`),
    ).toEqual(['报告 #1 100%.pdf']);
    expect(await entryNames(alice, `${file('alice', '归档')}?list=1`)).toEqual([
      '2026 Q1',
    ]);
    const flat = await bodyOf(
      alice.get(`${file('alice', '归档')}?recursive=1`),
    );
    expect(at(flat, 'entries', 0, 'path')).toBe(`files/${rel}`);

    // 字面量 `+` 不是空格；`%2F` 解出来是分隔符。
    expect(await statusOf(alice.get(file('alice', '归档/2026 Q1/a b')))).toBe(
      404,
    );
    const slash = await download(
      alice,
      'alice',
      '归档%2F2026 Q1'.replace('%2F', '/'),
    );
    expect(slash.status).toBe(404);
    const encodedSlash = await raw(
      alice,
      'GET',
      `${base('alice')}/files/docs%2Fguide.md`,
    );
    expect(encodedSlash.status).toBe(200);
    expect(encodedSlash.headers.get('etag')).toBe('"h2"');
  });

  it('eTag 乐观并发：If-Match 过期 412 且内容不变；正确的 ETag 才写入并换新 ETag', async () => {
    const before = await download(alice, 'alice', 'readme.md');
    const stale = await upload(alice, 'alice', 'readme.md', sample(16), {
      'if-match': '"old"',
    });
    expect(stale.status).toBe(412);
    expect(stale.body).toEqual({
      code: 'precondition_failed',
      message: 'etag mismatch',
    });
    const unchanged = await download(alice, 'alice', 'readme.md');
    expect(unchanged.headers.get('etag')).toBe('"h1"');
    expect(sha256(unchanged.bytes)).toBe(sha256(before.bytes));

    const ok = await upload(alice, 'alice', 'readme.md', sample(16), {
      'if-match': '"h1"',
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({
      path: 'files/readme.md',
      size: 16,
      etag: '"w1"',
    });
    // 旧 ETag 立刻失效（第二个并发写者）。
    const second = await upload(alice, 'alice', 'readme.md', sample(8), {
      'if-match': '"h1"',
    });
    expect(second.status).toBe(412);
    const after = await download(alice, 'alice', 'readme.md');
    expect([...after.bytes]).toEqual([...sample(16)]);

    // 不带 If-Match = 覆盖。
    const overwrite = await upload(alice, 'alice', 'readme.md', sample(4));
    expect(at(overwrite.body, 'etag')).toBe('"w2"');
  });

  it('if-Match 指向不存在的文件 412；If-None-Match: * 只允许新建', async () => {
    const ghost = await upload(alice, 'alice', 'new.txt', sample(4), {
      'if-match': '"h1"',
    });
    expect(ghost.status).toBe(412);
    expect(await statusOf(alice.get(file('alice', 'new.txt')))).toBe(404);

    const exists = await upload(alice, 'alice', 'readme.md', sample(4), {
      'if-none-match': '*',
    });
    expect(exists.status).toBe(412);
    expect(exists.body).toEqual({
      code: 'precondition_failed',
      message: 'file already exists',
    });
    const created = await upload(alice, 'alice', 'new.txt', sample(4), {
      'if-none-match': '*',
    });
    expect(created.status).toBe(200);
  });

  it('文件 / 目录形态冲突 409；路径为空 400；非法路径 400', async () => {
    const underFile = await upload(alice, 'alice', 'readme.md/x', sample(1));
    expect(underFile.status).toBe(409);
    expect(underFile.body).toEqual({
      code: 'conflict',
      message: 'parent path is a file',
    });
    const overDir = await upload(alice, 'alice', 'docs', sample(1));
    expect(overDir.status).toBe(409);
    expect(overDir.body).toEqual({
      code: 'conflict',
      message: 'path is a directory',
    });

    // 源：BFF 本地校验，不带代理头。
    const empty = await raw(alice, 'PUT', `${base('alice')}/files/%2F`, {
      body: sample(1),
    });
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ message: 'path is required' });
    expect(empty.headers.get('pragma')).toBeNull();

    const traversal = await raw(
      alice,
      'PUT',
      `${base('alice')}/files/docs/..%2Fsecret`,
      { body: sample(1) },
    );
    expect(traversal.status).toBe(400);
    expect(await traversal.json()).toEqual({
      code: 'bad_request',
      message: 'malformed path',
    });
    expect(
      Object.keys(mock.ctx.state.people.fileAreas.alice?.objects ?? {}),
    ).toHaveLength(5);
  });

  it('pOST：预签名 / commit 不支持（404，客户端回落直传），其它 400', async () => {
    const presign = await alice.post(`${file('alice', 'x.bin')}/?presign=1`);
    expect(presign.status).toBe(404);
    expect(presign.body).toEqual({
      code: 'not_found',
      message: 'presign is not supported',
    });
    const commit = await alice.post(`${file('alice', 'x.bin')}/commit/`);
    expect(commit.status).toBe(404);
    expect(at(commit.body, 'code')).toBe('not_found');
    const other = await alice.post(file('alice', 'x.bin'));
    expect(other.status).toBe(400);
    expect(other.body).toEqual({
      code: 'bad_request',
      message: 'unsupported file operation',
    });
    const download404 = await alice.get(
      `${file('alice', 'readme.md')}?presign=1`,
    );
    expect(download404.status).toBe(404);
    expect(at(download404.body, 'message')).toBe('presign is not supported');
  });
});

describe('human files：软删 → 回收站 → 恢复 / 彻底删除（03 §7.3）', () => {
  it('回收站种子：两条，字段形状', async () => {
    const reply = await alice.get(trash('alice'));
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      entries: [
        {
          id: '20260101T080000Z-aaaa',
          path: 'files/docs/a.md',
          size: 2048,
          deletedAt: '2026-01-01T08:00:00Z',
          caller: 'admin',
          role: 'admin',
        },
        {
          id: '20260108T080000Z-bbbb',
          path: 'files/readme.md',
          size: 10,
          deletedAt: '2026-01-08T08:00:00Z',
        },
      ],
    });
  });

  it('删除文件进回收站，恢复后字节 / ETag 原样回来', async () => {
    const before = await download(alice, 'alice', 'docs/guide.md');
    const removed = await alice.delete(file('alice', 'docs/guide.md'));
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ trashId: '20260115T080000Z-1001' });

    expect(await statusOf(alice.get(file('alice', 'docs/guide.md')))).toBe(404);
    // 目录还在（.keep 占位），但列表是空的。
    expect(await entryNames(alice, `${file('alice', 'docs')}?list=1`)).toEqual(
      [],
    );
    const entries = list(await bodyOf(alice.get(trash('alice'))), 'entries');
    expect(entries.at(-1)).toEqual({
      id: '20260115T080000Z-1001',
      path: 'files/docs/guide.md',
      size: 5120,
      deletedAt: '2026-01-15T08:00:00Z',
      caller: 'alice',
      role: 'human',
    });
    // 回收站不占配额。
    expect(at(await bodyOf(alice.get(quota('alice'))), 'usedBytes')).toBe(
      9_444_352 - 5120,
    );

    const restored = await alice.post(
      restore('alice', '20260115T080000Z-1001'),
    );
    expect(restored.status).toBe(200);
    expect(restored.body).toEqual({
      path: 'files/docs/guide.md',
      size: 5120,
      etag: '"h2"',
    });
    const after = await download(alice, 'alice', 'docs/guide.md');
    expect(after.status).toBe(200);
    expect(sha256(after.bytes)).toBe(sha256(before.bytes));
    expect(after.headers.get('etag')).toBe('"h2"');
    expect(await trashIds(alice, 'alice')).toEqual([
      '20260101T080000Z-aaaa',
      '20260108T080000Z-bbbb',
    ]);
  });

  it('恢复：原路径已被占用 409，overwrite=1 覆盖；不存在的条目 404', async () => {
    const conflict = await alice.post(
      restore('alice', '20260108T080000Z-bbbb'),
    );
    expect(conflict.status).toBe(409);
    expect(conflict.body).toEqual({
      code: 'conflict',
      message: 'target path already exists',
    });
    expect(await trashIds(alice, 'alice')).toHaveLength(2);

    const forced = await alice.post(
      `${restore('alice', '20260108T080000Z-bbbb')}?overwrite=1`,
    );
    expect(forced.status).toBe(200);
    expect(forced.body).toEqual({
      path: 'files/readme.md',
      size: 10,
      etag: '"t-bbbb"',
    });
    const head = await raw(alice, 'HEAD', file('alice', 'readme.md'));
    expect(head.headers.get('content-length')).toBe('10');
    expect(await trashIds(alice, 'alice')).toEqual(['20260101T080000Z-aaaa']);

    // 原路径空着的条目直接恢复。
    expect(
      await statusOf(alice.post(restore('alice', '20260101T080000Z-aaaa'))),
    ).toBe(200);
    expect(await statusOf(alice.get(file('alice', 'docs/a.md')))).toBe(200);

    const missing = await alice.post(restore('alice', 'nope'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      code: 'not_found',
      message: 'trash entry not found',
    });
  });

  it('彻底删除：只有管理员；204 之后列表里没有，重复 404', async () => {
    const id = '20260101T080000Z-aaaa';
    const refused = await alice.delete(trash('alice', id));
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual({ code: 'forbidden', message: 'admin only' });
    expect(await trashIds(alice, 'alice')).toContain(id);

    const purged = await admin.delete(trash('alice', id));
    expect(purged.status).toBe(204);
    expect(purged.text).toBe('');
    expect(await trashIds(alice, 'alice')).toEqual(['20260108T080000Z-bbbb']);
    expect(await statusOf(alice.post(restore('alice', id)))).toBe(404);

    const again = await admin.delete(trash('alice', id));
    expect(again.status).toBe(404);
    expect(again.body).toEqual({
      code: 'not_found',
      message: 'trash entry not found',
    });
  });

  it('删除目录 = 递归软删，每个对象一条；不存在 404；路径为空 400', async () => {
    const removed = await admin.delete(file('alice', 'docs'));
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({
      trashId: '20260115T080000Z-1001',
      trashIds: ['20260115T080000Z-1001', '20260115T080000Z-1002'],
    });
    expect(await statusOf(alice.get(`${file('alice', 'docs')}?list=1`))).toBe(
      404,
    );
    const entries = list(await bodyOf(alice.get(trash('alice'))), 'entries');
    expect(
      entries.slice(-2).map((e) => [at(e, 'path'), at(e, 'role')]),
    ).toEqual([
      ['files/docs/.keep', 'admin'],
      ['files/docs/guide.md', 'admin'],
    ]);

    const missing = await alice.delete(file('alice', 'nope.txt'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      code: 'not_found',
      message: 'file not found',
    });
    const empty = await alice.delete(`${base('alice')}/files/%2F`);
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({ message: 'path is required' });
  });

  it('同一路径删两次：两条回收站记录，可分别恢复（后恢复的要 overwrite）', async () => {
    await upload(alice, 'alice', 'note.txt', sample(3, 1));
    const first = await bodyOf(alice.delete(file('alice', 'note.txt')));
    await upload(alice, 'alice', 'note.txt', sample(5, 2));
    const second = await bodyOf(alice.delete(file('alice', 'note.txt')));
    expect([at(first, 'trashId'), at(second, 'trashId')]).toEqual([
      '20260115T080000Z-1001',
      '20260115T080000Z-1002',
    ]);
    expect(
      await statusOf(alice.post(restore('alice', text(second, 'trashId')))),
    ).toBe(200);
    expect(
      await statusOf(alice.post(restore('alice', text(first, 'trashId')))),
    ).toBe(409);
    expect(
      await statusOf(
        alice.post(`${restore('alice', text(first, 'trashId'))}?overwrite=1`),
      ),
    ).toBe(200);
    const got = await download(alice, 'alice', 'note.txt');
    expect([...got.bytes]).toEqual([...sample(3, 1)]);
  });
});

describe('human files：配额', () => {
  it('读配额：usedBytes 是现存对象之和；quotaFiles 只在设置过时出现', async () => {
    const reply = await alice.get(quota('alice'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.body).toEqual({
      usedBytes: 9_444_352,
      quotaBytes: 1_000_000_000,
    });
    const own = await bodyOf(admin.get(quota('admin')));
    expect(at(own, 'quotaBytes')).toBe(1_073_741_824);
    expect(at(own, 'quotaFiles')).toBe(1000);
    const viewer = await loginAs(mock.app, 'viewer');
    expect(await bodyOf(viewer.get(quota('viewer')))).toEqual({
      usedBytes: 0,
      quotaBytes: null,
    });
  });

  it('改配额（PUT）→ 204 → 读回；超额上传 413，贴线成功；改回无限制后放行', async () => {
    const set = await admin.put(quota('alice'), {
      body: { quotaBytes: 9_444_352 + 10 },
    });
    expect(set.status).toBe(204);
    expect(set.text).toBe('');
    expect(await bodyOf(alice.get(quota('alice')))).toEqual({
      usedBytes: 9_444_352,
      quotaBytes: 9_444_362,
    });

    const over = await upload(alice, 'alice', 'q.bin', sample(11));
    expect(over.status).toBe(413);
    expect(over.body).toEqual({
      code: 'quota_exceeded',
      message: 'quota exceeded',
    });
    expect(await statusOf(alice.get(file('alice', 'q.bin')))).toBe(404);

    const fit = await upload(alice, 'alice', 'q.bin', sample(10));
    expect(fit.status).toBe(200);
    expect(at(await bodyOf(alice.get(quota('alice'))), 'usedBytes')).toBe(
      9_444_362,
    );
    // 满额时：等大 / 变小的覆盖允许，变大不允许。
    const same = await upload(alice, 'alice', 'q.bin', sample(10, 9));
    expect(same.status).toBe(200);
    const grow = await upload(alice, 'alice', 'q.bin', sample(12));
    expect(grow.status).toBe(413);

    // 恢复回收站条目同样受配额约束。
    const blocked = await alice.post(restore('alice', '20260101T080000Z-aaaa'));
    expect(blocked.status).toBe(413);
    expect(at(blocked.body, 'code')).toBe('quota_exceeded');

    expect(
      await statusOf(admin.put(quota('alice'), { body: { quotaBytes: null } })),
    ).toBe(204);
    expect(
      at(await bodyOf(alice.get(quota('alice'))), 'quotaBytes'),
    ).toBeNull();
    const free = await upload(alice, 'alice', 'q.bin', sample(5000));
    expect(free.status).toBe(200);
  });

  it('零额度（observer）：任何非空写入 413，空文件可以', async () => {
    const observer = await loginAs(mock.app, 'observer');
    expect(await bodyOf(observer.get(quota('observer')))).toEqual({
      usedBytes: 0,
      quotaBytes: 0,
    });
    const refused = await upload(observer, 'observer', 'a.txt', sample(1));
    expect(refused.status).toBe(413);
    expect(at(refused.body, 'code')).toBe('quota_exceeded');
    const empty = await upload(observer, 'observer', '.keep', new Uint8Array());
    expect(empty.status).toBe(200);
  });

  it('改配额的权限与校验：1 / 2 级 403（源 RBAC 体），非法值 400', async () => {
    const forbidden = await alice.put(quota('alice'), {
      body: { quotaBytes: 1 },
    });
    expect(forbidden.status).toBe(403);
    expect(forbidden.body).toEqual({
      success: false,
      error: '权限等级 2 不允许 "update" 操作',
      action: 'update',
      resourceType: 'team',
      resourceName: 'alice',
    });
    const viewer = await loginAs(mock.app, 'viewer');
    const readonly = await viewer.put(quota('viewer'), {
      body: { quotaBytes: 1 },
    });
    expect(readonly.status).toBe(403);
    expect(at(readonly.body, 'error')).toBe('权限等级 1 不允许 "update" 操作');

    const negative = await admin.put(quota('alice'), {
      body: { quotaBytes: -1 },
    });
    expect(negative.status).toBe(400);
    expect(negative.body).toEqual({
      code: 'bad_request',
      message: 'quotaBytes must be null or a non-negative number',
    });
    const garbage = await admin.put(quota('alice'), {
      body: 'x',
      headers: { 'content-type': 'application/json' },
    });
    expect(garbage.status).toBe(400);
    expect(at(await bodyOf(alice.get(quota('alice'))), 'quotaBytes')).toBe(
      1_000_000_000,
    );

    const filesQuota = await admin.put(quota('alice'), {
      body: { quotaFiles: 50 },
    });
    expect(filesQuota.status).toBe(204);
    expect(await bodyOf(alice.get(quota('alice')))).toEqual({
      usedBytes: 9_444_352,
      quotaBytes: 1_000_000_000,
      quotaFiles: 50,
    });
  });

  it('单文件上限（开关 maxFileBytes）：超过 413 size_exceeded', async () => {
    await setSwitches({ maxFileBytes: 8 });
    const big = await upload(alice, 'alice', 'big.bin', sample(9));
    expect(big.status).toBe(413);
    expect(big.body).toEqual({
      code: 'size_exceeded',
      message: 'file exceeds the 8 bytes limit',
    });
    const ok = await upload(alice, 'alice', 'big.bin', sample(8));
    expect(ok.status).toBe(200);
  });
});

describe('human files：同步', () => {
  it('有 manifest 的人：status 摘要 + manifest（带 ETag 头）', async () => {
    const status = await alice.get(`${base('alice')}/sync/status/`);
    expect(status.status).toBe(200);
    expect(status.body).toEqual({
      entries: 12,
      tombstones: 2,
      generation: 7,
      updatedAt: '2026-01-15T06:30:00Z',
      updatedBy: 'alice',
    });
    const manifest = await alice.get(`${base('alice')}/sync/manifest/`);
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get('etag')).toBe('W/"etag-1"');
    expect(at(manifest.body, 'generation')).toBe(7);
    expect(at(manifest.body, 'version')).toBe(1);
  });

  it('没有 manifest：默认 status 回零摘要、manifest 404；开关切到 404 / 405', async () => {
    const zero = await admin.get(`${base('admin')}/sync/status/`);
    expect(zero.status).toBe(200);
    expect(zero.body).toEqual({
      entries: 0,
      tombstones: 0,
      generation: 0,
      updatedAt: '',
      updatedBy: '',
    });
    const manifest = await admin.get(`${base('admin')}/sync/manifest/`);
    expect(manifest.status).toBe(404);
    expect(manifest.body).toEqual({
      code: 'not_found',
      message: 'sync manifest not found',
    });

    await setSwitches({ syncMissing: 'not_found' });
    expect(await statusOf(admin.get(`${base('admin')}/sync/status/`))).toBe(
      404,
    );
    expect(await statusOf(admin.get(`${base('admin')}/sync/manifest/`))).toBe(
      404,
    );
    await setSwitches({ syncMissing: 'unsupported' });
    expect(await statusOf(admin.get(`${base('admin')}/sync/status/`))).toBe(
      405,
    );
    expect(await statusOf(admin.get(`${base('admin')}/sync/manifest/`))).toBe(
      405,
    );
    // 有记录的人不受开关影响。
    expect(await statusOf(alice.get(`${base('alice')}/sync/status/`))).toBe(
      200,
    );
  });
});

describe('human files：权限与环境', () => {
  const forbidden = { code: 'forbidden', message: 'forbidden' };

  it('只读账号（1 级）访问别人的文件区：全部 403，状态不变', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const calls: [string, string][] = [
      ['GET', files('alice')],
      ['GET', `${file('alice', 'docs')}?list=1`],
      ['GET', file('alice', 'readme.md')],
      ['HEAD', file('alice', 'readme.md')],
      ['DELETE', file('alice', 'readme.md')],
      ['POST', `${file('alice', 'x')}/?presign=1`],
      ['GET', trash('alice')],
      ['DELETE', trash('alice', '20260101T080000Z-aaaa')],
      ['POST', restore('alice', '20260101T080000Z-aaaa')],
      ['GET', quota('alice')],
      ['GET', `${base('alice')}/sync/status/`],
      ['GET', `${base('alice')}/sync/manifest/`],
    ];
    const seen: [number, unknown][] = [];
    for (const [method, path] of calls) {
      const reply = await viewer.call(method, path);
      seen.push([reply.status, method === 'HEAD' ? forbidden : reply.body]);
    }
    expect(seen).toEqual(calls.map(() => [403, forbidden]));

    const put = await upload(viewer, 'alice', 'hack.txt', sample(4));
    expect(put.status).toBe(403);
    expect(put.body).toEqual(forbidden);
    expect(await entryNames(alice, files('alice'))).not.toContain('hack.txt');
    expect(await trashIds(alice, 'alice')).toHaveLength(2);
  });

  it('2 级账号同样只能碰自己的文件区；管理员可以碰任何人的', async () => {
    expect(await statusOf(alice.get(files('admin')))).toBe(403);
    expect(await statusOf(alice.get(file('observer', 'x')))).toBe(403);
    const operator = await loginAs(mock.app, 'operator');
    expect(await statusOf(operator.get(files('alice')))).toBe(403);

    const put = await upload(admin, 'viewer', 'from-admin.txt', sample(4));
    expect(put.status).toBe(200);
    expect(await entryNames(admin, files('viewer'))).toEqual([
      'from-admin.txt',
    ]);
  });

  it('只读账号在自己的文件区里可以读写删（文件区按「本人」授权，不看等级）', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const put = await upload(viewer, 'viewer', 'mine.txt', sample(6));
    expect(put.status).toBe(200);
    const got = await download(viewer, 'viewer', 'mine.txt');
    expect([...got.bytes]).toEqual([...sample(6)]);
    const removed = await viewer.delete(file('viewer', 'mine.txt'));
    expect(removed.status).toBe(200);
    const entries = list(await bodyOf(viewer.get(trash('viewer'))), 'entries');
    expect(at(entries, 0, 'caller')).toBe('viewer');
    expect(at(entries, 0, 'role')).toBe('human');
    expect(
      await statusOf(viewer.post(restore('viewer', text(entries, 0, 'id')))),
    ).toBe(200);
  });

  it('未登录 401；不存在的 Human 404', async () => {
    const anonymous = new Browser(mock.app);
    const paths = [
      files('alice'),
      file('alice', 'readme.md'),
      trash('alice'),
      quota('alice'),
      `${base('alice')}/sync/status/`,
    ];
    const seen: [number, unknown][] = [];
    for (const path of paths) {
      const reply = await anonymous.get(path);
      seen.push([reply.status, reply.body]);
    }
    expect(seen).toEqual(paths.map(() => [401, { error: 'Unauthorized' }]));
    expect(
      await statusOf(anonymous.call('PUT', file('alice', 'x'), { body: 'x' })),
    ).toBe(401);

    const missing = await admin.get(files('nobody'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      code: 'not_found',
      message: 'human nobody not found',
    });
    expect(await statusOf(admin.get(quota('nobody')))).toBe(404);
    expect(await statusOf(admin.get(trash('nobody')))).toBe(404);
    expect(await statusOf(admin.get(`${base('nobody')}/sync/status/`))).toBe(
      404,
    );
  });

  it('开关 storageUnavailable：文件 / 回收站 / 配额 503，同步不受影响', async () => {
    await setSwitches({ storageUnavailable: true });
    const listing = await alice.get(files('alice'));
    expect(listing.status).toBe(503);
    expect(listing.body).toEqual({
      code: 'storage_unavailable',
      message: 'object storage is unavailable',
    });
    expect(await statusOf(alice.get(file('alice', 'readme.md')))).toBe(503);
    expect(await statusOf(alice.get(trash('alice')))).toBe(503);
    expect(await statusOf(alice.get(quota('alice')))).toBe(503);
    const put = await upload(alice, 'alice', 'x', sample(1));
    expect(put.status).toBe(503);
    expect(await statusOf(alice.get(`${base('alice')}/sync/status/`))).toBe(
      200,
    );
  });

  it('controller 不可达：502', async () => {
    const down = await admin.post('/__mock/deployment', {
      body: { controllerHealthy: false },
    });
    expect(down.status).toBe(200);
    expect(await statusOf(alice.get(files('alice')))).toBe(502);
    expect(await statusOf(alice.get(file('alice', 'readme.md')))).toBe(502);
    expect(await statusOf(alice.delete(file('alice', 'readme.md')))).toBe(502);
    expect(await statusOf(alice.get(trash('alice')))).toBe(502);
    expect(await statusOf(alice.get(quota('alice')))).toBe(502);
    expect(await statusOf(alice.get(`${base('alice')}/sync/status/`))).toBe(
      502,
    );
    expect(mock.ctx.state.people.fileAreas.alice?.objects).toHaveProperty([
      'readme.md',
    ]);
  });

  it('文件内容存在 slice 里（base64），控制面可以读写', async () => {
    await upload(alice, 'alice', 'hello.txt', Buffer.from('hi\n'));
    const slice = await admin.get('/__mock/state/people');
    expect(
      at(slice.body, 'state', 'fileAreas', 'alice', 'objects', 'hello.txt'),
    ).toEqual({
      size: 3,
      etag: '"w1"',
      updatedAt: '2026-01-15T08:00:00Z',
      content: 'aGkK',
    });
    const patched = await admin.call('PATCH', '/__mock/state/people', {
      body: {
        fileAreas: {
          alice: {
            objects: {
              'seeded.txt': {
                size: 2,
                etag: '"s1"',
                updatedAt: '2026-01-15T08:00:00Z',
                content: 'b2s=',
              },
            },
          },
        },
      },
    });
    expect(patched.status).toBe(200);
    const got = await download(alice, 'alice', 'seeded.txt');
    expect(Buffer.from(got.bytes).toString('utf8')).toBe('ok');
  });
});
