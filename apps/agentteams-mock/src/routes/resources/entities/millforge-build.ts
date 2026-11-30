import type { MockContext } from '../../../context';
import type {
  MillforgeBuild,
  MillforgeInjectEntry,
  MillforgeInjection,
  MillforgeRole,
} from '../../../state/slices/catalog';
import type { JsonObject } from '../../../types';

import { sha256 } from '../../../state/slices/catalog/seed-millforge';
import { isRecord } from '../../../types';
import {
  addWorker,
  iso,
  isRemoving,
  membersOf,
  teamTable,
  workerTable,
} from './store';

/** connector 端点的结果：状态码 + JSON 体（路由层统一加防缓存头）。 */
export interface Outcome {
  body: unknown;
  status: number;
}

const ok = (body: unknown): Outcome => ({ status: 200, body });
const fail = (status: number, error: string): Outcome => ({
  status,
  body: { error },
});

const HISTORY_LIMIT = 50;
const NEW_WORKER_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ROLE_KINDS: ReadonlySet<string> = new Set([
  'coordinator',
  'critic',
  'leader',
  'worker',
]);

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function countOf(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) return fallback;
  return Math.min(8, Math.max(0, value));
}

function roleIds(base: string, total: number): string[] {
  return Array.from({ length: total }, (_, index) =>
    index === 0 ? base : `${base}-${index + 1}`,
  );
}

function makeRole(
  role: string,
  kind: string,
  heading: string,
  context: { lang: string; pack: string; team: string },
): MillforgeRole {
  const soul = `# ${heading} SOUL\n\n- team: ${context.team}\n- role: ${role}\n- pack: ${context.pack}\n- lang: ${context.lang}\n`;
  return {
    role,
    kind,
    lines: kind === 'leader' ? 100 : 90,
    budget: 200,
    budget_ok: true,
    soul_sha256: sha256(soul),
    soul,
  };
}

function templateRoles(
  template: JsonObject,
  context: { lang: string; pack: string; team: string },
): MillforgeRole[] {
  const members = isRecord(template.members) ? template.members : {};
  const roles: MillforgeRole[] = [];
  for (const id of roleIds('lead-role', countOf(members.leader, 1))) {
    roles.push(makeRole(id, 'leader', 'LEAD', context));
  }
  for (const id of roleIds('worker-role', countOf(members.workers, 2))) {
    roles.push(makeRole(id, 'worker', 'WORKER', context));
  }
  for (const id of roleIds('critic-role', countOf(members.critic, 0))) {
    roles.push(makeRole(id, 'critic', 'CRITIC', context));
  }
  return roles;
}

function customRoles(
  teamJson: JsonObject,
  context: { lang: string; pack: string; team: string },
): MillforgeRole[] {
  const list: unknown = teamJson.roles;
  if (!Array.isArray(list)) return [];
  const roles: MillforgeRole[] = [];
  for (const item of list as unknown[]) {
    if (!isRecord(item)) continue;
    const id = textOf(item.role).trim();
    if (id === '' || roles.some((role) => role.role === id)) continue;
    let kind = textOf(item.kind);
    if (!ROLE_KINDS.has(kind)) kind = roles.length === 0 ? 'leader' : 'worker';
    roles.push(makeRole(id, kind, id.toUpperCase(), context));
  }
  return roles;
}

/**
 * `POST /millforge/compile`。团队名的两个测试后缀：
 * `-fail` → 422 编译失败；`-overbudget` → 第一个角色超预算（注入按钮禁用）。
 */
export function compile(ctx: MockContext, body: unknown): Outcome {
  const forge = ctx.state.catalog.millforge;
  if (!isRecord(body)) return fail(400, 'invalid request body');
  const pack = textOf(body.pack);
  const team = textOf(body.team).trim();
  const lang = textOf(body.lang) || 'zh';
  if (pack === '' || team === '')
    return fail(400, 'pack and team are required');
  const template = isRecord(body.template) ? body.template : undefined;
  const teamJson = isRecord(body.team_json) ? body.team_json : undefined;
  if ((template === undefined) === (teamJson === undefined)) {
    return fail(400, 'exactly one of template / team_json is required');
  }
  const entry = forge.packs.find((item) => item.pack === pack);
  if (!entry) return fail(404, `pack not found: ${pack}`);
  if (!entry.index) {
    return {
      status: 422,
      body: {
        stage: 'index',
        error: 'pack INDEX is not usable',
        stderr_tail: entry.parse_error ?? '',
      },
    };
  }
  if (team.endsWith('-fail')) {
    return {
      status: 422,
      body: { stage: 'compile', error: 'boom', stderr_tail: 'line1' },
    };
  }

  const context = { team, pack, lang };
  const roles = template
    ? templateRoles(template, context)
    : customRoles(teamJson ?? {}, context);
  const first = roles[0];
  if (!first) {
    return {
      status: 422,
      body: { stage: 'validate', error: 'team has no roles', stderr_tail: '' },
    };
  }
  if (team.endsWith('-overbudget')) {
    first.lines = 260;
    first.budget_ok = false;
  }

  const build: MillforgeBuild = {
    ok: true,
    build_id: `b-${forge.nextBuildId}`,
    pack,
    team,
    lang,
    source: template ? 'template' : 'custom',
    roles,
    fragments: ['core/baseline'],
    spawn_specs: [],
    provenance: { millforge: true },
  };
  forge.nextBuildId += 1;
  forge.builds[build.build_id] = build;
  return ok(build);
}

