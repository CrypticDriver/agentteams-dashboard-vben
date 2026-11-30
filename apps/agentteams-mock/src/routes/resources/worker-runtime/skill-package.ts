import { unzipSync } from 'fflate';

import { isValidNameSegment } from './shared';

/**
 * 源 `src/lib/skill-package.ts` 的 `parseSkillPackage` / `parseSkillFrontmatter`
 * （同一个 ZIP 库 fflate，错误文案逐字一致）。
 */

export const SKILL_PACKAGE_MAX_BYTES = 64 * 1024 * 1024;

export interface SkillPackageFile {
  data: Uint8Array;
  /** 相对技能根目录的路径（正斜杠）。 */
  relativePath: string;
}

export interface ParsedSkillPackage {
  description: string;
  files: SkillPackageFile[];
  skillName: string;
}

/** 用户可自行修正的校验失败；路由把 message 放进 400 `{ error }`。 */
export class SkillPackageError extends Error {}

const DRIVE_LETTER = /^[A-Z]:[\\/]/i;
const BYTE_ORDER_MARK = '\uFEFF';
const SKILL_MD = 'SKILL.md';

/** 归一成正斜杠相对路径；绝对路径 / 盘符 / 点段 → null（防 Zip Slip）。 */
function normalizeEntryPath(rawPath: string): null | string {
  if (!rawPath) return null;
  if (
    rawPath.startsWith('/') ||
    rawPath.startsWith('\\') ||
    DRIVE_LETTER.test(rawPath)
  ) {
    return null;
  }
  const segments = rawPath
    .replaceAll('\\', '/')
    .split('/')
    .filter((segment) => segment.length > 0);
  if (segments.length === 0) return null;
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    return null;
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

function readField(block: string, field: string): string {
  const pattern = new RegExp(String.raw`^\s*${field}\s*:\s*(.*)$`);
  for (const line of block.split('\n')) {
    const match = pattern.exec(line);
    if (match) return stripQuotes((match[1] ?? '').trim());
  }
  return '';
}

export function parseSkillFrontmatter(skillMd: string): {
  description: string;
  name: string;
} {
  const text = skillMd.startsWith(BYTE_ORDER_MARK) ? skillMd.slice(1) : skillMd;
  if (!text.startsWith('---')) {
    throw new SkillPackageError(
      'SKILL.md 缺少 frontmatter（文件须以 "---" 开头）。',
    );
  }
  const end = text.indexOf('\n---', 3);
  if (end === -1) {
    throw new SkillPackageError(
      'SKILL.md frontmatter 未闭合（缺少结尾的 "---"）。',
    );
  }
  const block = text.slice(3, end);
  const name = readField(block, 'name');
  const description = readField(block, 'description');
  if (!name) {
    throw new SkillPackageError('SKILL.md frontmatter 缺少必填字段 name。');
  }
  if (!description) {
    throw new SkillPackageError(
      'SKILL.md frontmatter 缺少必填字段 description。',
    );
  }
  if (!isValidNameSegment(name)) {
    throw new SkillPackageError(
      `SKILL.md 中的技能名 "${name}" 不合法（仅允许字母、数字、点、下划线、连字符）。`,
    );
  }
  return { name, description };
}

function unzip(zipData: Uint8Array): Record<string, Uint8Array> {
  try {
    return unzipSync(zipData);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown';
    throw new SkillPackageError(`技能包不是合法的 ZIP 文件：${message}`);
  }
}

export function parseSkillPackage(zipData: Uint8Array): ParsedSkillPackage {
  if (zipData.byteLength === 0) {
    throw new SkillPackageError('上传的技能包为空。');
  }
  if (zipData.byteLength > SKILL_PACKAGE_MAX_BYTES) {
    throw new SkillPackageError('技能包超过 64 MB 大小限制。');
  }

  const files: { data: Uint8Array; path: string }[] = [];
  for (const [rawPath, data] of Object.entries(unzip(zipData))) {
    const isDirectory = rawPath.endsWith('/');
    const normalized = normalizeEntryPath(rawPath);
    if (normalized === null) {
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
    (file) => file.path === SKILL_MD || file.path.endsWith(`/${SKILL_MD}`),
  );
  if (!skillMd) throw new SkillPackageError('技能包缺少 SKILL.md 文件。');
  const skillRoot = skillMd.path.slice(0, -SKILL_MD.length);

  const { name, description } = parseSkillFrontmatter(
    new TextDecoder('utf-8').decode(skillMd.data),
  );

  // 技能根目录之外的文件（如压缩包顶层的 README）忽略。
  const rootFiles: SkillPackageFile[] = files
    .filter((file) => file.path.startsWith(skillRoot))
    .map((file) => ({
      relativePath: file.path.slice(skillRoot.length),
      data: file.data,
    }));
  if (rootFiles.length === 0) {
    throw new SkillPackageError('技能包缺少可分发文件。');
  }
  return { skillName: name, description, files: rootFiles };
}
