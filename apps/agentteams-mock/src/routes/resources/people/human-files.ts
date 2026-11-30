import type { MockContext } from '../../../context';
import type { FileArea, FileObject } from '../../../state/slices/people';
import type { Ctx, Identity } from '../../../types';

import { proxyAuditPath } from '../../../http/registrar';
import { json, param, query, readJson } from '../../../http/respond';
import {
  controllerTime,
  emptyFileArea,
  trashStamp,
} from '../../../state/slices/people';
import { bytesOfObject, toBase64 } from '../../../state/slices/people/bytes';
import { isRecord } from '../../../types';
import {
  contentDispositionOf,
  contentTypeOf,
  etagMatches,
  exceedsQuota,
  FILES_PREFIX,
  listDirectory,
  listRecursive,
  objectOfTrash,
  parseRange,
  pathsUnder,
  shapeConflict,
  trashView,
  usedBytes,
} from './file-store';
import { noContent, proxied, PROXY_HEADERS, STREAM_HEADERS } from './shared';

/**
 * 盘点 03 §7.2 / §7.3：Human 文件区、回收站、配额、同步。
 *
 * 源里这些路由全部是 Controller 透传，BFF 只做两件事：
 *   - `PUT` / `DELETE …/files/[...path]` 路径为空 → 400 `{message:'path is required'}`；
 *   - `PUT …/quota` 过 RBAC `update team`。
 * 其余（本人 / 管理员才能访问、ETag、软删、配额）是 Controller 的行为，错误体统一
 * `{code, message}`（客户端 `readError` 读 `code` 与 `message`）。
 */

const HUMANS_MARKER = '/api/agentteams/humans/';
const RECURSIVE_LIMIT = 1000;
/** 回收站 id 后缀的起点（4 位十六进制，从 `1001` 起）。 */
const TRASH_SUFFIX_BASE = 4096;

type HeaderMap = Readonly<Record<string, string>>;

/** 源各路由转发给 Controller 的查询串：去掉内部的 `controllerUrl`，其余原样。 */
function forwardedQuery(c: Ctx): string {
  const forwarded = new URLSearchParams();
  for (const [key, value] of new URL(c.req.url).searchParams.entries()) {
    if (key !== 'controllerUrl') forwarded.append(key, value);
  }
  const qs = forwarded.toString();
  return qs ? `?${qs}` : '';
}

function encodeRel(segments: readonly string[]): string {
  return segments.map((segment) => encodeURIComponent(segment)).join('/');
}

function fail(
  c: Ctx,
  status: number,
  code: string,
  message: string,
  headers: HeaderMap = PROXY_HEADERS,
): Response {
  return json(c, { code, message }, status, { ...headers });
}

interface Opened {
  area: FileArea;
  identity: Identity;
  name: string;
}