interface Target {
  current: string;
  error?: string;
  role?: MillforgeRole;
  roleId: string;
  state: 'differs' | 'empty' | 'error' | 'same';
  worker: string;
}

/** 把 `mapping`（role_id → Worker 名）逐项对到 build 的角色与 Worker 当前的 SOUL。 */
function resolveTargets(
  ctx: MockContext,
  build: MillforgeBuild,
  mapping: unknown,
): Target[] {
  const { state } = ctx;
  const workers = workerTable(state);
  const out: Target[] = [];
  if (!isRecord(mapping)) return out;
  for (const [roleId, value] of Object.entries(mapping)) {
    const worker = textOf(value).trim();
    if (worker === '') continue;
    const role = build.roles.find((item) => item.role === roleId);
    const current = state.resources.souls[worker] ?? '';
    const target: Target = { roleId, worker, current, state: 'same' };
    if (role) target.role = role;
    if (!role) {
      target.state = 'error';
      target.error = `unknown role ${roleId}`;
    } else if (!workers[worker] || isRemoving(state, worker)) {
      target.state = 'error';
      target.error = `worker ${worker} not found`;
    } else if (current === '') {
      target.state = 'empty';
    } else if (current !== role.soul) {
      target.state = 'differs';
    }
    out.push(target);
  }
  return out;
}

function findBuild(ctx: MockContext, body: JsonObject): MillforgeBuild | null {
  return ctx.state.catalog.millforge.builds[textOf(body.build_id)] ?? null;
}

/** `POST /millforge/inject/preflight`：只读，报告每个目标的 SOUL 现状。 */
export function preflight(ctx: MockContext, body: unknown): Outcome {
  if (!isRecord(body)) return fail(400, 'invalid request body');
  const build = findBuild(ctx, body);
  if (!build) return fail(404, 'build not found');
  const targets = resolveTargets(ctx, build, body.mapping).map((target) => {
    const row: JsonObject = {
      worker: target.worker,
      role_id: target.roleId,
      state: target.state,
      prev_len: target.current.length,
      prev_head: target.current.slice(0, 80),
    };
    if (target.current !== '') row.prev_sha256 = sha256(target.current);
    if (target.role) row.new_sha256 = target.role.soul_sha256;
    if (target.error) row.error = target.error;
    return row;
  });
  return ok({
    build_id: build.build_id,
    targets,
    conflict_count: targets.filter((row) => row.state === 'differs').length,
  });
}

function record(
  ctx: MockContext,
  entry: Omit<MillforgeInjection, 'at' | 'id'>,
): void {
  const forge = ctx.state.catalog.millforge;
  forge.injections.unshift({
    id: `i-${forge.nextInjectionId}`,
    at: iso(ctx.clock.now()),
    ...entry,
  });
  forge.nextInjectionId += 1;
  forge.injections.splice(HISTORY_LIMIT);
}

/** 把一个目标的 SOUL 写进去；覆盖前留备份（rollback 用）。 */
function writeSoul(ctx: MockContext, target: Target): MillforgeInjectEntry {
  const base = { worker: target.worker, role_id: target.roleId };
  const { role } = target;
  if (target.state === 'error' || !role) {
    return { ...base, status: 'error', error: target.error ?? 'unknown role' };
  }
  if (target.state === 'same') {
    return { ...base, status: 'unchanged', mode: 'unchanged' };
  }
  const slice = ctx.state.resources;
  slice.souls[target.worker] = role.soul;
  if (target.state === 'empty') {
    return { ...base, status: 'ok', verified: true, mode: 'apply' };
  }
  slice.soulBackups[target.worker] = {
    soul: target.current,
    at: iso(ctx.clock.now()),
  };
  return {
    ...base,
    status: 'ok',
    verified: true,
    mode: 'overwrite',
    prev_sha256: sha256(target.current),
  };
}

