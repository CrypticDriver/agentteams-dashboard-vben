import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';

import { HttpError } from '../../../http/errors';

/**
 * 内存版 MinIO：桶 → 对象键 → 内容。
 *
 * 源工程里 MCP 登记表、技能元数据与文件、Nacos 配置、内置技能全都是 MinIO 对象，
 * 桶级存储接口（盘点 04 D 组）看到的也是同一份数据。这里照样只存一份，
 * 所以「登记一个 MCP」之后在存储浏览器里能看到 `mcp-servers/<name>.json`，反过来也一样。
 *
 * 状态必须能 JSON 序列化：内容一律 base64，`size` / `etag` 每次现算。
 */
export interface StoredObject {
  base64: string;
  contentType: string;
  /** ISO 时间。 */
  lastModified: string;
}

export interface BucketRecord {
  /** ISO 时间。 */
  creationDate: string;
  objects: Record<string, StoredObject>;
}

export interface PresignGrant {
  bucket: string;
  contentType?: string;
  /** 毫秒时间戳；过期后访问回 403。 */
  expiresAt: number;
  key: string;
  method: 'GET' | 'PUT';
}

export interface StorageState {
  buckets: Record<string, BucketRecord>;
  /**
   * `false` = 没配 MinIO：MCP / 技能接口回 503 `MinIO 未配置`，桶级接口回 502。
   * （源里分别对应 `AGENTTEAMS_FS_BUCKET` 与 `AGENTTEAMS_FS_ENDPOINT` 等，这里合成一个开关。）
   */
  configured: boolean;
  /** 主桶名（`AGENTTEAMS_FS_BUCKET`）。 */
  mainBucket: string;
  presign: { grants: Record<string, PresignGrant>; nextId: number };
}

/** minio-js 在凭据缺失时抛的原文。 */
export const MINIO_NOT_CONFIGURED =
  'MinIO is not configured. Set AGENTTEAMS_FS_ENDPOINT, AGENTTEAMS_FS_ACCESS_KEY and AGENTTEAMS_FS_SECRET_KEY.';
export const NO_SUCH_BUCKET = 'The specified bucket does not exist';
export const BUCKET_NOT_EMPTY = 'The bucket you tried to delete is not empty';

