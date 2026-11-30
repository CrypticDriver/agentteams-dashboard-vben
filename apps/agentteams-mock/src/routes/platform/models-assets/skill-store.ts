import type { Zippable } from 'fflate';

import type { MockContext } from '../../../context';
import type { NacosConfig } from '../../../state/slices/assets';
import type { Ctx, JsonObject } from '../../../types';

import { strToU8, unzipSync, zipSync } from 'fflate';

import { binary } from '../../../http/respond';
import {
  ensureBucket,
  getObject,
  listKeys,
  listLevel,
  objectBytes,
  objectText,
  putObject,
  putText,
  removeObject,
} from '../../../state/slices/assets/object-store';
import {
  NACOS_CONFIG_KEY,
  SKILLS_BUCKET,
  SKILLS_METADATA_PREFIX,
} from '../../../state/slices/assets/types';
import { isRecord } from '../../../types';
import { assetsOf, asString, isoNow, isValidName, storageOf } from './shared';

/** 源 `NACOS_PASSWORD_MASK`：GET 用它替换真实密码，PUT 收到它表示「保留已存密码」。 */
export const NACOS_PASSWORD_MASK = '__nacos-saved__';

/** skills 桶里 `skills/<name>.json` 的内容（源 `SkillEntry`，按存进去的原样读写）。 */
export type SkillRow = JsonObject & { name: string };

export type SkillFiles = Record<string, Uint8Array>;

function parseObject(raw: string): JsonObject | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function metadataKey(name: string): string {
  return `${SKILLS_METADATA_PREFIX}${name}.json`;
}

/** 源 `ensureSkillsBucket`：skills 桶不存在就建。 */
export function ensureSkillsBucket(ctx: MockContext): void {
  ensureBucket(storageOf(ctx), SKILLS_BUCKET, ctx.clock.now());
}

/** 源 `getSkillMetadata`：读不到 / 不是合法 JSON 一律当「没有」。 */
export function readSkill(
  ctx: MockContext,
  name: string,
): SkillRow | undefined {
  const object = getObject(storageOf(ctx), SKILLS_BUCKET, metadataKey(name));
  const row = object ? parseObject(objectText(object)) : undefined;
  if (!row) return undefined;
  return { ...row, name: asString(row.name) };
}

/** 源 `saveSkillMetadata`：按 `entry.name` 落到 `skills/<name>.json`。 */
export function saveSkill(ctx: MockContext, entry: SkillRow): void {
  putText(
    storageOf(ctx),
    SKILLS_BUCKET,
    metadataKey(entry.name),
    JSON.stringify(entry, null, 2),
    'application/json',
    ctx.clock.now(),
  );
}

export function removeSkillMetadata(ctx: MockContext, name: string): void {
  removeObject(storageOf(ctx), SKILLS_BUCKET, metadataKey(name));
}

/** 源 `listSkills`：skills 桶 `skills/` 下的全部元数据，按名字排序。 */
export function listSkillRows(ctx: MockContext): SkillRow[] {
  const rows: SkillRow[] = [];
  for (const key of listKeys(
    storageOf(ctx),
    SKILLS_BUCKET,
    SKILLS_METADATA_PREFIX,
  )) {
    if (!key.endsWith('.json')) continue;
    const name = key.replace(SKILLS_METADATA_PREFIX, '').replace('.json', '');
    if (!isValidName(name)) continue;
    const row = readSkill(ctx, name);
    if (row) rows.push(row);
  }
  return rows.toSorted((a, b) => a.name.localeCompare(b.name));
}

/**
 * 技能目录下的文件（相对路径，已排序）。
 * `recursive: false` 对应源详情 / 删除 / 覆盖用的非递归列表：只有顶层文件，子目录里的不算。
 */
export function skillFileNames(
  ctx: MockContext,
  name: string,
  recursive: boolean,
): string[] {
  const storage = storageOf(ctx);
  const prefix = `${name}/`;
  const keys = recursive
    ? listKeys(storage, SKILLS_BUCKET, prefix)
    : listLevel(storage, SKILLS_BUCKET, prefix).keys;
  return keys
    .map((key) => key.slice(prefix.length))
    .filter((relative) => relative !== '' && !relative.endsWith('/'))
    .toSorted();
}

