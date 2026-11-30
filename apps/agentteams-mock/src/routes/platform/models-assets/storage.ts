import type { MockContext } from '../../../context';
import type { StorageState } from '../../../state/slices/assets/object-store';
import type { Ctx, JsonObject } from '../../../types';

import { HttpError } from '../../../http/errors';
import { binary, json, param, query, readJson } from '../../../http/respond';
import {
  BUCKET_NOT_EMPTY,
  bucketExists,
  dateString,
  getObject,
  isSensitiveObjectKey,
  listKeys,
  listLevel,
  makeBucket,
  objectBytes,
  objectEtag,
  objectSize,
  putObject,
  removeObject,
  requireClient,
  storageError,
} from '../../../state/slices/assets/object-store';
import { isRecord } from '../../../types';
import { storageOf } from './shared';

const PRESIGN_EXPIRY_MS = 15 * 60 * 1000;
const PRESIGNED_PATH = '/api/mock-storage/presigned';
const DEFAULT_CONTENT_TYPE = 'application/octet-stream';
const REQUIRED = { error: 'bucket and key are required' };
const NOT_FOUND = { error: '文件不存在' };

/** 源各路由对 query / body 里的 bucket、key 再做一次 `decodeURIComponent`；解不开 → 502。 */
function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw storageError('URI malformed');
  }
}

/** 路径参数框架已经解过一次，源又解一次；这里解不开就按原样用。 */
function decodeParam(c: Ctx, name: string): string {
  const raw = param(c, name);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof HttpError && isRecord(error.body)) {
    return typeof error.body.error === 'string' ? error.body.error : 'error';
  }
  return error instanceof Error ? error.message : 'error';
}

function issueGrant(
  ctx: MockContext,
  c: Ctx,
  grant: {
    bucket: string;
    contentType?: string;
    key: string;
    method: 'GET' | 'PUT';
  },
): string {
  const { presign } = storageOf(ctx);
  const token = `psn-${presign.nextId}`;
  presign.nextId += 1;
  presign.grants[token] = {
    ...grant,
    expiresAt: ctx.clock.now() + PRESIGN_EXPIRY_MS,
  };
  return `${new URL(c.req.url).origin}${ctx.options.basePath}${PRESIGNED_PATH}/${token}`;
}

function grantOf(storage: StorageState, token: string, method: string) {
  const grant = Object.hasOwn(storage.presign.grants, token)
    ? storage.presign.grants[token]
    : undefined;
  return grant?.method === method ? grant : undefined;
}