export function encodeBytes(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

export function encodeText(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64');
}

export function objectBytes(object: StoredObject): Uint8Array {
  return new Uint8Array(Buffer.from(object.base64, 'base64'));
}

export function objectText(object: StoredObject): string {
  return Buffer.from(object.base64, 'base64').toString('utf8');
}

export function objectSize(object: StoredObject): number {
  return Buffer.from(object.base64, 'base64').byteLength;
}

/** 与 MinIO 单段上传一致：内容的 MD5（十六进制）。 */
export function objectEtag(object: StoredObject): string {
  return createHash('md5')
    .update(Buffer.from(object.base64, 'base64'))
    .digest('hex');
}

/** 等价源工程各存储路由的兜底分支：`502 { error: <minio 报错原文> }`。 */
export function storageError(message: string): HttpError {
  return new HttpError(502, { error: message });
}

/** 桶级接口用：没配 MinIO 时 `createMinioClient()` 抛错 → 502。 */
export function requireClient(storage: StorageState): void {
  if (!storage.configured) throw storageError(MINIO_NOT_CONFIGURED);
}

export function bucketExists(storage: StorageState, bucket: string): boolean {
  return Object.hasOwn(storage.buckets, bucket);
}

function requireBucket(storage: StorageState, bucket: string): BucketRecord {
  const record = bucketExists(storage, bucket)
    ? storage.buckets[bucket]
    : undefined;
  if (!record) throw storageError(NO_SUCH_BUCKET);
  return record;
}

export function makeBucket(
  storage: StorageState,
  bucket: string,
  nowMs: number,
): void {
  storage.buckets[bucket] = {
    creationDate: new Date(nowMs).toISOString(),
    objects: {},
  };
}

/** 源 `ensureSkillsBucket` 一类：不存在就建。 */
export function ensureBucket(
  storage: StorageState,
  bucket: string,
  nowMs: number,
): void {
  if (!bucketExists(storage, bucket)) makeBucket(storage, bucket, nowMs);
}

/** 读对象；桶或键不存在都返回 undefined（源里的读取一律 catch 成「没有」）。 */
export function getObject(
  storage: StorageState,
  bucket: string,
  key: string,
): StoredObject | undefined {
  if (!bucketExists(storage, bucket)) return undefined;
  const objects = storage.buckets[bucket]?.objects ?? {};
  return Object.hasOwn(objects, key) ? objects[key] : undefined;
}

export function putObject(
  storage: StorageState,
  bucket: string,
  key: string,
  bytes: Uint8Array,
  contentType: string,
  nowMs: number,
): void {
  requireBucket(storage, bucket).objects[key] = {
    base64: encodeBytes(bytes),
    contentType,
    lastModified: new Date(nowMs).toISOString(),
  };
}

export function putText(
  storage: StorageState,
  bucket: string,
  key: string,
  value: string,
  contentType: string,
  nowMs: number,
): void {
  putObject(
    storage,
    bucket,
    key,
    Buffer.from(value, 'utf8'),
    contentType,
    nowMs,
  );
}

/** 删对象；键不存在不报错（S3 语义），桶不存在报 502。 */
export function removeObject(
  storage: StorageState,
  bucket: string,
  key: string,
): void {
  Reflect.deleteProperty(requireBucket(storage, bucket).objects, key);
}

/** 递归列出某前缀下的全部键（字典序）。 */
export function listKeys(
  storage: StorageState,
  bucket: string,
  prefix: string,
): string[] {
  return Object.keys(requireBucket(storage, bucket).objects)
    .filter((key) => key.startsWith(prefix))
    .toSorted();
}

/** 非递归列一层：直属文件 + 下一级「目录」前缀（都按字典序）。 */
export function listLevel(
  storage: StorageState,
  bucket: string,
  prefix: string,
): { keys: string[]; prefixes: string[] } {
  const keys: string[] = [];
  const prefixes = new Set<string>();
  for (const key of listKeys(storage, bucket, prefix)) {
    const rest = key.slice(prefix.length);
    const slash = rest.indexOf('/');
    if (slash === -1) keys.push(key);
    else prefixes.add(`${prefix}${rest.slice(0, slash + 1)}`);
  }
  return { keys, prefixes: [...prefixes].toSorted() };
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * 源的对象列表把 `lastModified` 写成 `String(date)`（`Date#toString()`），不是 ISO。
 * 这里固定按 UTC 渲染，结果不随运行机器的时区变化。
 */
export function dateString(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, '0');
  const day = `${WEEKDAYS[date.getUTCDay()]} ${MONTHS[date.getUTCMonth()]} ${pad(date.getUTCDate())} ${date.getUTCFullYear()}`;
  const time = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
  return `${day} ${time} GMT+0000 (Coordinated Universal Time)`;
}

/** 源 `lib/sensitive-files.ts` 的 SENSITIVE_PATTERNS。 */
const SENSITIVE_PATTERNS: readonly RegExp[] = [
  /^\.hermes\/config\.yaml$/,
  /^\.ssh\//,
  /^credentials$/,
  /^credentials\//,
  /^credentials\.ya?ml$/,
  /^(?:worker|service-account)\.token$/,
  /^openclaw\.json$/,
  /\.lock$/,
];

function isSensitiveFileName(name: string, rel: string): boolean {
  return SENSITIVE_PATTERNS.some(
    (pattern) => pattern.test(rel) || pattern.test(name),
  );
}

/** 源 `isSensitiveObjectKey`：basename、全键、以及每一级后缀路径逐个测。 */
export function isSensitiveObjectKey(key: string): boolean {
  const segments = key.split('/');
  const base = segments.at(-1) || key;
  if (isSensitiveFileName(base, key)) return true;
  for (let index = 1; index < segments.length - 1; index += 1) {
    const suffix = segments.slice(index).join('/');
    if (isSensitiveFileName(segments[index] ?? '', suffix)) return true;
  }
  return false;
}
