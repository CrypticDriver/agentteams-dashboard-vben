import type { MockContext } from '../../../context';
import type { ObjectEntry } from '../../../state/slices/worker-runtime/store';
import type { StoredObject } from '../../../state/slices/worker-runtime/types';
import type { Ctx } from '../../../types';

import { binary, json, param } from '../../../http/respond';
import {
  getObject,
  listKeys,
  listLevel,
  minioConfigured,
  objectBytes,
  putObject,
} from '../../../state/slices/worker-runtime/store';
import {
  fail,
  invalidTeamName,
  invalidWorkerName,
  isSensitiveFileName,
  isSensitiveObjectKey,
  isValidNameSegment,
  minioMissing,
  rawQuery,
  TEAM,
  WORKER,
} from './shared';

/**
 * 盘点 03 §5.7 / §6：Worker 与 Team 的 MinIO 文件区（列表 / 下载 / 上传）。
 *
 * 六条路由都是 BFF 直连 MinIO，不经 Controller：不查 Worker / Team 是否存在
 * （不存在就是空目录），Controller 不可达也不影响；没有审计。
 */

const AGENTS = 'agents/';
const UNSAFE_FILE_CHAR = /[<>:"/\\|?*]/g;
const OCTET_STREAM = 'application/octet-stream';

function download(c: Ctx, key: string, object: StoredObject): Response {
  const bytes = objectBytes(object);
  const fileName = key.split('/').pop() || key;
  return binary(c, bytes, {
    'content-type': object.contentType || OCTET_STREAM,
    'content-length': String(bytes.byteLength),
    'content-disposition': `attachment; filename="${encodeURIComponent(fileName)}"`,
  });
}

type FormFile = { error: Response } | { file: File };

/** 取 multipart 里的 `file` 字段；解析失败时的应答与源的 catch 分支同形。 */
async function readUpload(c: Ctx): Promise<FormFile> {
  let entry: File | null | string;
  try {
    const form = await c.req.formData();
    entry = form.get('file');
  } catch (error) {
    const message = error instanceof Error ? error.message : '未知错误';
    return { error: fail(c, `文件上传失败: ${message}`, 502) };
  }
  if (!entry) return { error: fail(c, '请选择要上传的文件', 400) };
  if (typeof entry === 'string') {
    // 源把它当 File 用：`file.name.replace` 抛 TypeError 后进 catch。
    return {
      error: fail(
        c,
        "文件上传失败: Cannot read properties of undefined (reading 'replace')",
        502,
      ),
    };
  }
  c.set('logBody', { file: entry.name, size: entry.size });
  return { file: entry };
}

async function store(
  ctx: MockContext,
  c: Ctx,
  key: string,
  file: File,
): Promise<Response> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  putObject(ctx.state, key, bytes, file.type || OCTET_STREAM, ctx.clock.now());
  return json(c, { success: true, key, size: file.size, name: file.name });
}

// ---------------------------------------------------------------------------
// Worker：`{name}/…`，没有时回落到 `agents/{name}/…`
// ---------------------------------------------------------------------------

/** 源 `filterSensitive`：`{name}/` 下的敏感条目不进列表。 */
function filterSensitive(name: string, objects: ObjectEntry[]): ObjectEntry[] {
  const prefix = `${name}/`;
  return objects.filter((entry) => {
    if (!entry.key.startsWith(prefix)) return true;
    const rel = entry.key.slice(prefix.length);
    return !isSensitiveFileName(rel.split('/').pop() || '', rel);
  });
}

/** 源 `stripAgentsPrefix`：去掉 `agents/`，只留 `{name}/` 下的非敏感条目。 */
function stripAgentsPrefix(
  name: string,
  objects: ObjectEntry[],
): ObjectEntry[] {
  const prefix = `${name}/`;
  return objects
    .map((entry) =>
      entry.key.startsWith(AGENTS)
        ? { ...entry, key: entry.key.slice(AGENTS.length) }
        : entry,
    )
    .filter((entry) => entry.key === prefix || entry.key.startsWith(prefix))
    .filter((entry) => {
      const rel = entry.key.slice(prefix.length);
      return !isSensitiveFileName(rel.split('/').pop() || '', rel);
    });
}

function listWorkerFiles(ctx: MockContext, c: Ctx): Response {
  const name = param(c, 'name');
  const subPrefix = rawQuery(c, 'prefix');
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  const denied = ctx.rbac.serverSide(c, 'view', 'worker', name);
  if (denied) return denied;
  if (!minioConfigured(ctx.state)) return minioMissing(c);

  const root = `${name}/`;
  const resolved = subPrefix.startsWith(root)
    ? subPrefix
    : `${root}${subPrefix}`;
  const direct = listLevel(ctx.state, resolved);
  if (direct.length > 0) {
    return json(c, {
      objects: filterSensitive(name, direct),
      prefix: subPrefix,
    });
  }
  const fallback = listLevel(ctx.state, `${AGENTS}${resolved}`);
  return json(c, {
    objects: stripAgentsPrefix(name, fallback),
    prefix: subPrefix,
  });
}

