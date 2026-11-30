import type { MockContext } from '../../../context';
import type { Ctx, Handler } from '../../../types';
import type { Outcome } from './millforge-build';

import { Buffer } from 'node:buffer';

import { methodNotAllowed } from '../../../http/registrar';
import { json, query, readJson } from '../../../http/respond';
import {
  importedPackIndex,
  MILLFORGE_REPO,
  packNameOf,
  resolveSourceUrl,
  seedPackFiles,
  sha256,
} from '../../../state/slices/catalog/seed-millforge';
import { isRecord } from '../../../types';
import { compile, inject, preflight, rollback } from './millforge-build';
import { iso, proxied, PROXY_HEADERS, settle, upstreamError } from './store';

const PREFIX = '/api/agentteams/millforge/';
const CHANNELS: ReadonlySet<string> = new Set(['alpha', 'beta', 'stable']);
const SOURCE_KINDS: ReadonlySet<string> = new Set(['gitcode', 'github']);
/** 源 `PACK_RE`：仓库 slug，不能全是点。 */
const PACK_PATTERN = /^(?!\.+$)[\w.-]+$/;

/** 源 `resolveRule` 的白名单：`<METHOD> <路径>` → 是否写操作。 */
const RULES: Readonly<Record<string, { mutates: boolean }>> = {
  'GET source': { mutates: false },
  'PUT source': { mutates: true },
  'GET packs': { mutates: false },
  'GET injections': { mutates: false },
  'POST import': { mutates: true },
  'POST compile': { mutates: false },
  'POST inject': { mutates: true },
  'POST rollback': { mutates: true },
  'POST prompt': { mutates: false },
  'POST parse-team-json': { mutates: false },
  'POST inject/preflight': { mutates: false },
};

const ok = (body: unknown): Outcome => ({ status: 200, body });
const fail = (status: number, error: string): Outcome => ({
  status,
  body: { error },
});

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** catch-all 的路径段（已解码；解码失败的段原样保留）。 */
function restOf(c: Ctx): string[] {
  const path = c.get('apiPath') ?? c.req.path;
  if (!path.startsWith(PREFIX)) return [];
  return path
    .slice(PREFIX.length)
    .split('/')
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
}

function ruleKey(method: string, rest: string[]): string {
  // `packs/<pack>/file` 是唯一带变量段的端点。
  if (rest.length === 3 && rest[0] === 'packs' && rest[2] === 'file') {
    return method === 'GET' ? 'GET packs/*/file' : '';
  }
  return `${method} ${rest.join('/')}`;
}

/** 粘贴的 team.json 可能包在 LLM 回复里：取第一个 `{` 到最后一个 `}`。 */
function parseTeamJson(raw: string): Outcome {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  let team: unknown;
  try {
    team = JSON.parse(raw.slice(start, end + 1)) as unknown;
  } catch {
    team = undefined;
  }
  if (start === -1 || !isRecord(team)) {
    return ok({ ok: false, errors: [{ path: '', message: 'invalid JSON' }] });
  }
  const errors: { message: string; path: string }[] = [];
  if (textOf(team.name).trim() === '') {
    errors.push({ path: 'name', message: 'required' });
  }
  const roles: unknown = team.roles;
  if (!Array.isArray(roles) || roles.length === 0) {
    errors.push({ path: 'roles', message: 'required' });
  } else {
    for (const [index, role] of (roles as unknown[]).entries()) {
      if (!isRecord(role) || textOf(role.role).trim() === '') {
        errors.push({ path: `roles.${index}.role`, message: 'required' });
      }
    }
  }
  return errors.length > 0 ? ok({ ok: false, errors }) : ok({ ok: true, team });
}