/** 盘点 04 D 组（#29–#39）：桶级对象存储，外加预签名 URL 指向的两个 mock 自有端点。 */
export function registerStorage(ctx: MockContext): void {
  const { api } = ctx;

  // #29
  api.get(
    '/api/agentteams/storage/buckets',
    (c) => {
      const denied = ctx.rbac.levelOnly(c, 'view', 'storage', 'buckets');
      if (denied) return denied;
      const storage = storageOf(ctx);
      requireClient(storage);
      const buckets = Object.entries(storage.buckets)
        .map(([name, bucket]) => ({ name, creationDate: bucket.creationDate }))
        .toSorted((a, b) => a.name.localeCompare(b.name));
      return json(c, { buckets });
    },
    { name: 'storage.buckets.list' },
  );

  // #30 —— 源先解析 JSON 再做等级检查（要拿桶名当资源名）。
  api.post(
    '/api/agentteams/storage/buckets',
    async (c) => {
      const body = await readJson(c);
      if (body === undefined)
        return json(c, { error: 'Invalid JSON body' }, 400);
      const fields: JsonObject = isRecord(body) ? body : {};
      const bucketName = fields.name || fields.bucket;
      const denied = ctx.rbac.levelOnly(
        c,
        'create',
        'storage.bucket',
        typeof bucketName === 'string' ? bucketName : 'new-bucket',
      );
      if (denied) return denied;
      if (!bucketName || typeof bucketName !== 'string') {
        return json(c, { error: 'Bucket name is required' }, 400);
      }
      const storage = storageOf(ctx);
      requireClient(storage);
      if (bucketExists(storage, bucketName)) {
        return json(c, { error: `Bucket "${bucketName}" already exists` }, 409);
      }
      makeBucket(storage, bucketName, ctx.clock.now());
      return json(c, { success: true, name: bucketName }, 201);
    },
    { name: 'storage.buckets.create' },
  );

  // #32
  api.post(
    '/api/agentteams/storage/buckets/:bucket/bulk-delete',
    async (c) => {
      const bucketName = decodeParam(c, 'bucket');
      const denied = ctx.rbac.levelOnly(
        c,
        'delete',
        'storage.bucket',
        bucketName,
      );
      if (denied) return denied;
      let body: unknown;
      try {
        body = JSON.parse(await c.req.text());
      } catch (error) {
        // 源把 JSON 解析放在 try 里，解析失败落到兜底分支 → 502。
        return json(c, { error: errorMessage(error) }, 502);
      }
      if (body === null) {
        return json(
          c,
          { error: "Cannot read properties of null (reading 'keys')" },
          502,
        );
      }
      const keys = isRecord(body) ? body.keys : undefined;
      if (!Array.isArray(keys) || keys.length === 0) {
        return json(c, { error: 'keys array is required' }, 400);
      }
      const storage = storageOf(ctx);
      requireClient(storage);
      const results = keys.map((key: unknown) => {
        try {
          removeObject(storage, bucketName, String(key));
          return { key, success: true };
        } catch (error) {
          return { key, success: false, error: errorMessage(error) };
        }
      });
      const deleted = results.filter((result) => result.success).length;
      return json(c, {
        success: true,
        deleted,
        failed: results.length - deleted,
        results,
      });
    },
    { name: 'storage.objects.bulkDelete' },
  );

  // #33 —— 非递归列一层：先文件、后「目录」前缀；敏感文件不出现。
  api.get(
    '/api/agentteams/storage/buckets/:bucket/objects',
    (c) => {
      const denied = ctx.rbac.levelOnly(c, 'view', 'storage', 'objects');
      if (denied) return denied;
      const storage = storageOf(ctx);
      requireClient(storage);
      const bucketName = decodeParam(c, 'bucket');
      const level = listLevel(storage, bucketName, query(c, 'prefix') ?? '');
      const objects: JsonObject[] = [];
      for (const key of level.keys) {
        const object = getObject(storage, bucketName, key);
        if (!object || isSensitiveObjectKey(key)) continue;
        objects.push({
          key,
          size: objectSize(object),
          lastModified: dateString(object.lastModified),
          etag: objectEtag(object),
        });
      }
      for (const prefix of level.prefixes) {
        objects.push({ key: prefix, size: 0, isPrefix: true });
      }
      return json(c, { objects });
    },
    { name: 'storage.objects.list' },
  );

  // #34 —— 不查存在性：键不存在也回成功（S3 语义）。
  api.delete(
    '/api/agentteams/storage/buckets/:bucket/objects/:key{.+}',
    (c) => {
      const bucketName = decodeParam(c, 'bucket');
      const objectKey = decodeParam(c, 'key');
      const denied = ctx.rbac.levelOnly(
        c,
        'delete',
        'storage.object',
        `${bucketName}/${objectKey}`,
      );
      if (denied) return denied;
      const storage = storageOf(ctx);
      requireClient(storage);
      removeObject(storage, bucketName, objectKey);
      return json(c, { success: true });
    },
    { name: 'storage.objects.delete' },
  );

  // #35 —— 没有等级门槛；递归统计，敏感文件也算在内。
  api.get(
    '/api/agentteams/storage/buckets/:bucket/stats',
    (c) => {
      const storage = storageOf(ctx);
      requireClient(storage);
      const bucketName = decodeParam(c, 'bucket');
      let totalSize = 0;
      const keys = listKeys(storage, bucketName, '');
      for (const key of keys) {
        const object = getObject(storage, bucketName, key);
        if (object) totalSize += objectSize(object);
      }
      return json(c, {
        bucket: bucketName,
        objectCount: keys.length,
        totalSize,
      });
    },
    { name: 'storage.buckets.stats' },
  );

  // #31 —— 非空桶删不掉（MinIO 的 BucketNotEmpty → 502）。
  api.delete(
    '/api/agentteams/storage/buckets/:bucket',
    (c) => {
      const bucketName = decodeParam(c, 'bucket');
      const denied = ctx.rbac.levelOnly(
        c,
        'delete',
        'storage.bucket',
        bucketName,
      );
      if (denied) return denied;
      const storage = storageOf(ctx);
      requireClient(storage);
      if (!bucketExists(storage, bucketName)) {
        return json(c, { error: `Bucket "${bucketName}" does not exist` }, 404);
      }
      if (listKeys(storage, bucketName, '').length > 0) {
        throw storageError(BUCKET_NOT_EMPTY);
      }
      Reflect.deleteProperty(storage.buckets, bucketName);
      return json(c, { success: true });
    },
    { name: 'storage.buckets.delete' },
  );

  // #36
  api.get(
    '/api/agentteams/storage/download',
    (c) => {
      const denied = ctx.rbac.levelOnly(c, 'view', 'storage', 'download');
      if (denied) return denied;
      const bucket = query(c, 'bucket');
      const key = query(c, 'key');
      if (!bucket || !key) return json(c, REQUIRED, 400);
      const objectName = decode(key);
      if (isSensitiveObjectKey(objectName)) return json(c, NOT_FOUND, 404);
      const storage = storageOf(ctx);
      requireClient(storage);
      const object = getObject(storage, decode(bucket), objectName);
      if (!object) return json(c, NOT_FOUND, 404);
      const bytes = objectBytes(object);
      const filename = objectName.split('/').pop() || objectName;
      return binary(c, bytes, {
        'content-type': object.contentType || DEFAULT_CONTENT_TYPE,
        'content-length': String(bytes.byteLength),
        'content-disposition': `attachment; filename="${encodeURIComponent(filename)}"`,
      });
    },
    { name: 'storage.objects.download' },
  );

  // #37 —— 只签发，不查对象在不在；敏感文件统一 404。
  api.get(
    '/api/agentteams/storage/presign',
    (c) => {
      const denied = ctx.rbac.levelOnly(c, 'view', 'storage', 'presign');
      if (denied) return denied;
      const bucket = query(c, 'bucket');
      const key = query(c, 'key');
      if (!bucket || !key) return json(c, REQUIRED, 400);
      const objectName = decode(key);
      if (isSensitiveObjectKey(objectName)) return json(c, NOT_FOUND, 404);
      requireClient(storageOf(ctx));
      const url = issueGrant(ctx, c, {
        method: 'GET',
        bucket: decode(bucket),
        key: objectName,
      });
      return json(c, { url });
    },
    { name: 'storage.presign.get' },
  );

  // #38
  api.post(
    '/api/agentteams/storage/presign',
    async (c) => {
      const denied = ctx.rbac.levelOnly(c, 'create', 'storage', 'presign');
      if (denied) return denied;
      const body = await readJson(c);
      if (body === undefined)
        return json(c, { error: 'Invalid JSON body' }, 400);
      const fields: JsonObject = isRecord(body) ? body : {};
      const bucketName = decode(
        typeof fields.bucket === 'string' ? fields.bucket : '',
      );
      const { key } = fields;
      if (!bucketName || typeof key !== 'string' || !key) {
        return json(c, REQUIRED, 400);
      }
      const objectName = decode(key);
      if (isSensitiveObjectKey(objectName)) return json(c, NOT_FOUND, 404);
      requireClient(storageOf(ctx));
      const contentType =
        typeof fields.contentType === 'string' ? fields.contentType : '';
      const url = issueGrant(ctx, c, {
        method: 'PUT',
        bucket: bucketName,
        key: objectName,
        ...(contentType ? { contentType } : {}),
      });
      return json(c, {
        url,
        fields: contentType ? { 'Content-Type': contentType } : {},
      });
    },
    { name: 'storage.presign.put' },
  );

  // #39 —— 请求体就是文件字节，原样落桶；不做敏感文件检查（源如此）。
  api.post(
    '/api/agentteams/storage/upload',
    async (c) => {
      const denied = ctx.rbac.levelOnly(c, 'create', 'storage', 'upload');
      if (denied) return denied;
      const bucket = query(c, 'bucket');
      const key = query(c, 'key');
      const contentType = query(c, 'contentType') ?? DEFAULT_CONTENT_TYPE;
      if (!bucket || !key) return json(c, REQUIRED, 400);
      const storage = storageOf(ctx);
      requireClient(storage);
      const objectName = decode(key);
      const bucketName = decode(bucket);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      c.set('logBody', { bytes: bytes.byteLength });
      putObject(
        storage,
        bucketName,
        objectName,
        bytes,
        contentType,
        ctx.clock.now(),
      );
      return json(c, { success: true, key: objectName });
    },
    { name: 'storage.objects.upload' },
  );

  // ── 预签名 URL 的落点（mock 自有，不在 /api/agentteams 下，所以不需要登录）──
  // 真实环境里这是 MinIO 自己的地址；凭 URL 里的签名访问，15 分钟过期。
  const expired = (c: Ctx) =>
    json(c, { error: 'presigned URL is invalid or expired' }, 403);

  api.get(
    `${PRESIGNED_PATH}/:token`,
    (c) => {
      const storage = storageOf(ctx);
      const grant = grantOf(storage, param(c, 'token'), 'GET');
      if (!grant || grant.expiresAt <= ctx.clock.now()) return expired(c);
      const object = getObject(storage, grant.bucket, grant.key);
      if (!object) {
        return json(c, { error: 'The specified key does not exist.' }, 404);
      }
      const bytes = objectBytes(object);
      return binary(c, bytes, {
        'content-type': object.contentType || DEFAULT_CONTENT_TYPE,
        'content-length': String(bytes.byteLength),
        etag: `"${objectEtag(object)}"`,
      });
    },
    { name: 'mock.storage.presigned.get' },
  );

  api.put(
    `${PRESIGNED_PATH}/:token`,
    async (c) => {
      const storage = storageOf(ctx);
      const grant = grantOf(storage, param(c, 'token'), 'PUT');
      if (!grant || grant.expiresAt <= ctx.clock.now()) return expired(c);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      c.set('logBody', { bytes: bytes.byteLength });
      putObject(
        storage,
        grant.bucket,
        grant.key,
        bytes,
        c.req.header('content-type') ??
          grant.contentType ??
          DEFAULT_CONTENT_TYPE,
        ctx.clock.now(),
      );
      const stored = getObject(storage, grant.bucket, grant.key);
      return json(
        c,
        { success: true },
        200,
        stored ? { etag: `"${objectEtag(stored)}"` } : {},
      );
    },
    { name: 'mock.storage.presigned.put' },
  );
}
