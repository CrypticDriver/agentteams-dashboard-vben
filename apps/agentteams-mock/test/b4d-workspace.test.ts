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
  statusOf,
  text,
} from './helpers';

const base = (worker: string): string =>
  `/api/agentteams/workers/${worker}/workspace-files`;
const tree = (worker: string, path = ''): string =>
  `${base(worker)}/tree/?path=${encodeURIComponent(path)}`;
const content = (worker: string, path: string, extra = ''): string =>
  `${base(worker)}/file-content/?path=${encodeURIComponent(path)}${extra}`;
const metadata = (worker: string, path: string): string =>
  `${base(worker)}/file-metadata/?path=${encodeURIComponent(path)}`;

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

async function patchWorkspace(worker: string, patch: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/workerRuntime', {
    body: { workers: { [worker]: { workspace: patch } } },
  });
  expect(reply.status).toBe(200);
}

async function controllerDown(): Promise<void> {
  await admin.post('/__mock/deployment', {
    body: { controllerHealthy: false },
  });
}

function denied(level: number, action: string): unknown {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "${action}" 操作`,
    action,
    resourceType: 'worker',
    resourceName: 'alpha-lead',
  };
}

describe('目录树', () => {
  it('根：目录在前、码元序、敏感项不出现', async () => {
    const reply = await viewer.get(tree('alpha-lead'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toContain('application/json');
    expect(at(reply.body, 'directory')).toBe('workspace');
    expect(at(reply.body, 'has_more')).toBe(false);
    expect(at(reply.body, 'next_cursor')).toBeNull();
    expect(
      list(reply.body, 'entries').map(
        (entry) => `${text(entry, 'kind')}:${text(entry, 'path')}`,
      ),
    ).toEqual([
      'directory:digest',
      'directory:memory',
      'file:MEMORY.md',
      'file:agent.json',
      'file:notes.txt',
    ]);
    expect(at(reply.body, 'entries', 0)).toEqual({
      kind: 'directory',
      name: 'digest',
      path: 'digest',
      size: null,
      modified_at: '2026-01-14T08:00:00.000Z',
      preview_kind: '',
    });
    expect(at(reply.body, 'entries', 2)).toEqual({
      kind: 'file',
      name: 'MEMORY.md',
      path: 'MEMORY.md',
      size: Buffer.byteLength(
        '# 总索引\n- memory/a.md 登录页约定\n- memory/b.md 发布流程\n',
      ),
      modified_at: '2026-01-14T08:00:00.000Z',
      preview_kind: 'markdown',
    });
    expect(at(reply.body, 'entries', 3, 'preview_kind')).toBe('binary');
    expect(at(reply.body, 'entries', 4, 'preview_kind')).toBe('text');
  });

  it('子目录：memory 下两篇；首尾斜杠会被裁掉', async () => {
    const reply = await admin.get(tree('alpha-lead', '/memory/'));
    expect(at(reply.body, 'directory')).toBe('memory');
    expect(
      list(reply.body, 'entries').map((entry) => text(entry, 'path')),
    ).toEqual(['memory/a.md', 'memory/b.md']);
  });

  it('只允许展开 memory/** 与 digest/**；不存在的目录 404', async () => {
    const other = await admin.get(tree('alpha-lead', 'credentials'));
    expect(other.status).toBe(400);
    expect(other.body).toEqual({ error: '仅 memory/** 与 digest/** 支持展开' });
    const missing = await admin.get(tree('alpha-lead', 'memory/none'));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: '路径不存在：memory/none' });
  });

  it('任何 runtime 都有工作区：openclaw 的种子与其它 Worker 的缺省', async () => {
    const coder = await admin.get(tree('coder'));
    expect(
      list(coder.body, 'entries').map((entry) => text(entry, 'path')),
    ).toEqual(['MEMORY.md']);
    expect(
      text(await bodyOf(admin.get(content('coder', 'MEMORY.md'))), 'content'),
    ).toBe('# QA 记忆\n');
    expect(
      text(await bodyOf(admin.get(content('tester', 'MEMORY.md'))), 'content'),
    ).toBe('# MEMORY\n');
  });
});

describe('读文件', () => {
  it('file-content：utf8 全文，etag 恒为空串', async () => {
    const reply = await viewer.get(content('alpha-lead', 'memory/a.md'));
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      content: '# 登录页约定\n表单校验统一用 zod。\n',
      encoding: 'utf8',
      eof: true,
      etag: '',
      limit: 0,
      next_offset: 0,
      offset: 0,
    });
  });

  it('file-metadata：大小按字节、时间到秒', async () => {
    const reply = await viewer.get(metadata('alpha-lead', 'notes.txt'));
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      etag: '',
      modified_at: '2026-01-15T02:00:00.000Z',
      path: 'notes.txt',
      preview_kind: 'text',
      size: Buffer.byteLength('todo: 清理旧的校验工具函数\n'),
    });
  });

  it('raw=1：原始字节下载，文件名里的特殊字符换成下划线', async () => {
    await admin.put(content('alpha-lead', 'memory/设计 稿#2.md'), {
      body: { content: '内容\n' },
    });
    const reply = await admin.get(
      content('alpha-lead', 'memory/设计 稿#2.md', '&raw=1'),
    );
    expect(reply.status).toBe(200);
    expect(reply.text).toBe('内容\n');
    expect(reply.headers.get('content-type')).toBe('application/octet-stream');
    expect(reply.headers.get('cache-control')).toBe('no-store');
    expect(reply.headers.get('content-disposition')).toBe(
      `attachment; filename="${encodeURIComponent('设计_稿_2.md')}"`,
    );
  });

  it('路径校验、敏感文件、不存在、超过 1MB', async () => {
    const check = async (path: string): Promise<unknown> => {
      const reply = await admin.get(content('alpha-lead', path));
      return [reply.status, reply.body];
    };
    expect(await check('')).toEqual([400, { error: '非法路径' }]);
    expect(await check('../etc/passwd')).toEqual([400, { error: '非法路径' }]);
    expect(await check('/abs.md')).toEqual([400, { error: '非法路径' }]);
    expect(await check('output/x.md')).toEqual([
      400,
      { error: '仅 memory/** 与 digest/** 支持展开/读取' },
    ]);
    expect(await check('credentials')).toEqual([
      400,
      { error: '敏感文件不可读取' },
    ]);
    expect(await check('memory/worker.token')).toEqual([
      400,
      { error: '敏感文件不可读取' },
    ]);
    expect(await check('memory/none.md')).toEqual([
      404,
      { error: '文件不存在：memory/none.md' },
    ]);
    expect(
      await bodyOf(admin.get(metadata('alpha-lead', 'memory/none.md'))),
    ).toEqual({ error: '文件不存在：memory/none.md' });

    await patchWorkspace('alpha-lead', {
      files: {
        'memory/big.md': {
          content: 'x'.repeat(1024 * 1024 + 60_000),
          etag: '',
          modifiedMs: 0,
        },
      },
    });
    const big = await admin.get(content('alpha-lead', 'memory/big.md'));
    expect(big.status).toBe(502);
    expect(big.body).toEqual({ error: '文件超出 1MB 预览上限（1.1MB）' });
  });

  it('顺序：名称 → 子路径 → 等级门 → Docker 代理', async () => {
    const badName = await admin.get(
      '/api/agentteams/workers/bad%20name/workspace-files/tree/',
    );
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({ error: '非法 Worker 名' });

    const sub = await admin.get(`${base('alpha-lead')}/search/`);
    expect(sub.status).toBe(400);
    expect(sub.body).toEqual({ error: '不支持的子路径：search' });

    const ghost = await admin.get(tree('ghost'));
    expect(ghost.status).toBe(404);
    expect(ghost.body).toEqual({
      error: '容器 agentteams-worker-ghost 不存在',
    });

    await patchWorkspace('alpha-lead', { state: 'starting' });
    const starting = await admin.get(tree('alpha-lead'));
    expect(starting.status).toBe(404);
    expect(starting.body).toEqual({
      error:
        '未找到工作区目录（容器 agentteams-worker-alpha-lead 可能仍在启动中）',
    });
    await patchWorkspace('alpha-lead', { state: 'missing' });
    expect(await bodyOf(admin.get(tree('alpha-lead')))).toEqual({
      error: '容器 agentteams-worker-alpha-lead 不存在',
    });

    await controllerDown();
    const down = await admin.get(tree('alpha-lead'));
    expect(down.status).toBe(502);
    expect(down.body).toEqual({ error: 'Docker 代理请求失败：fetch failed' });
  });
});

describe('写文件', () => {
  it('保存 → etag 递增 → 读回新内容 / 新大小 / 新时间；新文件出现在目录树', async () => {
    const first = await admin.put(content('alpha-lead', 'memory/a.md'), {
      body: { content: '# 改过了\n中文内容\n' },
    });
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toContain('application/json');
    expect(first.body).toEqual({
      etag: 'e1',
      path: 'memory/a.md',
      size: Buffer.byteLength('# 改过了\n中文内容\n'),
    });
    expect(
      text(
        await bodyOf(viewer.get(content('alpha-lead', 'memory/a.md'))),
        'content',
      ),
    ).toBe('# 改过了\n中文内容\n');
    expect(
      await bodyOf(viewer.get(metadata('alpha-lead', 'memory/a.md'))),
    ).toEqual({
      etag: '',
      modified_at: '2026-01-15T08:00:00.000Z',
      path: 'memory/a.md',
      preview_kind: 'markdown',
      size: Buffer.byteLength('# 改过了\n中文内容\n'),
    });

    const created = await admin.put(content('alpha-lead', 'memory/new.md'), {
      body: { content: '' },
    });
    expect(created.body).toEqual({
      etag: 'e2',
      path: 'memory/new.md',
      size: 0,
    });
    const listed = await admin.get(tree('alpha-lead', 'memory'));
    expect(
      list(listed.body, 'entries').map((entry) => text(entry, 'path')),
    ).toEqual(['memory/a.md', 'memory/b.md', 'memory/new.md']);
  });

  it('if-Match：带当前 etag 通过，带旧值 409，给新文件带 If-Match 400', async () => {
    const path = content('alpha-lead', 'memory/b.md');
    const seeded = await admin.put(path, {
      body: { content: 'v1' },
      headers: { 'if-match': 'e0' },
    });
    expect(seeded.status).toBe(200);
    expect(text(seeded.body, 'etag')).toBe('e1');

    const stale = await admin.put(path, {
      body: { content: 'v2' },
      headers: { 'if-match': 'e0' },
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual({
      message: 'etag mismatch: file changed since read',
    });
    expect(text(await bodyOf(admin.get(path)), 'content')).toBe('v1');

    const fresh = await admin.put(path, {
      body: { content: 'v2' },
      headers: { 'if-match': 'e1' },
    });
    expect(fresh.status).toBe(200);
    expect(text(fresh.body, 'etag')).toBe('e2');
    // 不带 If-Match：BFF 先读一次再写，不会冲突。
    expect(await statusOf(admin.put(path, { body: { content: 'v3' } }))).toBe(
      200,
    );

    const creating = await admin.put(content('alpha-lead', 'memory/c.md'), {
      body: { content: 'x' },
      headers: { 'if-match': 'e1' },
    });
    expect(creating.status).toBe(400);
    expect(creating.body).toEqual({
      message: 'If-Match must not be set when creating a file',
    });
  });

  it('等级门：L1 / L2 被拒且内容不变；读对所有等级开放', async () => {
    const path = content('alpha-lead', 'memory/a.md');
    const byViewer = await viewer.put(path, { body: { content: 'x' } });
    expect(byViewer.status).toBe(403);
    expect(byViewer.body).toEqual(denied(1, 'update'));
    const byOperator = await operator.put(path, { body: { content: 'x' } });
    expect(byOperator.status).toBe(403);
    expect(byOperator.body).toEqual(denied(2, 'update'));
    expect(text(await bodyOf(operator.get(path)), 'content')).toBe(
      '# 登录页约定\n表单校验统一用 zod。\n',
    );
  });

  it('顺序：名称 → 子路径 → 路径 → 等级门 → body → 大小', async () => {
    const badName = await viewer.put(
      '/api/agentteams/workers/bad%20name/workspace-files/file-content/?path=a.md',
      { body: { content: '' } },
    );
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({ error: '非法 Worker 名' });

    const sub = await viewer.put(`${base('alpha-lead')}/tree/?path=a.md`, {
      body: { content: '' },
    });
    expect(sub.status).toBe(400);
    expect(sub.body).toEqual({ error: '仅 file-content 支持写入' });

    const badPath = await viewer.put(content('alpha-lead', '../x.md'), {
      body: { content: '' },
    });
    expect(badPath.status).toBe(400);
    expect(badPath.body).toEqual({ error: '非法路径' });
    expect(
      await bodyOf(
        viewer.put(`${base('alpha-lead')}/file-content/`, {
          body: { content: '' },
        }),
      ),
    ).toEqual({ error: '非法路径' });

    const body = await admin.put(content('alpha-lead', 'memory/a.md'), {
      body: { content: 42 },
    });
    expect(body.status).toBe(400);
    expect(body.body).toEqual({ error: '请求体须为 {"content": string}' });
    expect(
      await bodyOf(admin.put(content('alpha-lead', 'memory/a.md'))),
    ).toEqual({ error: '请求体须为 {"content": string}' });

    const big = await admin.put(content('alpha-lead', 'memory/a.md'), {
      body: { content: 'x'.repeat(1024 * 1024 + 1) },
    });
    expect(big.status).toBe(400);
    expect(big.body).toEqual({ error: '内容超出 1MB 写入上限' });
    const limit = await admin.put(content('alpha-lead', 'memory/a.md'), {
      body: { content: 'x'.repeat(1024 * 1024) },
    });
    expect(limit.status).toBe(200);
    expect(at(limit.body, 'size')).toBe(1024 * 1024);
  });

  it('controller 侧的失败：不可达、无此 Worker、旧版无写端点、未运行、敏感路径、冲突开关', async () => {
    const put = async (worker: string, path: string): Promise<unknown> => {
      const reply = await admin.put(content(worker, path), {
        body: { content: 'x' },
      });
      return [reply.status, reply.body];
    };
    expect(await put('ghost', 'a.md')).toEqual([
      404,
      { message: 'worker not found' },
    ]);
    expect(await put('alpha-lead', 'credentials/x.json')).toEqual([
      403,
      { message: 'path is not writable: credentials/x.json' },
    ]);

    await patchWorkspace('alpha-lead', { writeMode: 'conflict' });
    expect(await put('alpha-lead', 'memory/a.md')).toEqual([
      409,
      { message: 'etag mismatch: file changed since read' },
    ]);
    await patchWorkspace('alpha-lead', { writeMode: 'unsupported' });
    expect(await put('alpha-lead', 'memory/a.md')).toEqual([
      404,
      { message: 'Not Found' },
    ]);
    await patchWorkspace('alpha-lead', { writeMode: 'ok', state: 'starting' });
    expect(await put('alpha-lead', 'memory/a.md')).toEqual([
      503,
      { message: 'worker is not running' },
    ]);

    await controllerDown();
    expect(await put('coder', 'MEMORY.md')).toEqual([
      502,
      { error: 'fetch failed' },
    ]);
  });

  it('写文件不记代理审计（源不经 proxyToAgentTeams）', async () => {
    await admin.put(content('alpha-lead', 'memory/a.md'), {
      body: { content: 'x' },
    });
    expect(
      mock.ctx.state.governance.audit.events.filter(
        (event) => !event.id.startsWith('audit-seed-'),
      ),
    ).toEqual([]);
  });
});
