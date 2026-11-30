import type { MockContext } from '../../../context';
import type {
  WorkspaceFile,
  WorkspaceRecord,
} from '../../../state/slices/worker-runtime/types';
import type { Ctx, JsonObject } from '../../../types';

import { Buffer } from 'node:buffer';

import { binary, json, param, readJson } from '../../../http/respond';
import { findWorker } from '../../../state/resource-lookup';
import {
  ensureWorker,
  isOffline,
} from '../../../state/slices/worker-runtime/store';
import { isRecord } from '../../../types';
import {
  fail,
  invalidWorkerName,
  isSensitiveFileName,
  isValidNameSegment,
  rawQuery,
  WORKER,
  workerNotFound,
} from './shared';

/**
 * 盘点 03 §5.6：容器内工作区（`workspace-files/[sub]/handlers.ts`）。
 *
 * 读走 Docker 代理（BFF 自己拼应答，`etag` 恒为空串），写走 Controller 的
 * `PUT /api/v1/workers/{name}/workspace-files/file-content`（状态码与 body 原样回传）。
 * 两条路都不看 runtime：任何 Worker 都有工作区。
 */

const MAX_FILE_BYTES = 1024 * 1024;
const READ_SUBS = new Set(['file-content', 'file-metadata', 'tree']);
const UNSAFE_DOWNLOAD_CHAR = /[^\w.\-一-龥]/g;

/** 源 `iso(sec)`：tar 头里的 mtime 只到秒。 */
function iso(modifiedMs: number): string {
  const seconds = Math.floor(modifiedMs / 1000);
  return seconds > 0 ? new Date(seconds * 1000).toISOString() : '';
}

function previewKindOf(name: string): string {
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  if (extension === 'md' || extension === 'markdown') return 'markdown';
  if (extension === 'txt' || extension === 'log') return 'text';
  return 'binary';
}

function byteLength(content: string): number {
  return Buffer.byteLength(content, 'utf8');
}

function fileAt(
  workspace: WorkspaceRecord,
  path: string,
): undefined | WorkspaceFile {
  return Object.hasOwn(workspace.files, path)
    ? workspace.files[path]
    : undefined;
}

/** Docker 代理这一段：Controller 不可达 → 502；容器不存在 / 工作区还没出现 → 404。 */
function resolveWorkspace(
  ctx: MockContext,
  c: Ctx,
  name: string,
): Response | WorkspaceRecord {
  if (!ctx.state.system.controller.healthy) {
    return fail(c, 'Docker 代理请求失败：fetch failed', 502);
  }
  const container = `agentteams-worker-${name}`;
  const worker = findWorker(ctx.state, name);
  if (!worker) return fail(c, `容器 ${container} 不存在`, 404);
  const { workspace } = ensureWorker(ctx.state, worker);
  if (workspace.state === 'missing') {
    return fail(c, `容器 ${container} 不存在`, 404);
  }
  if (workspace.state === 'starting') {
    return fail(c, `未找到工作区目录（容器 ${container} 可能仍在启动中）`, 404);
  }
  return workspace;
}

interface TreeEntry {
  directory: boolean;
  modifiedMs: number;
  name: string;
  size: number;
}

/** `dir` 的直接子级；`dir` 既不是根也没有任何后代 → undefined（路径不存在）。 */
function childrenOf(
  workspace: WorkspaceRecord,
  dir: string,
): TreeEntry[] | undefined {
  const prefix = dir ? `${dir}/` : '';
  const found = new Map<string, TreeEntry>();
  for (const [path, file] of Object.entries(workspace.files)) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length);
    const slash = rest.indexOf('/');
    if (slash === -1) {
      found.set(rest, {
        name: rest,
        directory: false,
        size: byteLength(file.content),
        modifiedMs: file.modifiedMs,
      });
      continue;
    }
    const name = rest.slice(0, slash);
    const previous = found.get(name);
    found.set(name, {
      name,
      directory: true,
      size: 0,
      // 目录的修改时间取其下最新的文件。
      modifiedMs: Math.max(previous?.modifiedMs ?? 0, file.modifiedMs),
    });
  }
  if (dir !== '' && found.size === 0) return undefined;
  // 目录在前；同类按码元序（源明确不用 localeCompare）。
  return [...found.values()].toSorted((a, b) => {
    if (a.directory !== b.directory) return a.directory ? -1 : 1;
    if (a.name === b.name) return 0;
    return a.name < b.name ? -1 : 1;
  });
}

