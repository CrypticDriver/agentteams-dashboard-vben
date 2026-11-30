import type { MockState } from '../../index';
import type { WorkerLookup } from '../../resource-lookup';
import type {
  StoredObject,
  WorkerRuntimeRecord,
  WorkerRuntimeState,
} from './types';

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';

import { findWorker, isWorkerRunning } from '../../resource-lookup';
import { defaultWorkerRecord, QWENPAW } from './fixtures';

/**
 * 运行面 slice 的读写函数。路由一律经这里访问 `state.workerRuntime`，
 * 每次调用都从 `state` 现取（不缓存 slice 引用，reset 后仍然正确）。
 */
export function runtimeOf(state: MockState): WorkerRuntimeState {
  return state.workerRuntime;
}

function own<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

/** 把 `defaults` 里 `target` 没有的键补上（就地改），其余保持原样。 */
function fillMissing<T extends object>(target: Partial<T>, defaults: T): T {
  for (const [key, value] of Object.entries(defaults)) {
    if (!Object.hasOwn(target, key)) Object.assign(target, { [key]: value });
  }
  // 逐键补齐之后 target 拥有 T 的全部键。
  return target as T;
}

/**
 * 取某个 Worker 的运行面记录；没有就按 runtime 建一份缺省记录（懒创建）。
 * 经 `PATCH /__mock/state/workerRuntime` 写进来的不完整记录在这里就地补齐缺的部分。
 */
export function ensureWorker(
  state: MockState,
  lookup: WorkerLookup,
): WorkerRuntimeRecord {
  const slice = runtimeOf(state);
  const defaults = defaultWorkerRecord(lookup.runtime, slice.bootMs);
  const existing = own(slice.workers, lookup.name);
  if (!existing) {
    slice.workers[lookup.name] = defaults;
    return defaults;
  }
  const record = fillMissing<WorkerRuntimeRecord>(existing, defaults);
  fillMissing(record.approval, defaults.approval);
  fillMissing(record.chats, defaults.chats);
  fillMissing(record.checkpoints, defaults.checkpoints);
  fillMissing(record.workspace, defaults.workspace);
  if (record.channels && defaults.channels) {
    fillMissing(record.channels, defaults.channels);
  }
  if (record.runtime !== lookup.runtime) {
    // Worker 的 runtime 被改过：换成 qwenpaw 时补上频道面与插件端点。
    record.runtime = lookup.runtime;
    record.channels ??= defaults.channels;
    record.plugins ??= defaults.plugins;
  }
  return record;
}

/**
 * 「Worker 没在运行」。缺省跟主表走：phase 不属于 Running / Ready / Active
 * （休眠、停止、启动中、更新中、失败）就算没在运行，所以 sleep / wake / restart 之后这里立刻跟上。
 * `offline[name]` 是显式覆盖项（故障注入）：`true` 强制离线，`false` 强制在线，不设则按 phase。
 */
export function isOffline(state: MockState, name: string): boolean {
  const forced = own(runtimeOf(state).offline, name);
  if (forced === true) return true;
  if (forced === false) return false;
  const worker = findWorker(state, name);
  return worker !== undefined && !isWorkerRunning(worker);
}

export function isQwenpaw(lookup: WorkerLookup): boolean {
  return lookup.runtime === QWENPAW;
}

// ---------------------------------------------------------------------------
// 对象表（MinIO 主桶里归本域管的那部分）
// ---------------------------------------------------------------------------

/**
 * 全部对象读写都经这一个入口拿表：B5a 的内存 MinIO 主桶（`state.assets.storage`），
 * 所以这里上传的文件在桶浏览器里看得到，`POST /packages` 写的全局技能在技能中心也看得到。
 *
 * 本 slice 的 `objects` 只是「待入桶」的收件箱：种子对象启动时就由 B5a 的桶种子带进主桶，
 * 经 `PATCH /__mock/state/workerRuntime` 写进来的对象由控制端点当场搬进主桶；
 * 这里的搬运只是兜底（别的途径直接改了 state 时）。
 */
export function objectTable(state: MockState): Record<string, StoredObject> {
  const slice = runtimeOf(state);
  const { storage } = state.assets;
  // 主桶被桶级接口删掉了：按原名重建一个空桶，文件区照常可用。
  storage.buckets[storage.mainBucket] ??= {
    creationDate: new Date(slice.bootMs).toISOString(),
    objects: {},
  };
  const table = storage.buckets[storage.mainBucket]?.objects ?? {};
  for (const [key, object] of Object.entries(slice.objects)) {
    table[key] = object;
    Reflect.deleteProperty(slice.objects, key);
  }
  return table;
}

