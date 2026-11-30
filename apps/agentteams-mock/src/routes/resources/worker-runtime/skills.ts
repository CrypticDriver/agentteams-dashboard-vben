import type { MockContext } from '../../../context';
import type { Ctx } from '../../../types';
import type { ParsedSkillPackage } from './skill-package';

import { json, param } from '../../../http/respond';
import {
  listKeys,
  minioConfigured,
  putObject,
} from '../../../state/slices/worker-runtime/store';
import { restartRunner } from '../entities/restart';
import {
  BASE,
  fail,
  invalidWorkerName,
  isValidNameSegment,
  minioMissing,
  rawQuery,
  WORKER,
} from './shared';
import { parseSkillPackage, SKILL_PACKAGE_MAX_BYTES } from './skill-package';

/**
 * 盘点 03 §5.8 / §9.1：Worker 技能目录与全局技能包上传。
 *
 * 都是 BFF 直连 MinIO：`agents/{worker}/skills/<技能>/…` 与 `agents/global/skills/<技能>/…`
 * （后者与平台域的技能中心是同一个主桶）。上传本身没有审计、不查 Worker 是否存在；
 * Worker 技能上传成功后的自动重启走 `entities/restart.ts`（那三步各记一条代理审计）。
 */

const OCTET_STREAM = 'application/octet-stream';
const GLOBAL_OWNER = 'global';
/** 技能中心据此把上传的技能标成 custom（源 `CUSTOM_SKILL_MARKER`）。 */
const CUSTOM_SKILL_MARKER = '.agentteams-custom';

function skillsPrefix(owner: string): string {
  return `agents/${owner}/skills/`;
}

function listSkills(ctx: MockContext, c: Ctx): Response {
  const name = param(c, 'name');
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  if (!minioConfigured(ctx.state)) return minioMissing(c);
  const prefix = skillsPrefix(name);
  const skills = new Set<string>();
  for (const key of listKeys(ctx.state, prefix)) {
    const remainder = key.slice(prefix.length);
    // 目录占位对象不算技能。
    if (!remainder || remainder.endsWith('/')) continue;
    const [first] = remainder.split('/');
    if (first) skills.add(first);
  }
  return json(c, { skills: [...skills].toSorted() });
}

type Upload =
  | { error: Response }
  | { form: FormData; parsed: ParsedSkillPackage };

/** multipart → `file` → 扩展名 / 大小 → 解包校验；两条上传路由共用（源里是两份相同的代码）。 */
async function readPackage(c: Ctx): Promise<Upload> {
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown storage error';
    return { error: fail(c, message, 502) };
  }
  const file = form.get('file');
  if (!file || typeof file === 'string' || !file.name) {
    return { error: fail(c, '缺少技能包文件', 400) };
  }
  c.set('logBody', { file: file.name, size: file.size });
  if (!file.name.toLowerCase().endsWith('.zip')) {
    return { error: fail(c, '技能包须为 .zip 文件', 400) };
  }
  if (file.size > SKILL_PACKAGE_MAX_BYTES) {
    return { error: fail(c, '技能包超过 64 MB 大小限制', 400) };
  }
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { form, parsed: parseSkillPackage(bytes) };
  } catch (error) {
    const message = error instanceof Error ? error.message : '技能包校验失败';
    return { error: fail(c, message, 400) };
  }
}

function isMultipart(c: Ctx): boolean {
  return (c.req.header('content-type') ?? '').includes('multipart/form-data');
}

function writeSkill(
  ctx: MockContext,
  owner: string,
  parsed: ParsedSkillPackage,
): void {
  const root = `${skillsPrefix(owner)}${parsed.skillName}/`;
  for (const file of parsed.files) {
    putObject(
      ctx.state,
      `${root}${file.relativePath}`,
      file.data,
      OCTET_STREAM,
      ctx.clock.now(),
    );
  }
}

async function uploadWorkerSkill(ctx: MockContext, c: Ctx): Promise<Response> {
  const name = param(c, 'name');
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
  if (denied) return denied;
  if (!isMultipart(c)) return fail(c, '需要 multipart/form-data 请求', 400);
  if (!minioConfigured(ctx.state)) return minioMissing(c);

  const upload = await readPackage(c);
  if ('error' in upload) return upload.error;
  const { form, parsed } = upload;
  writeSkill(ctx, name, parsed);

  // 前端知道 runtime 时会带在表单里；只回显，不影响落盘路径。
  const runtimeField = form.get('runtime');
  const runtime =
    typeof runtimeField === 'string' && runtimeField !== ''
      ? runtimeField
      : null;

  // `?restart=false`：调用方要批量上传，之后自己打一次 `/restart`。
  // 否则走与 `/restart` 相同的编排（sleep → wake → ensure-ready，每步各记一条代理审计），
  // Worker 的 phase 跟着变。`skillRestartOk: false` 是强制失败的覆盖项：不碰 Worker、不记审计。
  let note = '技能文件已写入，等待批量重启';
  if (rawQuery(c, 'restart') !== 'false') {
    let restarted = false;
    if (ctx.state.workerRuntime.toggles.skillRestartOk) {
      const outcome = await restartRunner(ctx)(c, name);
      restarted = outcome.ok;
    }
    note = restarted
      ? '已通知 Worker 加载新技能'
      : '技能已上传，Worker 最长约 5 分钟内自动发现';
  }
  return json(c, {
    success: true,
    skillName: parsed.skillName,
    description: parsed.description,
    filesCount: parsed.files.length,
    prefix: skillsPrefix(name),
    runtime: runtime ?? 'openclaw',
    note,
  });
}

async function uploadPackage(ctx: MockContext, c: Ctx): Promise<Response> {
  const denied = ctx.rbac.levelOnly(c, 'create', 'skill', 'upload');
  if (denied) return denied;
  if (!isMultipart(c)) return fail(c, '需要 multipart/form-data 请求', 400);
  if (!minioConfigured(ctx.state)) return minioMissing(c);

  const upload = await readPackage(c);
  if ('error' in upload) return upload.error;
  const { parsed } = upload;
  writeSkill(ctx, GLOBAL_OWNER, parsed);
  putObject(
    ctx.state,
    `${skillsPrefix(GLOBAL_OWNER)}${parsed.skillName}/${CUSTOM_SKILL_MARKER}`,
    new Uint8Array(0),
    OCTET_STREAM,
    ctx.clock.now(),
  );
  return json(c, {
    success: true,
    skillName: parsed.skillName,
    description: parsed.description,
    filesCount: parsed.files.length,
    packageUri: `global:${parsed.skillName}`,
    note: '技能包已上传，可在 Worker 详情对话框中分发',
  });
}

export function registerSkills(ctx: MockContext): void {
  ctx.api.get(`${WORKER}/skills`, (c) => listSkills(ctx, c), {
    name: 'workerRuntime.skills.list',
  });
  ctx.api.post(`${WORKER}/skills`, (c) => uploadWorkerSkill(ctx, c), {
    name: 'workerRuntime.skills.upload',
  });
  ctx.api.post(`${BASE}/packages`, (c) => uploadPackage(ctx, c), {
    name: 'workerRuntime.packages.upload',
  });
}