/** 源详情 / 删除 / 覆盖的清理范围：只删顶层文件（非递归列表）。 */
export function removeTopLevelFiles(ctx: MockContext, name: string): void {
  for (const relative of skillFileNames(ctx, name, false)) {
    removeObject(storageOf(ctx), SKILLS_BUCKET, `${name}/${relative}`);
  }
}

export function writeSkillFiles(
  ctx: MockContext,
  name: string,
  files: SkillFiles,
): void {
  for (const [relative, data] of Object.entries(files)) {
    putObject(
      storageOf(ctx),
      SKILLS_BUCKET,
      `${name}/${relative}`,
      data,
      'application/octet-stream',
      ctx.clock.now(),
    );
  }
}

/** 源 `cacheSkillContent`：先把旧缓存整个清掉（递归），再写新文件。 */
export function cacheSkillContent(
  ctx: MockContext,
  name: string,
  files: SkillFiles,
): void {
  ensureSkillsBucket(ctx);
  for (const relative of skillFileNames(ctx, name, true)) {
    removeObject(storageOf(ctx), SKILLS_BUCKET, `${name}/${relative}`);
  }
  writeSkillFiles(ctx, name, files);
}

/** 把技能目录下的全部文件（递归）打成 ZIP；没有文件时返回 undefined。 */
export function zipSkillFiles(
  ctx: MockContext,
  name: string,
): Uint8Array | undefined {
  const names = skillFileNames(ctx, name, true);
  if (names.length === 0) return undefined;
  // 每个条目的 mtime 取对象自己的 lastModified：不传的话 fflate 用 `Date.now()`
  // （DOS 时间 2 秒一格），两次下载跨过偶数秒边界就会差几个字节。
  const entries: Zippable = {};
  for (const relative of names) {
    const object = getObject(
      storageOf(ctx),
      SKILLS_BUCKET,
      `${name}/${relative}`,
    );
    if (object) {
      entries[relative] = [
        objectBytes(object),
        { mtime: zipMtime(object.lastModified, ctx.clock.now()) },
      ];
    }
  }
  return zipSync(entries);
}

/** ZIP 的 DOS 时间只能表示 1980–2099 年；对象时间不合法或越界时退回 mock 时钟。 */
function zipMtime(iso: string, fallbackMs: number): number {
  const ms = Date.parse(iso);
  const year = new Date(ms).getFullYear();
  return Number.isFinite(ms) && year >= 1980 && year <= 2099 ? ms : fallbackMs;
}

/** 源 `serveZip`。 */
export function serveZip(c: Ctx, name: string, bytes: Uint8Array): Response {
  return binary(c, bytes, {
    'content-type': 'application/zip',
    'content-disposition': `attachment; filename="${name}.zip"`,
    'content-length': String(bytes.byteLength),
  });
}

// ─── Nacos 配置 ───────────────────────────────────────────────────────────────

function toNacosConfig(row: JsonObject): NacosConfig {
  const optional = (field: string): string | undefined =>
    typeof row[field] === 'string' ? row[field] : undefined;
  const config: NacosConfig = { registryUrl: asString(row.registryUrl) };
  for (const field of [
    'namespace',
    'alias',
    'protocol',
    'apiPrefix',
    'mode',
    'username',
    'password',
    'lastSyncAt',
    'lastSyncStatus',
    'lastSyncError',
  ] as const) {
    const value = optional(field);
    if (value !== undefined) config[field] = value;
  }
  return config;
}

/** 源 `getNacosConfig`：主桶 `skills/config/nacos.json` 的 `nacos` 字段；任何失败都当没配。 */
export function readNacosConfig(ctx: MockContext): NacosConfig | undefined {
  const storage = storageOf(ctx);
  if (!storage.configured) return undefined;
  const object = getObject(storage, storage.mainBucket, NACOS_CONFIG_KEY);
  const data = object ? parseObject(objectText(object)) : undefined;
  return data && isRecord(data.nacos) ? toNacosConfig(data.nacos) : undefined;
}