export function registerHumanFiles(ctx: MockContext): void {
  const { api } = ctx;

  /**
   * 每个文件类接口的公共前置：Controller 可达 → Human 存在 → 本人或管理员 → 存储可用。
   * 通过返回文件区，否则返回要回给客户端的响应。
   */
  const open = (
    c: Ctx,
    options: { headers?: HeaderMap; storage?: boolean } = {},
  ): Opened | Response => {
    const headers = options.headers ?? PROXY_HEADERS;
    const down = ctx.controllerDown(c);
    if (down) return down;
    const people = ctx.state.people;
    const name = param(c, 'name');
    if (!people.humans[name]) {
      return fail(c, 404, 'not_found', `human ${name} not found`, headers);
    }
    const identity = ctx.identity(c);
    if (!identity || (identity.level !== 3 && identity.username !== name)) {
      return fail(c, 403, 'forbidden', 'forbidden', headers);
    }
    if (options.storage !== false && people.switches.storageUnavailable) {
      return fail(
        c,
        503,
        'storage_unavailable',
        'object storage is unavailable',
        headers,
      );
    }
    let area = people.fileAreas[name];
    if (!area) {
      area = emptyFileArea();
      people.fileAreas[name] = area;
    }
    return { area, identity, name };
  };

  /**
   * `files/` 之后的相对路径。hono 的路由匹配只做 `decodeURI`（`%2F`、`%23`、`%25` 不解），
   * 所以这里从原始 URL 自己切段、逐段 `decodeURIComponent`，与 Next 的 catch-all 参数一致；
   * 空段丢弃（源 `encodeRel`）。返回 undefined = 非法路径。
   */
  const relOf = (c: Ctx): string[] | undefined => {
    const pathname = new URL(c.req.url).pathname;
    const start = pathname.indexOf(HUMANS_MARKER);
    if (start === -1) return [];
    // [<name>, 'files', ...rest]
    const raw = pathname
      .slice(start + HUMANS_MARKER.length)
      .split('/')
      .slice(2);
    const segments: string[] = [];
    for (const item of raw) {
      if (item === '') continue;
      let decoded: string;
      try {
        decoded = decodeURIComponent(item);
      } catch {
        return undefined;
      }
      for (const part of decoded.split('/')) {
        if (part === '') continue;
        if (part === '.' || part === '..') return undefined;
        segments.push(part);
      }
    }
    return segments;
  };

  const listing = (c: Ctx, area: FileArea, dir: string): Response => {
    if (query(c, 'recursive') === '1') {
      const limit = Number.parseInt(query(c, 'limit') ?? '', 10);
      const size =
        Number.isFinite(limit) && limit > 0
          ? Math.min(limit, RECURSIVE_LIMIT)
          : RECURSIVE_LIMIT;
      return proxied(c, listRecursive(area, dir, size, query(c, 'cursor')));
    }
    const body = listDirectory(area, dir);
    if (!body) return fail(c, 404, 'not_found', 'path not found');
    return proxied(c, body);
  };

  const fileHeaders = (
    rel: string,
    object: FileObject,
    base: HeaderMap,
  ): Record<string, string> => ({
    'content-type': contentTypeOf(rel),
    'content-disposition': contentDispositionOf(rel),
    'content-length': String(object.size),
    etag: object.etag,
    'last-modified': new Date(object.updatedAt).toUTCString(),
    'accept-ranges': 'bytes',
    ...base,
  });

  /** 字节读（GET）与元信息（HEAD）：条件请求、Range。 */
  const readBytes = (c: Ctx, area: FileArea, rel: string): Response => {
    const head = c.req.method === 'HEAD';
    // 源：HEAD 走缓冲分支（三个防缓存头），GET 走流式分支（只有 cache-control）。
    const base = head ? PROXY_HEADERS : STREAM_HEADERS;
    const object = area.objects[rel];
    if (!object) return fail(c, 404, 'not_found', 'file not found', base);

    const ifMatch = c.req.header('if-match');
    if (ifMatch !== undefined && !etagMatches(ifMatch, object.etag)) {
      return fail(c, 412, 'precondition_failed', 'etag mismatch', base);
    }
    const ifNoneMatch = c.req.header('if-none-match');
    if (ifNoneMatch !== undefined && etagMatches(ifNoneMatch, object.etag)) {
      // 源对上游 304：透传头 + `cache-control: no-store`，没有 body。
      return c.body(null, 304, {
        etag: object.etag,
        'last-modified': new Date(object.updatedAt).toUTCString(),
        'cache-control': 'no-store',
      });
    }

    const headers = fileHeaders(rel, object, base);
    if (head) return c.body(null, 200, headers);

    const ifRange = c.req.header('if-range');
    const range =
      ifRange !== undefined && !etagMatches(ifRange, object.etag)
        ? ({ kind: 'full' } as const)
        : parseRange(c.req.header('range'), object.size);
    if (range.kind === 'unsatisfiable') {
      return json(
        c,
        { code: 'range_not_satisfiable', message: 'range not satisfiable' },
        416,
        { 'content-range': `bytes */${object.size}`, ...base },
      );
    }
    const bytes = bytesOfObject(object);
    if (range.kind === 'partial') {
      const part = bytes.subarray(range.start, range.end + 1);
      return c.body(new Uint8Array(part).buffer, 206, {
        ...headers,
        'content-length': String(part.byteLength),
        'content-range': `bytes ${range.start}-${range.end}/${object.size}`,
      });
    }
    return c.body(new Uint8Array(bytes).buffer, 200, headers);
  };

  // ------------------------------------------------------------------ files

  api.get(
    '/api/agentteams/humans/:name/files',
    (c) => {
      const opened = open(c);
      if (opened instanceof Response) return opened;
      return listing(c, opened.area, '');
    },
    { name: 'humans.files.root', audit: 'proxy' },
  );

  api.get(
    '/api/agentteams/humans/:name/files/:rest{.+}',
    (c) => {
      const head = c.req.method === 'HEAD';
      const search = new URL(c.req.url).searchParams;
      // 源：HEAD 不看 query；GET 带 list / presign=1 / recursive=1 时按 JSON 处理。
      const wantsJson =
        !head &&
        (search.has('list') ||
          search.get('presign') === '1' ||
          search.get('recursive') === '1');
      const headers = wantsJson || head ? PROXY_HEADERS : STREAM_HEADERS;
      const opened = open(c, { headers });
      if (opened instanceof Response) return opened;
      const segments = relOf(c);
      if (!segments) {
        return fail(c, 400, 'bad_request', 'malformed path', headers);
      }
      const rel = segments.join('/');
      if (!wantsJson) {
        // 尾斜杠被丢掉之后可能只剩根目录（`…/files/%2F`）：按根目录列表处理。
        return rel === ''
          ? listing(c, opened.area, '')
          : readBytes(c, opened.area, rel);
      }
      if (search.get('presign') === '1') {
        // 不实现预签名下载：客户端拿不到 url 就回落直下。
        return fail(c, 404, 'not_found', 'presign is not supported');
      }
      return listing(c, opened.area, rel);
    },
    { name: 'humans.files.read', audit: 'proxy' },
  );

  api.put(
    '/api/agentteams/humans/:name/files/:rest{.+}',
    async (c) => {
      const segments = relOf(c);
      // BFF 本地校验（不经代理，没有防缓存头）。
      if (segments?.length === 0) {
        proxyAuditPath(c, null);
        return json(c, { message: 'path is required' }, 400);
      }
      const opened = open(c);
      if (opened instanceof Response) return opened;
      if (!segments) return fail(c, 400, 'bad_request', 'malformed path');
      const { area } = opened;
      const rel = segments.join('/');
      const people = ctx.state.people;

      const bytes = new Uint8Array(await c.req.arrayBuffer());
      c.set('logBody', { bytes: bytes.byteLength });
      if (bytes.byteLength > people.switches.maxFileBytes) {
        return fail(
          c,
          413,
          'size_exceeded',
          `file exceeds the ${people.switches.maxFileBytes} bytes limit`,
        );
      }

      const existing = area.objects[rel];
      const ifMatch = c.req.header('if-match');
      if (
        ifMatch !== undefined &&
        (!existing || !etagMatches(ifMatch, existing.etag))
      ) {
        return fail(c, 412, 'precondition_failed', 'etag mismatch');
      }
      const ifNoneMatch = c.req.header('if-none-match');
      if (
        ifNoneMatch !== undefined &&
        existing &&
        etagMatches(ifNoneMatch, existing.etag)
      ) {
        return fail(c, 412, 'precondition_failed', 'file already exists');
      }
      const conflict = shapeConflict(area, rel);
      if (conflict) return fail(c, 409, 'conflict', conflict);
      if (exceedsQuota(area, rel, bytes.byteLength)) {
        return fail(c, 413, 'quota_exceeded', 'quota exceeded');
      }

      people.counters.etag += 1;
      const object: FileObject = {
        size: bytes.byteLength,
        etag: `"w${people.counters.etag}"`,
        updatedAt: controllerTime(ctx.clock.now()),
        content: toBase64(bytes),
      };
      area.objects[rel] = object;
      return proxied(c, {
        path: `${FILES_PREFIX}${rel}`,
        size: object.size,
        etag: object.etag,
      });
    },
    { name: 'humans.files.write', audit: 'proxy' },
  );

  api.post(
    '/api/agentteams/humans/:name/files/:rest{.+}',
    (c) => {
      const segments = relOf(c);
      const isCommit = segments?.at(-1) === 'commit';
      if (segments) {
        // 审计里的上游路径按源：commit 不带查询串，其余带转发的查询串（`?presign=1`）。
        const owner = encodeURIComponent(param(c, 'name'));
        const rel = encodeRel(isCommit ? segments.slice(0, -1) : segments);
        proxyAuditPath(
          c,
          isCommit
            ? `/api/v1/humans/${owner}/files/${rel}/commit`
            : `/api/v1/humans/${owner}/files${rel ? `/${rel}` : ''}${forwardedQuery(c)}`,
        );
      }
      const opened = open(c);
      if (opened instanceof Response) return opened;
      if (!segments) return fail(c, 400, 'bad_request', 'malformed path');
      // 预签名上传不实现：404 属于客户端 `presignUnavailable` 的回落集合 → 改走直传 PUT。
      if (isCommit) {
        return fail(c, 404, 'not_found', 'no pending upload for this path');
      }
      if (query(c, 'presign') === '1') {
        return fail(c, 404, 'not_found', 'presign is not supported');
      }
      return fail(c, 400, 'bad_request', 'unsupported file operation');
    },
    { name: 'humans.files.post', audit: 'proxy' },
  );

  api.delete(
    '/api/agentteams/humans/:name/files/:rest{.+}',
    (c) => {
      const segments = relOf(c);
      if (segments?.length === 0) {
        proxyAuditPath(c, null);
        return json(c, { message: 'path is required' }, 400);
      }
      const opened = open(c);
      if (opened instanceof Response) return opened;
      if (!segments) return fail(c, 400, 'bad_request', 'malformed path');
      const { area, identity } = opened;
      const rel = segments.join('/');
      // 精确对象，或把它当目录递归软删（每个对象一条回收站记录）。
      const targets = area.objects[rel] ? [rel] : pathsUnder(area, rel);
      if (targets.length === 0) {
        return fail(c, 404, 'not_found', 'file not found');
      }
      const people = ctx.state.people;
      const now = ctx.clock.now();
      const trashIds: string[] = [];
      for (const path of targets) {
        const object = area.objects[path];
        if (!object) continue;
        people.counters.trash += 1;
        const suffix = (TRASH_SUFFIX_BASE + people.counters.trash).toString(16);
        const id = `${trashStamp(now)}-${suffix}`;
        area.trash.push({
          ...object,
          id,
          path,
          deletedAt: controllerTime(now),
          caller: identity.username,
          role: identity.level === 3 ? 'admin' : 'human',
        });
        Reflect.deleteProperty(area.objects, path);
        trashIds.push(id);
      }
      return proxied(c, {
        trashId: trashIds[0] ?? '',
        ...(trashIds.length > 1 ? { trashIds } : {}),
      });
    },
    { name: 'humans.files.delete', audit: 'proxy' },
  );

  // ------------------------------------------------------------------ trash

  api.get(
    '/api/agentteams/humans/:name/trash',
    (c) => {
      const opened = open(c);
      if (opened instanceof Response) return opened;
      return proxied(c, {
        entries: opened.area.trash.map((record) => trashView(record)),
      });
    },
    { name: 'humans.trash.list', audit: 'proxy' },
  );

  api.delete(
    '/api/agentteams/humans/:name/trash/:id',
    (c) => {
      const opened = open(c);
      if (opened instanceof Response) return opened;
      // 彻底删除只有管理员能做（Controller 终裁）。
      if (opened.identity.level !== 3) {
        return fail(c, 403, 'forbidden', 'admin only');
      }
      const id = param(c, 'id');
      const index = opened.area.trash.findIndex((record) => record.id === id);
      if (index === -1) {
        return fail(c, 404, 'not_found', 'trash entry not found');
      }
      opened.area.trash.splice(index, 1);
      return noContent(c);
    },
    { name: 'humans.trash.purge', audit: 'proxy' },
  );

  api.post(
    '/api/agentteams/humans/:name/trash/:id/restore',
    (c) => {
      const id = param(c, 'id');
      // 源把查询串（`?overwrite=1`）一起转发，审计里的上游路径也带着它。
      proxyAuditPath(
        c,
        `/api/v1/humans/${encodeURIComponent(param(c, 'name'))}/trash/${encodeURIComponent(id)}/restore${forwardedQuery(c)}`,
      );
      const opened = open(c);
      if (opened instanceof Response) return opened;
      const { area } = opened;
      const index = area.trash.findIndex((record) => record.id === id);
      const record = area.trash[index];
      if (!record) return fail(c, 404, 'not_found', 'trash entry not found');
      if (area.objects[record.path] && query(c, 'overwrite') !== '1') {
        return fail(c, 409, 'conflict', 'target path already exists');
      }
      const conflict = shapeConflict(area, record.path);
      if (conflict) return fail(c, 409, 'conflict', conflict);
      if (exceedsQuota(area, record.path, record.size)) {
        return fail(c, 413, 'quota_exceeded', 'quota exceeded');
      }
      area.objects[record.path] = objectOfTrash(record);
      area.trash.splice(index, 1);
      return proxied(c, {
        path: `${FILES_PREFIX}${record.path}`,
        size: record.size,
        etag: record.etag,
      });
    },
    { name: 'humans.trash.restore', audit: 'proxy' },
  );

  // ------------------------------------------------------------------ quota

  api.get(
    '/api/agentteams/humans/:name/quota',
    (c) => {
      const opened = open(c);
      if (opened instanceof Response) return opened;
      const { area } = opened;
      return proxied(c, {
        usedBytes: usedBytes(area),
        quotaBytes: area.quotaBytes,
        ...(area.quotaFiles === undefined
          ? {}
          : { quotaFiles: area.quotaFiles }),
      });
    },
    { name: 'humans.quota.get', audit: 'proxy' },
  );

  api.put(
    '/api/agentteams/humans/:name/quota',
    async (c) => {
      const denied = ctx.rbac.serverSide(c, 'update', 'team', param(c, 'name'));
      if (denied) return denied;
      const opened = open(c);
      if (opened instanceof Response) return opened;
      const body = await readJson(c);
      if (!isRecord(body)) {
        return fail(c, 400, 'bad_request', 'invalid request body');
      }
      const valid = (value: unknown): value is null | number =>
        value === null ||
        (typeof value === 'number' && Number.isFinite(value) && value >= 0);
      for (const key of ['quotaBytes', 'quotaFiles'] as const) {
        if (key in body && !valid(body[key])) {
          return fail(
            c,
            400,
            'bad_request',
            `${key} must be null or a non-negative number`,
          );
        }
      }
      const { area } = opened;
      if (valid(body.quotaBytes)) {
        area.quotaBytes =
          body.quotaBytes === null ? null : Math.floor(body.quotaBytes);
      }
      if (valid(body.quotaFiles)) {
        area.quotaFiles =
          body.quotaFiles === null ? null : Math.floor(body.quotaFiles);
      }
      return noContent(c);
    },
    { name: 'humans.quota.set', audit: 'proxy' },
  );

  // ------------------------------------------------------------------- sync

  /** 没有同步记录时两个接口的回法（`switches.syncMissing`）。 */
  const syncMissing = (c: Ctx, endpoint: 'manifest' | 'status'): Response => {
    const mode = ctx.state.people.switches.syncMissing;
    if (mode === 'unsupported') {
      return fail(c, 405, 'method_not_allowed', 'method not allowed');
    }
    if (mode === 'zero' && endpoint === 'status') {
      return proxied(c, {
        entries: 0,
        tombstones: 0,
        generation: 0,
        updatedAt: '',
        updatedBy: '',
      });
    }
    return fail(c, 404, 'not_found', 'sync manifest not found');
  };

  api.get(
    '/api/agentteams/humans/:name/sync/status',
    (c) => {
      const opened = open(c, { storage: false });
      if (opened instanceof Response) return opened;
      const { sync } = opened.area;
      return sync ? proxied(c, sync.status) : syncMissing(c, 'status');
    },
    { name: 'humans.sync.status', audit: 'proxy' },
  );

  api.get(
    '/api/agentteams/humans/:name/sync/manifest',
    (c) => {
      const opened = open(c, { storage: false });
      if (opened instanceof Response) return opened;
      const { sync } = opened.area;
      return sync
        ? proxied(c, sync.manifest, 200, { etag: sync.etag })
        : syncMissing(c, 'manifest');
    },
    { name: 'humans.sync.manifest', audit: 'proxy' },
  );
}