/** 本域开关与 B5a 的全局开关任一为 false 都算「没配 MinIO」。 */
export function minioConfigured(state: MockState): boolean {
  return (
    runtimeOf(state).toggles.minioConfigured && state.assets.storage.configured
  );
}

export function getObject(
  state: MockState,
  key: string,
): StoredObject | undefined {
  return own(objectTable(state), key);
}

export function putObject(
  state: MockState,
  key: string,
  bytes: Uint8Array,
  contentType: string,
  nowMs: number,
): void {
  objectTable(state)[key] = {
    base64: Buffer.from(bytes).toString('base64'),
    contentType,
    lastModified: new Date(nowMs).toISOString(),
  };
}

export function objectBytes(object: StoredObject): Uint8Array {
  return new Uint8Array(Buffer.from(object.base64, 'base64'));
}

export function objectText(object: StoredObject): string {
  return Buffer.from(object.base64, 'base64').toString('utf8');
}

/** 递归列出某前缀下的全部键（字典序）。 */
export function listKeys(state: MockState, prefix: string): string[] {
  return Object.keys(objectTable(state))
    .filter((key) => key.startsWith(prefix))
    .toSorted();
}

export function removeByPrefix(state: MockState, prefix: string): void {
  const table = objectTable(state);
  for (const key of listKeys(state, prefix)) Reflect.deleteProperty(table, key);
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
 * 源的文件列表把 `lastModified` 写成 `String(date)`（即 `Date#toString()`），不是 ISO。
 * 这里固定按 UTC 渲染，结果不随运行机器的时区变化。
 */
export function dateString(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, '0');
  const day = `${WEEKDAYS[date.getUTCDay()]} ${MONTHS[date.getUTCMonth()]} ${pad(date.getUTCDate())} ${date.getUTCFullYear()}`;
  const time = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
  return `${day} ${time} GMT+0000 (Coordinated Universal Time)`;
}

/** 源 `StorageObject`（文件列表的一项）。 */
export interface ObjectEntry {
  etag?: string;
  isPrefix?: boolean;
  key: string;
  lastModified?: string;
  size: number;
}

/**
 * 等价 minio-js `listObjects(bucket, prefix, false)`：非递归列一层。
 * 目录项（`isPrefix`）在前、文件在后，各自按键的字典序。
 */
export function listLevel(state: MockState, prefix: string): ObjectEntry[] {
  const table = objectTable(state);
  const folders = new Set<string>();
  const files: ObjectEntry[] = [];
  for (const key of listKeys(state, prefix)) {
    const rest = key.slice(prefix.length);
    const slash = rest.indexOf('/');
    if (slash !== -1) {
      folders.add(`${prefix}${rest.slice(0, slash + 1)}`);
      continue;
    }
    const object = table[key];
    if (!object) continue;
    const bytes = Buffer.from(object.base64, 'base64');
    files.push({
      key,
      size: bytes.byteLength,
      lastModified: dateString(object.lastModified),
      // 与 MinIO 单段上传一致：内容的 MD5（十六进制）。
      etag: createHash('md5').update(bytes).digest('hex'),
    });
  }
  return [
    ...[...folders]
      .toSorted()
      .map((key) => ({ key, size: 0, isPrefix: true as const })),
    ...files,
  ];
}

// ---------------------------------------------------------------------------
// 生命周期联动（盘点 03 §12.1）
// ---------------------------------------------------------------------------

/** Worker 被删：丢掉它的运行面记录、开关、扫码会话，以及 `{name}/`、`agents/{name}/` 下的对象。 */
export function dropWorker(state: MockState, name: string): void {
  const slice = runtimeOf(state);
  Reflect.deleteProperty(slice.workers, name);
  Reflect.deleteProperty(slice.offline, name);
  Reflect.deleteProperty(slice.probeFailures, name);
  for (const [token, session] of Object.entries(slice.qrSessions)) {
    if (session.worker === name) {
      Reflect.deleteProperty(slice.qrSessions, token);
    }
  }
  removeByPrefix(state, `${name}/`);
  removeByPrefix(state, `agents/${name}/`);
}

/** Team 被删：丢掉 `teams/{name}/` 下的对象。 */
export function dropTeam(state: MockState, name: string): void {
  removeByPrefix(state, `teams/${name}/`);
}