/** 源 `setNacosConfig`：整份覆盖，外层带 `updatedAt`。 */
export function writeNacosConfig(ctx: MockContext, config: NacosConfig): void {
  const storage = storageOf(ctx);
  putText(
    storage,
    storage.mainBucket,
    NACOS_CONFIG_KEY,
    JSON.stringify({ nacos: config, updatedAt: isoNow(ctx) }, null, 2),
    'application/json',
    ctx.clock.now(),
  );
}

/** 源 `maskNacosConfig`：有密码才换成占位符。 */
export function maskNacosConfig(config: NacosConfig): NacosConfig {
  return config.password
    ? { ...config, password: NACOS_PASSWORD_MASK }
    : config;
}

// ─── 远端 Nacos 注册中心（被模拟的一侧） ─────────────────────────────────────

export interface RemoteSkillItem {
  description: string;
  name: string;
  version?: string;
}

/**
 * 拉注册中心的技能清单。注册中心不可达时抛错（错误原文取 `nacosRemote.error`，
 * 默认是 Node fetch 的 `fetch failed`）。
 */
export function listRemoteSkills(ctx: MockContext): RemoteSkillItem[] {
  const remote = assetsOf(ctx).skills.nacosRemote;
  if (!remote.reachable) throw new Error(remote.error || 'fetch failed');
  return Object.entries(remote.skills).map(([name, skill]) => ({
    name,
    description: skill.description,
    ...(skill.version === undefined ? {} : { version: skill.version }),
  }));
}

/**
 * 源 `fetchNacosSkillZip` 的结果：单个技能的 ZIP（文件平铺）+ SKILL.md 里的名字。
 * 注册中心不可达、技能未注册、或技能没有任何文件时抛错；
 * 源的错误信息带一整段诊断 JSON（含 URL），这里只保留 `mode`。
 */
export function fetchRemoteSkill(
  ctx: MockContext,
  name: string,
  config: NacosConfig,
): { files: SkillFiles; resolvedName: string; zipBytes: Uint8Array } {
  const remote = assetsOf(ctx).skills.nacosRemote;
  const skill =
    remote.reachable && Object.hasOwn(remote.skills, name)
      ? remote.skills[name]
      : undefined;
  const entries = Object.entries(skill?.files ?? {});
  if (entries.length === 0) {
    const diagnostics = JSON.stringify({ mode: config.mode || 'services' });
    throw new Error(
      `无法从 Nacos 获取技能 "${name}" 的内容。诊断: ${diagnostics}`,
    );
  }
  const files: SkillFiles = {};
  let resolvedName = name;
  for (const [relative, content] of entries) {
    files[relative] = strToU8(content);
    if (relative === 'SKILL.md') {
      const match = /^name:\s*(.+)$/m.exec(content);
      if (match?.[1]) resolvedName = match[1].trim();
    }
  }
  // mtime 固定为 mock 时钟（缺省是 fflate 的 `Date.now()`），同一时刻取到的包逐字节一致。
  return {
    files,
    resolvedName,
    zipBytes: zipSync(files, { mtime: ctx.clock.now() }),
  };
}

// ─── 技能包解析（源 lib/skill-package.ts） ───────────────────────────────────

const SKILL_PACKAGE_MAX_BYTES = 64 * 1024 * 1024;

/** 技能包校验失败（用户能自己修的错误），路由回 400。 */
export class SkillPackageError extends Error {}

function normalizeEntryPath(rawPath: string): string | undefined {
  if (!rawPath) return undefined;
  if (
    rawPath.startsWith('/') ||
    rawPath.startsWith('\\') ||
    /^[A-Z]:[\\/]/i.test(rawPath)
  ) {
    return undefined;
  }
  const segments = rawPath
    .replaceAll('\\', '/')
    .split('/')
    .filter((segment) => segment.length > 0);
  if (segments.length === 0) return undefined;
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    return undefined;
  }
  return segments.join('/');
}