function tree(c: Ctx, workspace: WorkspaceRecord): Response {
  const dir = rawQuery(c, 'path').replaceAll(/^\/+|\/+$/g, '');
  const allowed =
    dir === '' ||
    dir === 'memory' ||
    dir === 'digest' ||
    dir.startsWith('memory/') ||
    dir.startsWith('digest/');
  if (!allowed) return fail(c, '仅 memory/** 与 digest/** 支持展开', 400);
  const children = childrenOf(workspace, dir);
  if (!children) return fail(c, `路径不存在：${dir || '(工作区根)'}`, 404);
  const entries: JsonObject[] = [];
  for (const entry of children) {
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    if (isSensitiveFileName(entry.name, path)) continue;
    entries.push({
      kind: entry.directory ? 'directory' : 'file',
      name: entry.name,
      path,
      size: entry.directory ? null : entry.size,
      modified_at: iso(entry.modifiedMs),
      preview_kind: entry.directory ? '' : previewKindOf(entry.name),
    });
  }
  return json(c, {
    directory: dir || 'workspace',
    entries,
    has_more: false,
    next_cursor: null,
  });
}

/** 源 `validateKbPath`：顶层单文件，或 memory/**、digest/** 下的文件。 */
function validateKbPath(path: string): string | undefined {
  if (!path || path.includes('..') || path.startsWith('/')) return '非法路径';
  const [top] = path.split('/');
  if (path.includes('/') && top !== 'memory' && top !== 'digest') {
    return '仅 memory/** 与 digest/** 支持展开/读取';
  }
  return undefined;
}

function readFile(c: Ctx, workspace: WorkspaceRecord, sub: string): Response {
  const path = rawQuery(c, 'path');
  const invalid = validateKbPath(path);
  if (invalid) return fail(c, invalid, 400);
  const base = path.split('/').pop() ?? path;
  if (isSensitiveFileName(base, path)) {
    return fail(c, '敏感文件不可读取', 400);
  }
  const file = fileAt(workspace, path);
  if (!file) return fail(c, `文件不存在：${path}`, 404);
  const bytes = new Uint8Array(Buffer.from(file.content, 'utf8'));
  if (bytes.byteLength > MAX_FILE_BYTES) {
    const megabytes = (bytes.byteLength / 1024 / 1024).toFixed(1);
    return fail(c, `文件超出 1MB 预览上限（${megabytes}MB）`, 502);
  }
  if (sub === 'file-metadata') {
    return json(c, {
      etag: '',
      modified_at: iso(file.modifiedMs),
      path,
      preview_kind: previewKindOf(base),
      size: bytes.byteLength,
    });
  }
  if (rawQuery(c, 'raw') === '1') {
    const safeName = base.replaceAll(UNSAFE_DOWNLOAD_CHAR, '_');
    return binary(c, bytes, {
      'content-type': 'application/octet-stream',
      'content-disposition': `attachment; filename="${encodeURIComponent(safeName)}"`,
      'cache-control': 'no-store',
    });
  }
  return json(c, {
    content: file.content,
    encoding: 'utf8',
    eof: true,
    etag: '',
    limit: 0,
    next_offset: 0,
    offset: 0,
  });
}

function handleGet(ctx: MockContext, c: Ctx, sub: string): Response {
  const name = param(c, 'name');
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  if (!READ_SUBS.has(sub)) return fail(c, `不支持的子路径：${sub}`, 400);
  const denied = ctx.rbac.serverSide(c, 'view', 'worker', name);
  if (denied) return denied;
  const workspace = resolveWorkspace(ctx, c, name);
  if (workspace instanceof Response) return workspace;
  return sub === 'tree' ? tree(c, workspace) : readFile(c, workspace, sub);
}

/** Controller 给每个文件的 ETag；种子文件（从没被写过）是 `e0`。 */
function currentEtag(file: WorkspaceFile): string {
  return file.etag || 'e0';
}