export function registerMillforge(ctx: MockContext): void {
  const { state } = ctx;

  // §9.3 发布索引：Controller 路由（薄代理）。必须先于下面的 catch-all 注册。
  ctx.api.get(
    '/api/agentteams/millforge/index',
    (c) => {
      const down = ctx.controllerDown(c);
      if (down) return down;
      const forge = state.catalog.millforge;
      // 旧 Controller 没有这个端点 → UI「控制器不支持」。
      if (!forge.indexSupported) {
        return upstreamError(c, 404, '404 page not found');
      }
      const channel = query(c, 'channel') ?? 'beta';
      if (!CHANNELS.has(channel)) {
        return upstreamError(c, 400, `invalid channel: ${channel}`);
      }
      const source = query(c, 'source') ?? 'github';
      if (!SOURCE_KINDS.has(source)) {
        return upstreamError(c, 400, `invalid source: ${source}`);
      }
      return proxied(c, {
        schema: 1,
        channel,
        source,
        repo: query(c, 'repo') ?? MILLFORGE_REPO,
        fetched_at: iso(ctx.clock.now()),
        modules: forge.index[channel] ?? {},
      });
    },
    { name: 'millforge.index', audit: 'proxy' },
  );

  const putSource = (body: unknown): Outcome => {
    const { source } = state.catalog.millforge;
    if (!isRecord(body)) return fail(400, 'invalid request body');
    if (body.kind !== undefined && !SOURCE_KINDS.has(textOf(body.kind))) {
      return fail(400, 'kind must be github or gitcode');
    }
    if (typeof body.kind === 'string') source.kind = body.kind;
    if (typeof body.repo === 'string' && body.repo.trim() !== '') {
      source.repo = body.repo.trim();
    }
    if (typeof body.custom_url === 'string') {
      source.custom_url = body.custom_url.trim();
    }
    source.resolved_url = resolveSourceUrl(
      source.kind,
      source.repo,
      source.custom_url,
    );
    return ok(source);
  };

  /** 整包覆盖导入：按当前 source 新增或替换同名包。 */
  const importPack = (body: unknown): Outcome => {
    const forge = state.catalog.millforge;
    const ref = (isRecord(body) ? textOf(body.ref).trim() : '') || 'main';
    const url = forge.source.resolved_url;
    const pack = packNameOf(url);
    const now = ctx.clock.now();
    const files = seedPackFiles();
    const entry = {
      pack,
      meta: {
        url,
        ref,
        commit: sha256(`${url}@${ref}@${now}`).slice(0, 13),
        imported_at: iso(now),
      },
      index: importedPackIndex(),
      parse_error: null,
    };
    const at = forge.packs.findIndex((item) => item.pack === pack);
    if (at === -1) forge.packs.push(entry);
    else forge.packs[at] = entry;
    forge.packFiles[pack] = files;
    return ok({
      ok: true,
      pack,
      url,
      ref,
      commit: entry.meta.commit,
      files: Object.keys(files).length,
      has_compiler: true,
      has_core: true,
    });
  };

  const packFile = (c: Ctx, pack: string): Outcome => {
    const files = state.catalog.millforge.packFiles[pack];
    if (!files) return fail(404, `pack not found: ${pack}`);
    const path = query(c, 'path');
    if (path === undefined) return fail(400, 'path is required');
    const content = files[path];
    if (content === undefined) return fail(404, `file not found: ${path}`);
    return ok({
      pack,
      path,
      size: Buffer.byteLength(content, 'utf8'),
      content,
    });
  };

  const prompt = (body: unknown): Outcome => {
    const pack = isRecord(body) ? textOf(body.pack) : '';
    const form = isRecord(body) && isRecord(body.form) ? body.form : {};
    const lines = [
      `# 千锻自定义团队提示词（模板包 ${pack}）`,
      '请根据下面的信息输出一个 team.json（字段：name、roles[].role）。',
      `- 团队名：${textOf(form.team_name)}`,
      `- 成员构成：${textOf(form.members)}`,
      `- 任务类型：${textOf(form.task_types)}`,
      `- 运行时：${textOf(form.runtime)}`,
      `- 痛点：${textOf(form.pains)}`,
    ];
    return ok({ ok: true, pack, prompt: lines.join('\n') });
  };

  const dispatch = async (c: Ctx, key: string, rest: string[]) => {
    const forge = state.catalog.millforge;
    switch (key) {
      case 'GET injections': {
        return ok({ injections: forge.injections });
      }
      case 'GET packs': {
        return ok({ packs: forge.packs });
      }
      case 'GET packs/*/file': {
        return packFile(c, rest[1] ?? '');
      }
      case 'GET source': {
        return ok(forge.source);
      }
      case 'POST compile': {
        return compile(ctx, await readJson(c));
      }
      case 'POST import': {
        return importPack(await readJson(c));
      }
      case 'POST inject': {
        return inject(ctx, await readJson(c));
      }
      case 'POST inject/preflight': {
        return preflight(ctx, await readJson(c));
      }
      case 'POST parse-team-json': {
        const body = await readJson(c);
        return parseTeamJson(isRecord(body) ? textOf(body.text) : '');
      }
      case 'POST prompt': {
        return prompt(await readJson(c));
      }
      case 'POST rollback': {
        return rollback(ctx, await readJson(c));
      }
      case 'PUT source': {
        return putSource(await readJson(c));
      }
      default: {
        return fail(400, '不支持的千锻端点');
      }
    }
  };

  // §9.4 connector 域：BFF 本地的白名单转发（不是 `proxyToAgentTeams`，不记代理审计）。
  const connector: Handler = async (c) => {
    const rest = restOf(c);
    // 源里静态段 `millforge/index/route.ts`（只导出 GET）压过 `[...path]`：
    // 对它的 PUT / POST 到不了这条通配路由，Next 直接回 405。
    if (rest.length === 1 && rest[0] === 'index') return methodNotAllowed();
    const key = ruleKey(c.req.method, rest);
    const rule = key === 'GET packs/*/file' ? { mutates: false } : RULES[key];
    if (!rule) return json(c, { error: '不支持的千锻端点' }, 400);
    const packSegment = rest[0] === 'packs' ? rest[1] : undefined;
    if (packSegment !== undefined && !PACK_PATTERN.test(packSegment)) {
      return json(c, { error: '非法模板包名' }, 400);
    }
    if (rule.mutates) {
      const denied = ctx.rbac.levelOnly(
        c,
        'update',
        'millforge',
        rest.join('/'),
      );
      if (denied) return denied;
    }
    if (!state.catalog.millforge.connectorReachable) {
      return json(
        c,
        {
          error: '工作台插件 connector 不可达（AGENTTEAMS_MILLFORGE_URL）',
          detail: 'fetch failed',
        },
        503,
      );
    }
    settle(ctx);
    const outcome = await dispatch(c, key, rest);
    return json(c, outcome.body, outcome.status, PROXY_HEADERS);
  };

  const path = '/api/agentteams/millforge/:rest{.+}';
  ctx.api.get(path, connector, { name: 'millforge.connector.read' });
  ctx.api.put(path, connector, { name: 'millforge.connector.put' });
  ctx.api.post(path, connector, { name: 'millforge.connector.post' });
}