function stripQuotes(value: string): string {
  const quoted =
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")));
  return (quoted ? value.slice(1, -1) : value).trim();
}

function readFrontmatterField(block: string, field: string): string {
  const pattern = new RegExp(String.raw`^\s*${field}\s*:\s*(.*)$`);
  for (const line of block.split('\n')) {
    const match = pattern.exec(line);
    if (match) return stripQuotes((match[1] ?? '').trim());
  }
  return '';
}

/** 源 `parseSkillFrontmatter`：只读 `name` / `description` 两个标量。 */
export function parseSkillFrontmatter(skillMd: string): {
  description: string;
  name: string;
} {
  const content = skillMd.replace(/^\uFEFF/, '');
  if (!content.startsWith('---')) {
    throw new SkillPackageError(
      'SKILL.md 缺少 frontmatter（文件须以 "---" 开头）。',
    );
  }
  const end = content.indexOf('\n---', 3);
  if (end === -1) {
    throw new SkillPackageError(
      'SKILL.md frontmatter 未闭合（缺少结尾的 "---"）。',
    );
  }
  const block = content.slice(3, end);
  const name = readFrontmatterField(block, 'name');
  const description = readFrontmatterField(block, 'description');
  if (!name) {
    throw new SkillPackageError('SKILL.md frontmatter 缺少必填字段 name。');
  }
  if (!description) {
    throw new SkillPackageError(
      'SKILL.md frontmatter 缺少必填字段 description。',
    );
  }
  if (!isValidName(name)) {
    throw new SkillPackageError(
      `SKILL.md 中的技能名 "${name}" 不合法（仅允许字母、数字、点、下划线、连字符）。`,
    );
  }
  return { name, description };
}

export interface ParsedSkillPackage {
  description: string;
  files: SkillFiles;
  skillName: string;
}

/** 源 `parseSkillPackage`：解 ZIP、拦路径穿越、定位 SKILL.md 所在目录并以它为根。 */
export function parseSkillPackage(zipData: Uint8Array): ParsedSkillPackage {
  if (zipData.byteLength === 0) {
    throw new SkillPackageError('上传的技能包为空。');
  }
  if (zipData.byteLength > SKILL_PACKAGE_MAX_BYTES) {
    throw new SkillPackageError('技能包超过 64 MB 大小限制。');
  }
  let entries: SkillFiles;
  try {
    entries = unzipSync(zipData);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown';
    throw new SkillPackageError(`技能包不是合法的 ZIP 文件：${message}`);
  }

  const files: { data: Uint8Array; path: string }[] = [];
  for (const [rawPath, data] of Object.entries(entries)) {
    const isDirectory = rawPath.endsWith('/');
    const normalized = normalizeEntryPath(rawPath);
    if (normalized === undefined) {
      if (isDirectory) continue;
      throw new SkillPackageError(
        `技能包包含非法路径 "${rawPath}"（疑似路径穿越）。`,
      );
    }
    if (!isDirectory) files.push({ path: normalized, data });
  }
  if (files.length === 0) {
    throw new SkillPackageError('技能包为空（ZIP 内没有文件）。');
  }

  const skillMd = files.find(
    (file) => file.path === 'SKILL.md' || file.path.endsWith('/SKILL.md'),
  );
  if (!skillMd) throw new SkillPackageError('技能包缺少 SKILL.md 文件。');
  const skillRoot = skillMd.path.slice(0, -'SKILL.md'.length);
  const { name, description } = parseSkillFrontmatter(
    new TextDecoder('utf-8').decode(skillMd.data),
  );

  const rootFiles: SkillFiles = {};
  for (const file of files) {
    // 技能根目录之外的文件（如压缩包顶层的 README）不分发。
    if (file.path.startsWith(skillRoot)) {
      rootFiles[file.path.slice(skillRoot.length)] = file.data;
    }
  }
  if (Object.keys(rootFiles).length === 0) {
    throw new SkillPackageError('技能包缺少可分发文件。');
  }
  return { skillName: name, description, files: rootFiles };
}

export const SKILL_UPLOAD_MAX_BYTES = SKILL_PACKAGE_MAX_BYTES;