/** Controller 的写端点（mock 自拟的错误体统一用 `{ message }`）。 */
function controllerWrite(
  ctx: MockContext,
  c: Ctx,
  path: string,
  content: string,
): Response {
  const worker = findWorker(ctx.state, param(c, 'name'));
  if (!worker) return workerNotFound(c);
  const { workspace } = ensureWorker(ctx.state, worker);
  if (workspace.writeMode === 'unsupported') {
    // 旧 Controller 没有写端点：面板据此降级成只读。
    return json(c, { message: 'Not Found' }, 404);
  }
  // 写入走 Controller → Worker 容器：容器没在跑（主表 phase，或 `offline` 覆盖项）就写不进去。
  // 读取走 Docker 归档，停着的容器也能读，所以读路径不看 phase。
  if (workspace.state !== 'ready' || isOffline(ctx.state, worker.name)) {
    return json(c, { message: 'worker is not running' }, 503);
  }
  const base = path.split('/').pop() ?? path;
  if (isSensitiveFileName(base, path)) {
    return json(c, { message: `path is not writable: ${path}` }, 403);
  }
  const existing = fileAt(workspace, path);
  // 客户端不带 If-Match 时 BFF 会先读一次拿当前 ETag，所以只有显式带了旧值才会冲突。
  const ifMatch = c.req.header('if-match') ?? '';
  if (ifMatch !== '' && !existing) {
    return json(
      c,
      { message: 'If-Match must not be set when creating a file' },
      400,
    );
  }
  const stale = ifMatch !== '' && existing && ifMatch !== currentEtag(existing);
  if (workspace.writeMode === 'conflict' || stale) {
    return json(c, { message: 'etag mismatch: file changed since read' }, 409);
  }
  workspace.etagSeq += 1;
  const etag = `e${workspace.etagSeq}`;
  workspace.files[path] = { content, etag, modifiedMs: ctx.clock.now() };
  return json(c, { etag, path, size: byteLength(content) });
}

async function handlePut(
  ctx: MockContext,
  c: Ctx,
  sub: string,
): Promise<Response> {
  const name = param(c, 'name');
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  if (sub !== 'file-content') return fail(c, '仅 file-content 支持写入', 400);
  const path = rawQuery(c, 'path');
  if (!path || path.includes('..') || path.startsWith('/')) {
    return fail(c, '非法路径', 400);
  }
  const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
  if (denied) return denied;

  const body = await readJson(c);
  const content = isRecord(body) ? body.content : undefined;
  if (typeof content !== 'string') {
    return fail(c, '请求体须为 {"content": string}', 400);
  }
  if (content.length > MAX_FILE_BYTES) {
    return fail(c, '内容超出 1MB 写入上限', 400);
  }
  // 源在这里直接 fetch Controller：不可达时进 catch → 502 `{ error: <异常消息> }`。
  if (!ctx.state.system.controller.healthy) return fail(c, 'fetch failed', 502);
  return controllerWrite(ctx, c, path, content);
}

export function registerWorkspaceFiles(ctx: MockContext): void {
  const base = `${WORKER}/workspace-files`;
  ctx.api.get(`${base}/tree`, (c) => handleGet(ctx, c, 'tree'), {
    name: 'workerRuntime.workspaceFiles.tree',
  });
  ctx.api.get(
    `${base}/file-content`,
    (c) => handleGet(ctx, c, 'file-content'),
    { name: 'workerRuntime.workspaceFiles.content' },
  );
  ctx.api.get(
    `${base}/file-metadata`,
    (c) => handleGet(ctx, c, 'file-metadata'),
    { name: 'workerRuntime.workspaceFiles.metadata' },
  );
  ctx.api.put(
    `${base}/file-content`,
    (c) => handlePut(ctx, c, 'file-content'),
    { name: 'workerRuntime.workspaceFiles.write' },
  );
  // 其它子路径：按源回 400。
  ctx.api.get(`${base}/:sub`, (c) => handleGet(ctx, c, param(c, 'sub')), {
    name: 'workerRuntime.workspaceFiles.unsupportedGet',
  });
  ctx.api.put(`${base}/:sub`, (c) => handlePut(ctx, c, param(c, 'sub')), {
    name: 'workerRuntime.workspaceFiles.unsupportedPut',
  });
}