/** 新建模式：按 `create_workers` 建 Worker；团队存在就直接入队。 */
function createWorkers(
  ctx: MockContext,
  build: MillforgeBuild,
  body: JsonObject,
): MillforgeInjectEntry[] {
  const { state } = ctx;
  const list: unknown = body.create_workers;
  if (!Array.isArray(list)) return [];
  const team = textOf(body.team);
  const joins = teamTable(state)[team] !== undefined;
  const out: MillforgeInjectEntry[] = [];
  for (const item of list as unknown[]) {
    if (!isRecord(item)) continue;
    const name = textOf(item.name);
    const base = { name, role_id: textOf(item.role_id) };
    const role = build.roles.find((entry) => entry.role === base.role_id);
    if (!NEW_WORKER_NAME.test(name)) {
      out.push({ ...base, status: 'error', error: 'invalid worker name' });
    } else if (workerTable(state)[name]) {
      out.push({
        ...base,
        status: 'error',
        error: `worker ${name} already exists`,
      });
    } else if (role) {
      // 一个团队只能有一个负责人：已有负责人时新来的一律当普通成员。
      const hasLeader = membersOf(state, team).some(
        (worker) => worker.role === 'team_leader',
      );
      let memberRole = '';
      if (joins) {
        memberRole =
          item.role === 'team_leader' && !hasLeader ? 'team_leader' : 'worker';
      }
      addWorker(ctx, {
        name,
        runtime: textOf(item.runtime) || 'qwenpaw',
        model: textOf(item.model),
        soul: body.apply_soul === false ? '' : role.soul,
        team: joins ? team : '',
        role: memberRole,
      });
      out.push({ ...base, status: 'ok', verified: true, mode: 'apply' });
    } else {
      out.push({
        ...base,
        status: 'error',
        error: `unknown role ${base.role_id}`,
      });
    }
  }
  return out;
}

/** `POST /millforge/inject`：HTTP 200 + `partial` 如实回报逐项成败。 */
export function inject(ctx: MockContext, body: unknown): Outcome {
  if (!isRecord(body)) return fail(400, 'invalid request body');
  const build = findBuild(ctx, body);
  if (!build) return fail(404, 'build not found');
  if (build.roles.some((role) => !role.budget_ok)) {
    return fail(422, 'budget check failed');
  }
  const applySoul = body.apply_soul !== false;
  const targets = applySoul ? resolveTargets(ctx, build, body.mapping) : [];
  if (
    body.overwrite !== true &&
    targets.some((target) => target.state === 'differs')
  ) {
    return fail(409, 'soul differs; overwrite required');
  }

  const created = createWorkers(ctx, build, body);
  const souls = targets.map((target) => writeSoul(ctx, target));
  // 核心 skill 只发给真正落地的目标（失败的条目不算）。
  const assigned = [...souls, ...created]
    .filter((entry) => entry.status !== 'error')
    .map((entry) => entry.worker ?? entry.name ?? '')
    .filter((name) => name !== '');
  const coreSkill =
    body.core_skill === true
      ? { status: 'ok', skill: 'millforge-core', assigned }
      : { status: 'skipped' };
  const result = {
    build_id: build.build_id,
    team: textOf(body.team),
    partial: [...souls, ...created].some((entry) => entry.status === 'error'),
    souls,
    created,
    core_skill: coreSkill,
  };
  record(ctx, result);
  return ok({ ok: true, ...result });
}

/** `POST /millforge/rollback`：恢复最近一次覆盖前的 SOUL。 */
export function rollback(ctx: MockContext, body: unknown): Outcome {
  const slice = ctx.state.resources;
  const worker = isRecord(body) ? textOf(body.worker) : '';
  const backup = slice.soulBackups[worker];
  if (!backup || !workerTable(ctx.state)[worker]) return fail(404, 'no backup');
  slice.souls[worker] = backup.soul;
  Reflect.deleteProperty(slice.soulBackups, worker);
  record(ctx, {
    build_id: '',
    team: workerTable(ctx.state)[worker]?.team ?? '',
    partial: false,
    souls: [
      { worker, role_id: '', status: 'ok', verified: true, mode: 'rollback' },
    ],
    created: [],
    core_skill: { status: 'skipped' },
  });
  return ok({
    ok: true,
    worker,
    restored_sha256: sha256(backup.soul),
    backup_at: backup.at,
    verified: true,
  });
}