function downloadWorkerFile(ctx: MockContext, c: Ctx): Response {
  const name = param(c, 'name');
  const rawKey = rawQuery(c, 'key');
  const key = rawKey.startsWith(AGENTS) ? rawKey.slice(AGENTS.length) : rawKey;
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  const denied = ctx.rbac.serverSide(c, 'view', 'worker', name);
  if (denied) return denied;

  const root = `${name}/`;
  const rel = key.startsWith(root) ? key.slice(root.length) : '';
  // 敏感文件统一 404，不暴露存在性（先于 MinIO 与前缀检查）。
  if (isSensitiveFileName(rel.split('/').pop() || '', rel)) {
    return fail(c, '文件不存在', 404);
  }
  if (!minioConfigured(ctx.state)) return minioMissing(c);
  if (!key.startsWith(root)) return fail(c, '非法 Worker 文件路径', 400);

  const object =
    getObject(ctx.state, key) ?? getObject(ctx.state, `${AGENTS}${key}`);
  if (!object) return fail(c, '文件不存在', 404);
  return download(c, key, object);
}

async function uploadWorkerFile(ctx: MockContext, c: Ctx): Promise<Response> {
  const name = param(c, 'name');
  const subdir = rawQuery(c, 'prefix');
  // 源的顺序：等级门在名称校验之前。
  const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
  if (denied) return denied;
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  if (!minioConfigured(ctx.state)) return minioMissing(c);

  const upload = await readUpload(c);
  if ('error' in upload) return upload.error;
  const { file } = upload;

  const directRoot = `${name}/`;
  const agentsRoot = `${AGENTS}${directRoot}`;
  const hasDirect = listKeys(ctx.state, directRoot).length > 0;
  const rootPrefix = hasDirect ? directRoot : agentsRoot;
  const dirSuffix = subdir.startsWith(directRoot)
    ? subdir.slice(directRoot.length)
    : subdir;
  const safeFileName = file.name.replaceAll(UNSAFE_FILE_CHAR, '_');
  const key = `${rootPrefix}${dirSuffix}${safeFileName}`;

  const bare = key.startsWith(AGENTS) ? key.slice(AGENTS.length) : key;
  const rel = bare.startsWith(directRoot) ? bare.slice(directRoot.length) : '';
  if (isSensitiveFileName(safeFileName, rel)) {
    return fail(c, '禁止写入敏感文件路径', 403);
  }
  return store(ctx, c, key, file);
}

// ---------------------------------------------------------------------------
// Team：`teams/{name}/…`
// ---------------------------------------------------------------------------

function listTeamFiles(ctx: MockContext, c: Ctx): Response {
  const name = param(c, 'name');
  const subPrefix = rawQuery(c, 'prefix');
  if (!isValidNameSegment(name)) return invalidTeamName(c);
  const denied = ctx.rbac.serverSide(c, 'view', 'team', name);
  if (denied) return denied;
  if (!minioConfigured(ctx.state)) return minioMissing(c);

  const root = `teams/${name}/`;
  const base = subPrefix.startsWith(root) ? subPrefix : `${root}${subPrefix}`;
  const objects = listLevel(ctx.state, base).filter(
    (entry) => entry.key.startsWith(base) && !isSensitiveObjectKey(entry.key),
  );
  return json(c, { objects, prefix: subPrefix, root });
}

function downloadTeamFile(ctx: MockContext, c: Ctx): Response {
  const name = param(c, 'name');
  const key = rawQuery(c, 'key');
  if (!isValidNameSegment(name)) return invalidTeamName(c);
  const denied = ctx.rbac.serverSide(c, 'view', 'team', name);
  if (denied) return denied;
  if (!minioConfigured(ctx.state)) return minioMissing(c);
  if (!key.startsWith(`teams/${name}/`)) {
    return fail(c, '非法 Team 文件路径', 400);
  }
  if (isSensitiveObjectKey(key)) return fail(c, '文件不存在', 404);
  const object = getObject(ctx.state, key);
  if (!object) return fail(c, '文件不存在', 404);
  return download(c, key, object);
}

async function uploadTeamFile(ctx: MockContext, c: Ctx): Promise<Response> {
  const name = param(c, 'name');
  const subdir = rawQuery(c, 'prefix');
  if (!isValidNameSegment(name)) return invalidTeamName(c);
  const denied = ctx.rbac.serverSide(c, 'update', 'team', name);
  if (denied) return denied;
  if (!minioConfigured(ctx.state)) return minioMissing(c);

  const upload = await readUpload(c);
  if ('error' in upload) return upload.error;
  const { file } = upload;

  const root = `teams/${name}/`;
  const dirSuffix = subdir.startsWith(root)
    ? subdir.slice(root.length)
    : subdir;
  const safeFileName = file.name.replaceAll(UNSAFE_FILE_CHAR, '_');
  // 与源一致：Team 上传没有敏感路径检查。
  return store(ctx, c, `${root}${dirSuffix}${safeFileName}`, file);
}

export function registerObjectFiles(ctx: MockContext): void {
  ctx.api.get(`${WORKER}/files`, (c) => listWorkerFiles(ctx, c), {
    name: 'workerRuntime.files.list',
  });
  ctx.api.get(`${WORKER}/files/download`, (c) => downloadWorkerFile(ctx, c), {
    name: 'workerRuntime.files.download',
  });
  ctx.api.post(`${WORKER}/files/upload`, (c) => uploadWorkerFile(ctx, c), {
    name: 'workerRuntime.files.upload',
  });

  ctx.api.get(`${TEAM}/files`, (c) => listTeamFiles(ctx, c), {
    name: 'workerRuntime.teamFiles.list',
  });
  ctx.api.get(`${TEAM}/files/download`, (c) => downloadTeamFile(ctx, c), {
    name: 'workerRuntime.teamFiles.download',
  });
  ctx.api.post(`${TEAM}/files/upload`, (c) => uploadTeamFile(ctx, c), {
    name: 'workerRuntime.teamFiles.upload',
  });
}
