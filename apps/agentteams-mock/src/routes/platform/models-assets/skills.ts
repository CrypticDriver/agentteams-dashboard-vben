import type { MockContext } from '../../../context';
import type { Ctx, JsonObject } from '../../../types';
import type { SkillRow } from './skill-store';

import { json, param, query, readJson } from '../../../http/respond';
import {
  getObject,
  listKeys,
  listLevel,
  objectText,
} from '../../../state/slices/assets/object-store';
import {
  CUSTOM_SKILL_MARKER,
  GLOBAL_SKILLS_PREFIX,
} from '../../../state/slices/assets/types';
import { isRecord } from '../../../types';
import {
  asString,
  isoNow,
  isValidName,
  minioUnconfigured,
  storageOf,
} from './shared';
import {
  cacheSkillContent,
  ensureSkillsBucket,
  fetchRemoteSkill,
  listSkillRows,
  parseSkillFrontmatter,
  parseSkillPackage,
  readNacosConfig,
  readSkill,
  removeSkillMetadata,
  removeTopLevelFiles,
  saveSkill,
  serveZip,
  SKILL_UPLOAD_MAX_BYTES,
  skillFileNames,
  SkillPackageError,
  writeSkillFiles,
  zipSkillFiles,
} from './skill-store';

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function globalDescription(ctx: MockContext, prefix: string): string {
  const storage = storageOf(ctx);
  const skillMd = getObject(storage, storage.mainBucket, `${prefix}SKILL.md`);
  if (!skillMd) return '';
  try {
    return parseSkillFrontmatter(objectText(skillMd)).description;
  } catch {
    return '';
  }
}

/**
 * 源 `listGlobalSkills`：主桶 `agents/global/skills/<name>/` 下随镜像下发的技能。
 * 带 `.agentteams-custom` 标记的算 custom，其余 builtin；时间一律是请求时刻。
 */
function listGlobalSkills(ctx: MockContext): SkillRow[] {
  const storage = storageOf(ctx);
  const bucket = storage.mainBucket;
  const now = isoNow(ctx);
  const rows: SkillRow[] = [];
  for (const dir of listLevel(storage, bucket, GLOBAL_SKILLS_PREFIX).prefixes) {
    const name = dir.slice(GLOBAL_SKILLS_PREFIX.length, -1);
    if (!isValidName(name)) continue;
    const custom = getObject(storage, bucket, `${dir}${CUSTOM_SKILL_MARKER}`);
    rows.push({
      name,
      description: globalDescription(ctx, dir),
      source: custom ? 'custom' : 'builtin',
      createdAt: now,
      updatedAt: now,
      fileCount: listKeys(storage, bucket, dir).length,
    });
  }
  return rows;
}

function intParam(c: Ctx, name: string, fallback: number): number {
  return Number.parseInt(query(c, name) ?? String(fallback), 10);
}

/** 源 `isMonorepoCache`：缓存里有不止一个根级 SKILL.md = 以前把整个仓库缓存进来了。 */
function isMonorepoCache(names: string[]): boolean {
  const roots = names.filter(
    (name) => name === 'SKILL.md' || /^[^/]+\/SKILL\.md$/.test(name),
  );
  return roots.length > 1;
}

/** 盘点 04 C 组里技能自身的接口（#16–#21）；Nacos 相关的在 skills-nacos.ts。 */
export function registerSkills(ctx: MockContext): void {
  const { api } = ctx;

  // #16
  api.get(
    '/api/agentteams/skills',
    (c) => {
      if (!storageOf(ctx).configured) return minioUnconfigured(c);
      const search = (query(c, 'search') ?? '').toLowerCase();
      const source = query(c, 'source');
      const page = intParam(c, 'page', 1);
      const pageSize = intParam(c, 'pageSize', 50);

      ensureSkillsBucket(ctx);
      // 元数据（custom / nacos）盖过同名的内置技能。
      const byName = new Map<string, SkillRow>();
      for (const row of listGlobalSkills(ctx)) byName.set(row.name, row);
      for (const row of listSkillRows(ctx)) byName.set(row.name, row);
      let rows = [...byName.values()].toSorted((a, b) =>
        a.name.localeCompare(b.name),
      );
      if (source) rows = rows.filter((row) => row.source === source);
      if (search) {
        rows = rows.filter(
          (row) =>
            row.name.toLowerCase().includes(search) ||
            asString(row.description).toLowerCase().includes(search),
        );
      }
      const start = (page - 1) * pageSize;
      return json(c, {
        skills: rows.slice(start, start + pageSize),
        total: rows.length,
      });
    },
    { name: 'skills.list' },
  );

  // #17 —— multipart 上传技能包（字段 file + overwrite）。
  api.post(
    '/api/agentteams/skills',
    async (c) => {
      if (!storageOf(ctx).configured) return minioUnconfigured(c);
      const denied = ctx.rbac.levelOnly(c, 'create', 'skill', 'upload');
      if (denied) return denied;
      const contentType = c.req.header('content-type') ?? '';
      if (!contentType.includes('multipart/form-data')) {
        return json(c, { error: '需要 multipart/form-data 请求' }, 400);
      }

      let form: FormData;
      try {
        form = await c.req.formData();
      } catch (error) {
        return json(
          c,
          { error: errorMessage(error, 'Unknown storage error') },
          502,
        );
      }
      const file = form.get('file');
      if (!(file instanceof File) || !file.name) {
        return json(c, { error: '缺少技能包文件' }, 400);
      }
      c.set('logBody', { file: file.name, bytes: file.size });
      if (!file.name.toLowerCase().endsWith('.zip')) {
        return json(c, { error: '技能包须为 .zip 文件' }, 400);
      }
      if (file.size > SKILL_UPLOAD_MAX_BYTES) {
        return json(c, { error: '技能包超过 64 MB 大小限制' }, 400);
      }
      const overwrite = form.get('overwrite') === 'true';

      const bytes = new Uint8Array(await file.arrayBuffer());
      let parsed;
      try {
        parsed = parseSkillPackage(bytes);
      } catch (error) {
        if (!(error instanceof SkillPackageError)) throw error;
        return json(c, { error: error.message }, 400);
      }

      ensureSkillsBucket(ctx);
      const existing = readSkill(ctx, parsed.skillName);
      if (existing) {
        if (!overwrite) {
          return json(
            c,
            {
              error: `技能 "${parsed.skillName}" 已存在`,
              conflict: true,
              existing,
            },
            409,
          );
        }
        if (existing.source === 'nacos') {
          return json(c, { error: 'Nacos 来源的技能不可覆盖' }, 403);
        }
        removeTopLevelFiles(ctx, parsed.skillName);
      }

      const now = isoNow(ctx);
      const metadata: SkillRow = {
        name: parsed.skillName,
        description: parsed.description,
        source: 'custom',
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        fileCount: Object.keys(parsed.files).length,
      };
      saveSkill(ctx, metadata);
      writeSkillFiles(ctx, parsed.skillName, parsed.files);
      return json(c, { success: true, ...metadata }, 201);
    },
    { name: 'skills.upload' },
  );

  /** 源各 `[name]` 路由共同的开头：先校验名字，再看 MinIO 配没配。 */
  const guardName = (c: Ctx): Response | undefined => {
    if (!isValidName(param(c, 'name'))) {
      return json(c, { error: '非法技能名称' }, 400);
    }
    if (!storageOf(ctx).configured) return minioUnconfigured(c);
    return undefined;
  };

  // #21 —— 把技能文件（含子目录）打成 ZIP；Nacos 来源且没缓存时现拉。
  api.get(
    '/api/agentteams/skills/:name/download',
    (c) => {
      const invalid = guardName(c);
      if (invalid) return invalid;
      const name = param(c, 'name');
      const metadata = readSkill(ctx, name);
      if (!metadata) return json(c, { error: '技能不存在' }, 404);

      if (metadata.source !== 'nacos') {
        const zip = zipSkillFiles(ctx, name);
        return zip
          ? serveZip(c, name, zip)
          : json(c, { error: '技能文件不存在' }, 404);
      }

      const cached = skillFileNames(ctx, name, true);
      if (cached.length > 0 && !isMonorepoCache(cached)) {
        const zip = zipSkillFiles(ctx, name);
        if (zip) return serveZip(c, name, zip);
      }
      const config = readNacosConfig(ctx);
      if (!config) {
        return json(c, { error: 'Nacos 未配置，无法自动拉取技能内容' }, 400);
      }
      let fetched;
      try {
        fetched = fetchRemoteSkill(ctx, name, config);
      } catch (error) {
        return json(c, { error: errorMessage(error, 'Nacos 下载失败') }, 502);
      }
      cacheSkillContent(ctx, name, fetched.files);
      // SKILL.md 里的名字与注册名不一致时，元数据改用解析出来的名字。
      if (fetched.resolvedName !== metadata.name) {
        saveSkill(ctx, { ...metadata, name: fetched.resolvedName });
      }
      return serveZip(c, fetched.resolvedName || name, fetched.zipBytes);
    },
    { name: 'skills.download' },
  );

  // #18 —— 只认有元数据的技能；纯内置技能（只在主桶里）这里是 404。
  api.get(
    '/api/agentteams/skills/:name',
    (c) => {
      const invalid = guardName(c);
      if (invalid) return invalid;
      const name = param(c, 'name');
      const skill = readSkill(ctx, name);
      if (!skill) return json(c, { error: '技能不存在' }, 404);
      return json(c, { skill, files: skillFileNames(ctx, name, false) });
    },
    { name: 'skills.get' },
  );

  // #19
  api.put(
    '/api/agentteams/skills/:name',
    async (c) => {
      const invalid = guardName(c);
      if (invalid) return invalid;
      const name = param(c, 'name');
      const denied = ctx.rbac.levelOnly(c, 'update', 'skill', name);
      if (denied) return denied;
      const body = await readJson(c);
      if (!isRecord(body)) return json(c, { error: '请求体格式错误' }, 400);
      const metadata = readSkill(ctx, name);
      if (!metadata) return json(c, { error: '技能不存在' }, 404);
      if (metadata.source === 'nacos') {
        return json(c, { error: 'Nacos 来源的技能不可编辑' }, 403);
      }
      // 显式传空串要保留（清空描述）；只有没传才沿用旧值。
      const updated: JsonObject = {
        ...metadata,
        description:
          body.description === undefined
            ? metadata.description
            : body.description,
        version: body.version === undefined ? metadata.version : body.version,
        updatedAt: isoNow(ctx),
      };
      saveSkill(ctx, { ...updated, name });
      return json(c, { success: true, ...updated });
    },
    { name: 'skills.update' },
  );

  // #20 —— 源用非递归列表清文件：子目录里的对象会留在桶里。
  api.delete(
    '/api/agentteams/skills/:name',
    (c) => {
      const invalid = guardName(c);
      if (invalid) return invalid;
      const name = param(c, 'name');
      const denied = ctx.rbac.levelOnly(c, 'delete', 'skill', name);
      if (denied) return denied;
      const metadata = readSkill(ctx, name);
      if (!metadata) return json(c, { error: '技能不存在' }, 404);
      if (metadata.source === 'nacos') {
        return json(c, { error: 'Nacos 来源的技能不可删除' }, 403);
      }
      removeSkillMetadata(ctx, name);
      removeTopLevelFiles(ctx, name);
      return json(c, { success: true });
    },
    { name: 'skills.delete' },
  );
}
