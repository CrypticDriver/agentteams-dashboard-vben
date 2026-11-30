import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  must,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { toast } from '@/core/toast';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import MillforgeDialog from './millforge-dialog.vue';
import MillforgeEntryCard from './millforge-entry-card.vue';

// 转写新增的用例（原版没有）：「保存后实际生效」与只读门控。
// 真实的 agentteamsApi / hooks / 组件，只把 fetch 换成一个有状态的假服务端
// （行为照 apps/agentteams-mock 的千锻与插件路由写）。每条用例断言：
//   1. 写请求的方法 / 路径 / 请求体；
//   2. 成功后的状态更新或重新读取（界面与假服务端里的数据都是新值）；
//   3. 失败分支的提示，且没有留下半截状态。
// toast 换成间谍（提示文案即断言对象），其余不 mock。

vi.mock('@/core/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

type Json = Record<string, unknown>;

interface Call {
  body?: Json;
  method: string;
  path: string;
  search: string;
}

interface Role {
  budget: number;
  budget_ok: boolean;
  kind: string;
  lines: number;
  role: string;
  soul: string;
  soul_sha256: string;
}

interface Build extends Json {
  build_id: string;
  roles: Role[];
}

interface Plugin {
  enabled: boolean;
  id: string;
  loaded: boolean;
  version: string;
}

interface InjectEntry {
  error?: string;
  mode?: string;
  name?: string;
  prev_sha256?: string;
  role_id: string;
  status: string;
  verified?: boolean;
  worker?: string;
}

interface FakeServer {
  builds: Record<string, Build>;
  calls: Call[];
  /** `<METHOD> <路径>` → 固定回这个错误（模拟失败分支）。 */
  failures: Map<string, { body: unknown; status: number }>;
  /** 发布索引：通道 → modules。 */
  index: Record<string, Json>;
  injections: Json[];
  managerPlugins: Record<string, Plugin[]>;
  managers: Json[];
  nextBuild: number;
  nextInjection: number;
  /** true = 编译出的第一个角色超预算。 */
  overBudget: boolean;
  packs: Json[];
  soulBackups: Record<string, string>;
  souls: Record<string, string>;
  source: {
    custom_url: string;
    kind: string;
    repo: string;
    resolved_url: string;
  };
  teams: Json[];
  workerPlugins: Record<string, Plugin[]>;
  workers: Json[];
}

const API = '/api/agentteams';
const FORGE = `${API}/millforge`;
const AT = '2026-11-30T00:00:00.000Z';
const WORKER_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

const PACK_INDEX = {
  skeletons: [{ id: 'leader', file: 'skeletons/leader.md' }],
  industry: [
    { id: 'software', file: 'industry/software.md' },
    { id: 'finance', file: 'industry/finance.md' },
  ],
  domain: [
    { id: 'frontend', file: 'domain/frontend.md', industry: 'software' },
    { id: 'backend', file: 'domain/backend.md', industry: 'software' },
    { id: 'risk', file: 'domain/risk.md', industry: 'finance' },
  ],
  fragments: [],
  teams: [
    {
      id: 'web-squad',
      name: 'Web 小队',
      industry: 'software',
      members: { leader: '1', workers: '3', critic: '1' },
      domains: 'frontend,backend',
      source: '',
      experimental: '',
    },
  ],
};

const PACK_FILES: Record<string, string> = {
  'skeletons/leader.md': '# leader 骨架',
  'industry/software.md': '# software 行业基线',
  'industry/finance.md': '# finance 行业基线',
};

function workerRow(name: string, role: string): Json {
  return {
    name,
    phase: 'Running',
    state: 'Running',
    containerManaged: true,
    model: `${name}-model`,
    runtime: 'qwenpaw',
    image: 'img:latest',
    containerState: 'running',
    matrixUserID: `@${name}:server`,
    roomID: `!${name}:server`,
    message: '',
    team: 'alpha',
    role,
    skills: [],
    mcpServers: [],
  };
}

function plugin(id: string, version: string): Plugin {
  return { id, version, loaded: true, enabled: true };
}

function artifact(name: string): Json {
  return { artifacts: [{ name: `${name}.zip`, sha256: name }] };
}

function packEntry(url: string, ref: string): Json {
  return {
    pack: 'millforge',
    meta: { url, ref, commit: 'abc1234def567', imported_at: AT },
    index: PACK_INDEX,
    parse_error: null,
  };
}

function createServer(options: { imported?: boolean } = {}): FakeServer {
  const url = 'https://github.com/LUOSENGWA/millforge.git';
  return {
    builds: {},
    calls: [],
    failures: new Map(),
    index: {
      beta: {
        teamharness: {
          kind: 'plugin',
          latest: '0.2.0',
          versions: { '0.1.0': artifact('a'), '0.2.0': artifact('b') },
        },
      },
      alpha: {
        teamharness: {
          kind: 'plugin',
          latest: '0.3.0-alpha.1',
          versions: {
            '0.2.0': artifact('b'),
            '0.3.0-alpha.1': artifact('c'),
          },
        },
      },
      stable: {},
    },
    injections: [],
    managerPlugins: { 'manager-a': [plugin('teamharness', '0.1.0')] },
    managers: [{ name: 'manager-a', phase: 'Running', state: 'Running' }],
    nextBuild: 1,
    nextInjection: 1,
    overBudget: false,
    packs: options.imported === false ? [] : [packEntry(url, 'main')],
    soulBackups: {},
    souls: {},
    source: {
      kind: 'github',
      repo: 'LUOSENGWA/millforge',
      custom_url: '',
      resolved_url: url,
    },
    teams: [
      {
        name: 'alpha',
        teamName: 'Alpha',
        phase: 'Active',
        description: '',
        admin: null,
        humanMembers: [],
        leaderName: 'lead',
        leaderHeartbeat: null,
        workerIdleTimeout: '720m',
        teamRoomID: '!team:server',
        leaderDMRoomID: '!dm:server',
        leaderReady: true,
        readyWorkers: 3,
        totalWorkers: 3,
        message: '',
        peerMentions: true,
        workerNames: ['w1', 'w2'],
        workerExposedPorts: {},
      },
    ],
    workerPlugins: {
      lead: [plugin('teamharness', '0.1.0')],
      w1: [plugin('teamharness', '0.1.0')],
      w2: [plugin('teamharness', '0.1.0')],
    },
    workers: [
      workerRow('lead', 'team_leader'),
      workerRow('w1', 'worker'),
      workerRow('w2', 'worker'),
    ],
  };
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function fail(status: number, error: string): Response {
  return json({ error }, status);
}

function isJson(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 稳定的假摘要（64 位十六进制），只要求同文同值、异文异值。 */
function fakeSha(text: string): string {
  let hash = 7;
  for (const char of text) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 4_294_967_291;
  }
  return hash.toString(16).padStart(8, '0').repeat(8);
}

function resolveUrl(source: FakeServer['source']): string {
  if (source.custom_url !== '') return source.custom_url;
  const host = source.kind === 'gitcode' ? 'gitcode.com' : 'github.com';
  return `https://${host}/${source.repo}.git`;
}

function roleIds(base: string, total: unknown, fallback: number): string[] {
  const count = typeof total === 'number' ? total : fallback;
  return Array.from({ length: count }, (_, index) =>
    index === 0 ? base : `${base}-${index + 1}`,
  );
}

function makeRole(
  role: string,
  kind: string,
  heading: string,
  context: { lang: string; pack: string; team: string },
): Role {
  const soul = `# ${heading} SOUL\n\n- team: ${context.team}\n- role: ${role}\n- pack: ${context.pack}\n- lang: ${context.lang}\n`;
  return {
    role,
    kind,
    lines: kind === 'leader' ? 100 : 90,
    budget: 200,
    budget_ok: true,
    soul_sha256: fakeSha(soul),
    soul,
  };
}

function compile(server: FakeServer, body: Json): Response {
  const pack = textOf(body.pack);
  const team = textOf(body.team);
  const lang = textOf(body.lang) || 'zh';
  if (!server.packs.some((entry) => entry.pack === pack)) {
    return fail(404, `pack not found: ${pack}`);
  }
  const context = { team, pack, lang };
  const roles: Role[] = [];
  if (isJson(body.template)) {
    const members = isJson(body.template.members) ? body.template.members : {};
    for (const id of roleIds('lead-role', members.leader, 1)) {
      roles.push(makeRole(id, 'leader', 'LEAD', context));
    }
    for (const id of roleIds('worker-role', members.workers, 2)) {
      roles.push(makeRole(id, 'worker', 'WORKER', context));
    }
    for (const id of roleIds('critic-role', members.critic, 0)) {
      roles.push(makeRole(id, 'critic', 'CRITIC', context));
    }
  } else if (isJson(body.team_json) && Array.isArray(body.team_json.roles)) {
    for (const item of body.team_json.roles as unknown[]) {
      if (!isJson(item)) continue;
      const id = textOf(item.role);
      const kind =
        textOf(item.kind) || (roles.length === 0 ? 'leader' : 'worker');
      roles.push(makeRole(id, kind, id.toUpperCase(), context));
    }
  }
  const first = roles[0];
  if (!first) {
    return json(
      { stage: 'validate', error: 'team has no roles', stderr_tail: '' },
      422,
    );
  }
  if (server.overBudget) {
    first.lines = 260;
    first.budget_ok = false;
  }
  const build: Build = {
    ok: true,
    build_id: `b-${server.nextBuild}`,
    pack,
    team,
    lang,
    source: isJson(body.template) ? 'template' : 'custom',
    roles,
    fragments: ['core/baseline'],
    spawn_specs: [],
    provenance: { millforge: true },
  };
  server.nextBuild += 1;
  server.builds[build.build_id] = build;
  return json(build);
}

interface Target {
  current: string;
  error?: string;
  role?: Role;
  roleId: string;
  state: 'differs' | 'empty' | 'error' | 'same';
  worker: string;
}

function resolveTargets(
  server: FakeServer,
  build: Build,
  mapping: unknown,
): Target[] {
  const out: Target[] = [];
  if (!isJson(mapping)) return out;
  for (const [roleId, value] of Object.entries(mapping)) {
    const worker = textOf(value).trim();
    if (worker === '') continue;
    const role = build.roles.find((item) => item.role === roleId);
    const current = server.souls[worker] ?? '';
    const target: Target = { roleId, worker, current, state: 'same' };
    if (role) target.role = role;
    if (!role) {
      target.state = 'error';
      target.error = `unknown role ${roleId}`;
    } else if (!server.workers.some((item) => item.name === worker)) {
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

function preflight(server: FakeServer, body: Json): Response {
  const build = server.builds[textOf(body.build_id)];
  if (!build) return fail(404, 'build not found');
  const targets = resolveTargets(server, build, body.mapping).map((target) => ({
    worker: target.worker,
    role_id: target.roleId,
    state: target.state,
    prev_len: target.current.length,
    prev_head: target.current.slice(0, 80),
    ...(target.current === '' ? {} : { prev_sha256: fakeSha(target.current) }),
    ...(target.role ? { new_sha256: target.role.soul_sha256 } : {}),
    ...(target.error ? { error: target.error } : {}),
  }));
  return json({
    build_id: build.build_id,
    targets,
    conflict_count: targets.filter((row) => row.state === 'differs').length,
  });
}

function record(server: FakeServer, entry: Json) {
  server.injections.unshift({
    id: `i-${server.nextInjection}`,
    at: AT,
    ...entry,
  });
  server.nextInjection += 1;
  server.injections.splice(50);
}

function writeSoul(server: FakeServer, target: Target): InjectEntry {
  const base = { worker: target.worker, role_id: target.roleId };
  const { role } = target;
  if (target.state === 'error' || !role) {
    return { ...base, status: 'error', error: target.error ?? 'unknown role' };
  }
  if (target.state === 'same') {
    return { ...base, status: 'unchanged', mode: 'unchanged' };
  }
  server.souls[target.worker] = role.soul;
  if (target.state === 'empty') {
    return { ...base, status: 'ok', verified: true, mode: 'apply' };
  }
  server.soulBackups[target.worker] = target.current;
  return {
    ...base,
    status: 'ok',
    verified: true,
    mode: 'overwrite',
    prev_sha256: fakeSha(target.current),
  };
}

function createWorkers(
  server: FakeServer,
  build: Build,
  body: Json,
): InjectEntry[] {
  const out: InjectEntry[] = [];
  if (!Array.isArray(body.create_workers)) return out;
  for (const item of body.create_workers as unknown[]) {
    if (!isJson(item)) continue;
    const name = textOf(item.name);
    const base = { name, role_id: textOf(item.role_id) };
    const role = build.roles.find((entry) => entry.role === base.role_id);
    if (!WORKER_NAME.test(name)) {
      out.push({ ...base, status: 'error', error: 'invalid worker name' });
    } else if (server.workers.some((worker) => worker.name === name)) {
      out.push({
        ...base,
        status: 'error',
        error: `worker ${name} already exists`,
      });
    } else if (role) {
      server.workers.push({
        ...workerRow(name, textOf(item.role) || 'worker'),
        model: textOf(item.model),
        runtime: textOf(item.runtime) || 'qwenpaw',
      });
      server.souls[name] = body.apply_soul === false ? '' : role.soul;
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

function inject(server: FakeServer, body: Json): Response {
  const build = server.builds[textOf(body.build_id)];
  if (!build) return fail(404, 'build not found');
  if (build.roles.some((role) => !role.budget_ok)) {
    return fail(422, 'budget check failed');
  }
  const targets =
    body.apply_soul === false
      ? []
      : resolveTargets(server, build, body.mapping);
  if (
    body.overwrite !== true &&
    targets.some((target) => target.state === 'differs')
  ) {
    return fail(409, 'soul differs; overwrite required');
  }
  const created = createWorkers(server, build, body);
  const souls = targets.map((target) => writeSoul(server, target));
  const result = {
    build_id: build.build_id,
    team: textOf(body.team),
    partial: [...souls, ...created].some((entry) => entry.status === 'error'),
    souls,
    created,
    core_skill: { status: 'skipped' },
  };
  record(server, result);
  return json({ ok: true, ...result });
}

function rollback(server: FakeServer, body: Json): Response {
  const worker = textOf(body.worker);
  const backup = server.soulBackups[worker];
  if (backup === undefined) return fail(404, 'no backup');
  server.souls[worker] = backup;
  Reflect.deleteProperty(server.soulBackups, worker);
  record(server, {
    build_id: '',
    team: 'alpha',
    partial: false,
    souls: [
      { worker, role_id: '', status: 'ok', verified: true, mode: 'rollback' },
    ],
    created: [],
    core_skill: { status: 'skipped' },
  });
  return json({
    ok: true,
    worker,
    restored_sha256: fakeSha(backup),
    backup_at: AT,
    verified: true,
  });
}

function parseTeamJson(raw: string): Response {
  let team: unknown;
  try {
    team = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
  } catch {
    team = undefined;
  }
  if (!isJson(team)) {
    return json({ ok: false, errors: [{ path: '', message: 'invalid JSON' }] });
  }
  const errors: { message: string; path: string }[] = [];
  if (textOf(team.name).trim() === '') {
    errors.push({ path: 'name', message: 'required' });
  }
  if (!Array.isArray(team.roles) || team.roles.length === 0) {
    errors.push({ path: 'roles', message: 'required' });
  }
  return errors.length > 0
    ? json({ ok: false, errors })
    : json({ ok: true, team });
}

function putSource(server: FakeServer, body: Json): Response {
  const { source } = server;
  if (
    body.kind !== undefined &&
    body.kind !== 'github' &&
    body.kind !== 'gitcode'
  ) {
    return fail(400, 'kind must be github or gitcode');
  }
  if (typeof body.kind === 'string') source.kind = body.kind;
  if (typeof body.repo === 'string' && body.repo.trim() !== '') {
    source.repo = body.repo.trim();
  }
  if (typeof body.custom_url === 'string') {
    source.custom_url = body.custom_url.trim();
  }
  source.resolved_url = resolveUrl(source);
  return json(source);
}

function importPack(server: FakeServer, body: Json): Response {
  const ref = textOf(body.ref).trim() || 'main';
  const url = server.source.resolved_url;
  const entry = packEntry(url, ref);
  const at = server.packs.findIndex((item) => item.pack === entry.pack);
  if (at === -1) server.packs.push(entry);
  else server.packs[at] = entry;
  return json({
    ok: true,
    pack: entry.pack,
    url,
    ref,
    commit: 'abc1234def567',
    files: Object.keys(PACK_FILES).length,
    has_compiler: true,
    has_core: true,
  });
}

function promptOf(body: Json): Response {
  const form = isJson(body.form) ? body.form : {};
  return json({
    ok: true,
    pack: textOf(body.pack),
    prompt: [
      `# 千锻自定义团队提示词（模板包 ${textOf(body.pack)}）`,
      `- 团队名：${textOf(form.team_name)}`,
      `- 成员构成：${textOf(form.members)}`,
      `- 任务类型：${textOf(form.task_types)}`,
      `- 运行时：${textOf(form.runtime)}`,
      `- 痛点：${textOf(form.pains)}`,
    ].join('\n'),
  });
}

function handleForge(
  server: FakeServer,
  method: string,
  endpoint: string,
  body: Json,
  search: string,
): Response {
  const params = new URLSearchParams(search);
  switch (`${method} ${endpoint}`) {
    case 'GET index': {
      const channel = params.get('channel') ?? 'beta';
      return json({
        schema: 1,
        channel,
        source: params.get('source') ?? 'github',
        repo: 'LUOSENGWA/millforge',
        fetched_at: AT,
        modules: server.index[channel] ?? {},
      });
    }
    case 'GET injections': {
      return json({ injections: server.injections });
    }
    case 'GET packs': {
      return json({ packs: server.packs });
    }
    case 'GET packs/millforge/file': {
      const path = params.get('path') ?? '';
      const content = PACK_FILES[path];
      if (content === undefined) return fail(404, `file not found: ${path}`);
      return json({ pack: 'millforge', path, size: content.length, content });
    }
    case 'GET source': {
      return json(server.source);
    }
    case 'POST compile': {
      return compile(server, body);
    }
    case 'POST import': {
      return importPack(server, body);
    }
    case 'POST inject': {
      return inject(server, body);
    }
    case 'POST inject/preflight': {
      return preflight(server, body);
    }
    case 'POST parse-team-json': {
      return parseTeamJson(textOf(body.text));
    }
    case 'POST prompt': {
      return promptOf(body);
    }
    case 'POST rollback': {
      return rollback(server, body);
    }
    case 'PUT source': {
      return putSource(server, body);
    }
    default: {
      return fail(400, '不支持的千锻端点');
    }
  }
}

/** 按插件 id upsert；返回旧版本（新装为 undefined）。 */
function upsert(
  plugins: Plugin[],
  id: string,
  version: string,
): string | undefined {
  const existing = plugins.find((item) => item.id === id);
  if (!existing) {
    plugins.push(plugin(id, version));
    return undefined;
  }
  const previous = existing.version;
  existing.version = version;
  existing.loaded = true;
  return previous;
}

function teamMemberNames(server: FakeServer, name: string): null | string[] {
  const team = server.teams.find((item) => item.name === name);
  if (!team) return null;
  const workers = Array.isArray(team.workerNames)
    ? (team.workerNames as string[])
    : [];
  return [textOf(team.leaderName), ...workers].filter(
    (member, index, all) => member !== '' && all.indexOf(member) === index,
  );
}

/** Team 的模块视图不单独存：由成员 Worker 的插件清单现算（同模拟服务）。 */
function teamModules(server: FakeServer, name: string): Response {
  const names = teamMemberNames(server, name);
  if (!names) return json({ message: 'team not found' }, 404);
  const modules = new Map<
    string,
    { loaded: boolean; version: string; worker: string }[]
  >();
  for (const worker of names) {
    for (const item of server.workerPlugins[worker] ?? []) {
      const members = modules.get(item.id) ?? [];
      members.push({ worker, version: item.version, loaded: item.loaded });
      modules.set(item.id, members);
    }
  }
  return json({
    team: name,
    modules: [...modules.entries()].map(([module, members]) => {
      const versions: Record<string, number> = {};
      for (const member of members) {
        versions[member.version] = (versions[member.version] ?? 0) + 1;
      }
      return {
        module,
        versions,
        consistent: Object.keys(versions).length === 1,
        members,
      };
    }),
  });
}

function handlePlanes(
  server: FakeServer,
  method: string,
  rest: string,
  body: Json,
): Response {
  if (method === 'GET' && rest === '/teams') return json(server.teams);
  if (method === 'GET' && rest === '/workers') return json(server.workers);
  if (method === 'GET' && rest === '/managers') return json(server.managers);

  const [, plane = '', rawName = '', ...tail] = rest.split('/');
  const name = decodeURIComponent(rawName);
  const action = tail.join('/');
  const version = textOf(body.version);

  if (plane === 'teams') {
    if (method === 'GET' && action === 'modules') {
      return teamModules(server, name);
    }
    if (method === 'POST' && tail[0] === 'modules' && tail[2] === 'install') {
      const names = teamMemberNames(server, name);
      if (!names) return json({ message: 'team not found' }, 404);
      const module = decodeURIComponent(tail[1] ?? '');
      for (const worker of names) {
        upsert((server.workerPlugins[worker] ??= []), module, version);
      }
      return json({ updated: names, target_version: version });
    }
  }
  if (plane === 'workers' || plane === 'managers') {
    const table =
      plane === 'workers' ? server.workerPlugins : server.managerPlugins;
    const plugins = table[name];
    if (!plugins) return json({ message: 'not found' }, 404);
    if (method === 'GET' && action === 'plugins') return json(plugins);
    if (method === 'POST' && action === 'plugins/install') {
      const previous = upsert(plugins, textOf(body.module), version);
      return json({
        installed: true,
        loaded: true,
        ...(plane === 'managers'
          ? { updated: [name], target_version: version }
          : {}),
        ...(previous === undefined || previous === version
          ? {}
          : { previous_version: previous }),
      });
    }
  }
  return fail(404, `unexpected ${method} ${rest}`);
}

function handle(server: FakeServer, call: Call): Response {
  const { body = {}, method, path, search } = call;
  const failure = server.failures.get(`${method} ${path}`);
  if (failure) return json(failure.body, failure.status);
  if (path === '/api/auth/session') {
    return json({ authenticated: true, level: 3 });
  }
  if (path.startsWith(`${FORGE}/`)) {
    return handleForge(
      server,
      method,
      path.slice(FORGE.length + 1),
      body,
      search,
    );
  }
  if (path.startsWith(`${API}/`)) {
    return handlePlanes(server, method, path.slice(API.length), body);
  }
  return fail(404, `unexpected ${method} ${path}`);
}

function stubFetch(server: FakeServer) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : null;
      const url = new URL(
        request ? request.url : String(input),
        'http://localhost',
      );
      const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
      const raw = init?.body ?? (request ? await request.text() : undefined);
      const call: Call = {
        body: typeof raw === 'string' && raw ? JSON.parse(raw) : undefined,
        method,
        path: url.pathname.replace(/\/+$/, ''),
        search: url.search,
      };
      server.calls.push(call);
      return handle(server, call);
    }),
  );
}

function failOn(
  server: FakeServer,
  method: string,
  path: string,
  status: number,
  body: unknown,
) {
  server.failures.set(`${method} ${path}`, { body, status });
}

function callsOf(server: FakeServer, method: string, path: string): Call[] {
  return server.calls.filter(
    (call) => call.method === method && call.path === path,
  );
}

function reads(server: FakeServer, path: string): number {
  return callsOf(server, 'GET', path).length;
}

function writes(server: FakeServer): Call[] {
  return server.calls.filter((call) => call.method !== 'GET');
}

/** 写请求的「方法 路径」清单（顺序即发出顺序）。 */
function writeLog(server: FakeServer): string[] {
  return writes(server).map(
    (call) => `${call.method} ${call.path.slice(API.length)}`,
  );
}

function lastBody(server: FakeServer, method: string, path: string) {
  return callsOf(server, method, path).at(-1)?.body;
}

const wrappers: Array<{ unmount: () => void }> = [];

async function render(
  server: FakeServer,
  options: { canInstall?: boolean; userLevel?: number } = {},
) {
  useAgentTeamsStore.setState({
    userLevel: options.userLevel ?? 3,
    isConnected: true,
  });
  stubFetch(server);
  const onInjected = vi.fn();
  wrappers.push(
    mount(MillforgeDialog, {
      attachTo: document.body,
      props: {
        open: true,
        team: server.teams[0] as unknown as TeamResponse,
        workers: server.workers.slice(0, 3) as unknown as WorkerResponse[],
        canInstall: options.canInstall ?? true,
        'onUpdate:open': () => {},
        onInjected,
      },
      global: {
        plugins: [
          [
            VueQueryPlugin,
            {
              queryClient: new QueryClient({
                defaultOptions: {
                  queries: { retry: false },
                  mutations: { retry: false },
                },
              }),
            },
          ],
        ],
      },
    }),
  );
  // 打开即读三样：源配置、模板包列表、注入历史。
  await vi.waitFor(() => {
    expect(reads(server, `${FORGE}/source`)).toBe(1);
    expect(reads(server, `${FORGE}/packs`)).toBe(1);
    expect(reads(server, `${FORGE}/injections`)).toBe(1);
  });
  await settle();
  return { onInjected };
}

type Matcher = RegExp | string;

function norm(text: null | string | undefined): string {
  return (text ?? '').replaceAll(/\s+/g, ' ').trim();
}

function matches(text: string, matcher: Matcher): boolean {
  return typeof matcher === 'string' ? text === matcher : matcher.test(text);
}

/** 元素自己的文本（直接子文本节点拼起来）。 */
function ownText(el: Element): string {
  return norm(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent)
      .join(''),
  );
}

function allByText(matcher: Matcher, root: ParentNode = document): Element[] {
  return [...root.querySelectorAll('*')].filter((el) => {
    const text = ownText(el);
    return text.length > 0 && matches(text, matcher);
  });
}

/** 恰好一个，否则抛错。 */
function getByText(matcher: Matcher, root: ParentNode = document): Element {
  const found = allByText(matcher, root);
  if (found.length !== 1) {
    throw new Error(`按文本 ${String(matcher)} 找到 ${found.length} 个元素`);
  }
  return found[0] as Element;
}

function findByText(matcher: Matcher, timeout = 1000): Promise<Element> {
  return vi.waitFor(() => getByText(matcher), { timeout });
}

function hasText(matcher: Matcher): boolean {
  return allByText(matcher).length > 0;
}

/** aria-label 或 `<label for>` 关联到的控件，恰好一个。 */
function getByLabel<T extends HTMLElement = HTMLElement>(text: string): T {
  const found = new Set<HTMLElement>();
  for (const el of queryAll('[aria-label]')) {
    if (el.getAttribute('aria-label') === text) found.add(el);
  }
  for (const label of queryAll<HTMLLabelElement>('label')) {
    if (norm(label.textContent) !== text || !label.htmlFor) continue;
    const control = document.querySelector<HTMLElement>(
      `[id="${label.htmlFor}"]`,
    );
    if (control) found.add(control);
  }
  if (found.size !== 1) {
    throw new Error(`按标签「${text}」找到 ${found.size} 个控件`);
  }
  return [...found][0] as T;
}

function findByLabel<T extends HTMLElement = HTMLElement>(
  text: string,
): Promise<T> {
  return vi.waitFor(() => getByLabel<T>(text));
}

/** 按可访问名找按钮：有 aria-label 用 aria-label，否则用文字；恰好一个。 */
function getButton(
  name: Matcher,
  root: ParentNode = document,
): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].filter(
    (el) =>
      (el.getAttribute('role') ?? 'button') === 'button' &&
      matches(el.getAttribute('aria-label') ?? norm(el.textContent), name),
  );
  if (found.length !== 1) {
    throw new Error(`按名字 ${String(name)} 找到 ${found.length} 个按钮`);
  }
  return found[0] as HTMLButtonElement;
}

function getByTestId<T extends HTMLElement = HTMLElement>(id: string): T {
  return must<T>(`[data-testid="${id}"]`);
}

async function switchTab(name: string) {
  const tab = queryAll('[role="tab"]').find(
    (el) => norm(el.textContent) === name,
  );
  if (!tab) throw new Error(`找不到 tab：${name}`);
  userClick(tab);
  await settle(0);
}

async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  typeInto(el, value);
  await settle(0);
}

async function blur(el: HTMLElement) {
  el.dispatchEvent(new FocusEvent('blur'));
  await settle(0);
}

async function setChecked(el: HTMLInputElement, checked: boolean) {
  el.checked = checked;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  await settle(0);
}

function listboxOf(trigger: HTMLElement): HTMLElement {
  return must(`[id="${trigger.getAttribute('aria-controls') ?? ''}"]`);
}

/** 点开一个 Select，选中指定值。 */
async function choose(trigger: HTMLElement, value: string) {
  userClick(trigger);
  await settle();
  const option = listboxOf(trigger).querySelector<HTMLElement>(
    `[role="option"][data-value="${value}"]`,
  );
  if (!option) throw new Error(`下拉里没有选项：${value}`);
  userClick(option);
  await settle();
}

/** 读一个 Select 的候选值与当前值（点开 → 读 → 收起）。 */
async function selectState(trigger: HTMLElement) {
  userClick(trigger);
  await settle();
  const options = [
    ...listboxOf(trigger).querySelectorAll<HTMLElement>('[role="option"]'),
  ];
  const state = {
    value:
      options.find((option) => option.getAttribute('aria-selected') === 'true')
        ?.dataset.value ?? '',
    values: options.map((option) => option.dataset.value),
  };
  userClick(trigger);
  await settle();
  return state;
}

async function selectValue(trigger: HTMLElement) {
  const state = await selectState(trigger);
  return state.value;
}

async function selectValues(trigger: HTMLElement) {
  const state = await selectState(trigger);
  return state.values;
}

/** 当前页面里表格的每一行（单元格文本）。 */
function tableRows(): string[][] {
  return queryAll('tbody tr').map((row) =>
    [...row.querySelectorAll('td')].map((cell) => norm(cell.textContent)),
  );
}

function compileButton(): HTMLButtonElement {
  return getByTestId<HTMLButtonElement>('millforge-compile');
}

/** 点「编译预览」并等编译请求发出、预览落定。 */
async function compileTemplate(server: FakeServer) {
  const before = callsOf(server, 'POST', `${FORGE}/compile`).length;
  await vi.waitFor(() => expect(compileButton().disabled).toBe(false));
  userClick(compileButton());
  await vi.waitFor(() =>
    expect(callsOf(server, 'POST', `${FORGE}/compile`)).toHaveLength(
      before + 1,
    ),
  );
  await settle();
}

async function clickInject() {
  userClick(getByTestId('millforge-inject'));
  await settle();
}

function mappingTrigger(role: string): HTMLElement {
  return must(`[data-testid="millforge-mapping-${role}"] [role="combobox"]`);
}

function domainBox(id: string): HTMLInputElement {
  const label = [
    ...must('[aria-label="领域（domains，多选）"]').querySelectorAll('label'),
  ].find((el) => norm(el.textContent) === id);
  const box = label?.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (!box) throw new Error(`找不到领域：${id}`);
  return box;
}

function moduleRow(module: string): HTMLElement {
  return getByTestId(`module-row-${module}`);
}

async function openModules(server: FakeServer) {
  await switchTab('模块更新');
  await vi.waitFor(() => {
    expect(reads(server, `${FORGE}/index`)).toBe(1);
    expect(reads(server, `${API}/teams/alpha/modules`)).toBe(1);
    expect(moduleRow('teamharness').isConnected).toBe(true);
  });
  await settle();
}

/** 点模块行的动作按钮 → 二次确认弹窗 → 「确认更新」。 */
async function confirmInstall(module: string, action: string, title: string) {
  userClick(getButton(action, moduleRow(module)));
  await findByText(title);
  userClick(getButton('确认更新'));
  await settle();
}

const toastSuccess = vi.mocked(toast.success);
const toastError = vi.mocked(toast.error);

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      disconnect() {}
      observe() {}
      unobserve() {}
    },
  );
  toastSuccess.mockReset();
  toastError.mockReset();
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
  useAgentTeamsStore.setState({ userLevel: 3, isConnected: false });
});

describe('千锻 · 源配置保存后生效', () => {
  it('切到 GitCode：PUT /millforge/source，派生 URL 与选中态跟着服务端返回更新', async () => {
    const server = createServer();
    await render(server);
    expect(
      getByText('派生 URL：https://github.com/LUOSENGWA/millforge.git')
        .isConnected,
    ).toBe(true);
    expect(getButton('GitHub').getAttribute('aria-pressed')).toBe('true');

    userClick(getButton('GitCode'));
    await vi.waitFor(() => expect(writes(server)).toHaveLength(1));
    await settle();

    expect(writeLog(server)).toEqual(['PUT /millforge/source']);
    expect(lastBody(server, 'PUT', `${FORGE}/source`)).toEqual({
      kind: 'gitcode',
      custom_url: '',
    });
    expect(server.source.kind).toBe('gitcode');
    expect(
      getByText('派生 URL：https://gitcode.com/LUOSENGWA/millforge.git')
        .isConnected,
    ).toBe(true);
    expect(getButton('GitCode').getAttribute('aria-pressed')).toBe('true');
    expect(getButton('GitHub').getAttribute('aria-pressed')).toBe('false');
  });

  it('改仓库：失焦才 PUT（带 kind + repo），没改动的失焦不发请求', async () => {
    const server = createServer();
    await render(server);
    const repo = getByLabel<HTMLInputElement>('仓库（org/repo）');
    expect(repo.value).toBe('LUOSENGWA/millforge');

    await blur(repo);
    expect(writes(server)).toHaveLength(0);

    await type(repo, ' acme/forge ');
    expect(writes(server)).toHaveLength(0);
    await blur(repo);
    await vi.waitFor(() => expect(writes(server)).toHaveLength(1));
    await settle();

    expect(lastBody(server, 'PUT', `${FORGE}/source`)).toEqual({
      kind: 'github',
      repo: 'acme/forge',
      custom_url: '',
    });
    expect(server.source.repo).toBe('acme/forge');
    expect(
      getByText('派生 URL：https://github.com/acme/forge.git').isConnected,
    ).toBe(true);
    expect(getByLabel<HTMLInputElement>('仓库（org/repo）').value).toBe(
      'acme/forge',
    );
  });

  it('自定义：点「自定义」只切本地、不发请求；填 URL 失焦后 PUT 并以它为派生 URL', async () => {
    const server = createServer();
    await render(server);

    userClick(getButton('自定义'));
    await settle();
    expect(writes(server)).toHaveLength(0);
    expect(getButton('自定义').getAttribute('aria-pressed')).toBe('true');

    const url = getByLabel<HTMLInputElement>('自定义仓库 URL');
    await type(url, 'https://git.example.com/x/forge.git');
    await blur(url);
    await vi.waitFor(() => expect(writes(server)).toHaveLength(1));
    await settle();

    expect(lastBody(server, 'PUT', `${FORGE}/source`)).toEqual({
      kind: 'github',
      repo: 'LUOSENGWA/millforge',
      custom_url: 'https://git.example.com/x/forge.git',
    });
    expect(server.source.custom_url).toBe(
      'https://git.example.com/x/forge.git',
    );
    expect(
      getByText('派生 URL：https://git.example.com/x/forge.git').isConnected,
    ).toBe(true);
    expect(getButton('自定义').getAttribute('aria-pressed')).toBe('true');
  });

  it('保存失败：显示「源配置失败」与上游错误体，派生 URL 与选中态不变', async () => {
    const server = createServer();
    failOn(server, 'PUT', `${FORGE}/source`, 400, {
      error: 'kind must be github or gitcode',
    });
    await render(server);

    userClick(getButton('GitCode'));
    await findByText('源配置失败');

    expect(
      getByText('API Error 400: {"error":"kind must be github or gitcode"}')
        .isConnected,
    ).toBe(true);
    expect(server.source.kind).toBe('github');
    expect(
      getByText('派生 URL：https://github.com/LUOSENGWA/millforge.git')
        .isConnected,
    ).toBe(true);
    expect(getButton('GitHub').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('千锻 · 导入模板包', () => {
  it('无包时引导导入；导入后重新读取包列表、自动选中、按钮变「更新」、可编译', async () => {
    const server = createServer({ imported: false });
    await render(server);
    expect(hasText(/^尚未导入模板包/)).toBe(true);
    expect(norm(getByTestId('millforge-import').textContent)).toBe('导入');
    expect(compileButton().disabled).toBe(true);

    await type(getByLabel<HTMLInputElement>('分支 / Tag（ref）'), ' v1.2 ');
    userClick(getByTestId('millforge-import'));
    await findByText('导入成功：millforge（3 个文件，commit abc1234）');
    await settle();

    expect(writeLog(server)).toEqual(['POST /millforge/import']);
    expect(lastBody(server, 'POST', `${FORGE}/import`)).toEqual({
      ref: 'v1.2',
    });
    // 导入成功后重新读取包列表（打开时 1 次 + 这次）。
    expect(reads(server, `${FORGE}/packs`)).toBe(2);
    expect(server.packs).toHaveLength(1);

    const pack = await selectState(await findByLabel('模板包（pack）'));
    expect(pack.values).toEqual(['millforge']);
    expect(pack.value).toBe('millforge');
    expect(
      hasText(
        `https://github.com/LUOSENGWA/millforge.git · ref v1.2 · 导入时间 ${AT}`,
      ),
    ).toBe(true);
    expect(hasText(/^尚未导入模板包/)).toBe(false);
    expect(norm(getByTestId('millforge-import').textContent)).toBe('更新');
    expect(compileButton().disabled).toBe(false);
  });

  it('ref 留空按 main 导入', async () => {
    const server = createServer({ imported: false });
    await render(server);
    await type(getByLabel<HTMLInputElement>('分支 / Tag（ref）'), '');
    userClick(getByTestId('millforge-import'));
    await findByText(/^导入成功/);
    expect(lastBody(server, 'POST', `${FORGE}/import`)).toEqual({
      ref: 'main',
    });
  });

  it('导入失败：错误提示出现，不重读包列表，仍停在「导入」', async () => {
    const server = createServer({ imported: false });
    failOn(server, 'POST', `${FORGE}/import`, 503, {
      error: '工作台插件 connector 不可达',
    });
    await render(server);

    userClick(getByTestId('millforge-import'));
    await findByText('源配置失败');
    await settle();

    // 原版同一条错误同时进「源配置失败」与导入结果两处。
    expect(
      allByText('API Error 503: {"error":"工作台插件 connector 不可达"}'),
    ).toHaveLength(2);
    expect(reads(server, `${FORGE}/packs`)).toBe(1);
    expect(server.packs).toHaveLength(0);
    expect(norm(getByTestId('millforge-import').textContent)).toBe('导入');
    expect(compileButton().disabled).toBe(true);
  });
});

describe('千锻 · 选模板 → 编译预览', () => {
  it('行业 / 领域 / 成员数 / 语言 都进编译请求，预览按返回的 build 渲染', async () => {
    const server = createServer();
    await render(server);

    await choose(await findByLabel('行业（industry，单选）'), 'software');
    // 行业 → 领域级联：只剩该行业下的领域。
    expect(
      [
        ...must('[aria-label="领域（domains，多选）"]').querySelectorAll(
          'label',
        ),
      ].map((el) => norm(el.textContent)),
    ).toEqual(['frontend', 'backend']);
    await setChecked(domainBox('frontend'), true);
    await type(must<HTMLInputElement>('[id="millforge-member-workers"]'), '1');
    expect(hasText('合计 2 个角色')).toBe(true);
    userClick(getButton('EN'));
    await settle(0);

    await compileTemplate(server);

    expect(writeLog(server)).toEqual(['POST /millforge/compile']);
    expect(lastBody(server, 'POST', `${FORGE}/compile`)).toEqual({
      pack: 'millforge',
      team: 'alpha',
      lang: 'en',
      template: {
        industry: 'software',
        domains: ['frontend'],
        members: { leader: 1, workers: 1, critic: 0 },
      },
    });

    expect(getByText('编译预览（build b-1 · 模板）').isConnected).toBe(true);
    const roleTabs = queryAll('[role="tab"]').map((el) => norm(el.textContent));
    expect(roleTabs).toContain('lead-role（leader）');
    expect(roleTabs).toContain('worker-role（worker）');
    expect(hasText('100 / 200 行')).toBe(true);
    expect(hasText('预算内')).toBe(true);
    expect(hasText('fragments 清单（1）')).toBe(true);
    expect(hasText('core/baseline')).toBe(true);
    expect(hasText('spawn-specs 清单（0）')).toBe(true);
    expect(
      queryAll('pre').some((el) =>
        el.textContent?.includes(server.builds['b-1']?.roles[0]?.soul ?? '?'),
      ),
    ).toBe(true);
    // 注入面板按 build 的角色出 mapping 行，并按团队现有成员预填。
    expect(await selectValue(mappingTrigger('lead-role'))).toBe('lead');
    expect(await selectValue(mappingTrigger('worker-role'))).toBe('w1');
    // 编译只预览：没有任何 SOUL 被写。
    expect(server.souls).toEqual({});
  });

  it('选整队组合：成员比例 / 行业 / 领域自动回填，并带 team_combo 编译', async () => {
    const server = createServer();
    await render(server);

    await choose(
      await findByLabel('整队组合（可选，选中自动填成员比例/领域）'),
      'web-squad',
    );
    expect(
      must<HTMLInputElement>('[id="millforge-member-workers"]').value,
    ).toBe('3');
    expect(must<HTMLInputElement>('[id="millforge-member-critic"]').value).toBe(
      '1',
    );
    expect(domainBox('frontend').checked).toBe(true);
    expect(domainBox('backend').checked).toBe(true);
    expect(await selectValue(getByLabel('行业（industry，单选）'))).toBe(
      'software',
    );

    await compileTemplate(server);

    expect(lastBody(server, 'POST', `${FORGE}/compile`)).toEqual({
      pack: 'millforge',
      team: 'alpha',
      lang: 'zh',
      template: {
        team_combo: 'web-squad',
        industry: 'software',
        domains: ['frontend', 'backend'],
        members: { leader: 1, workers: 3, critic: 1 },
      },
    });
    for (const role of [
      'lead-role',
      'worker-role',
      'worker-role-2',
      'worker-role-3',
      'critic-role',
    ]) {
      expect(getByTestId(`millforge-mapping-${role}`).isConnected).toBe(true);
    }
  });

  it('浏览模板条目：GET /millforge/packs/{pack}/file?path=… 并显示文件内容；读失败给提示', async () => {
    const server = createServer();
    await render(server);

    userClick(getButton('浏览模板条目（只读预览）'));
    await settle();
    await choose(getByLabel('模板条目'), 'industry/software.md');
    await vi.waitFor(() =>
      expect(
        queryAll('pre').some((el) => el.textContent === '# software 行业基线'),
      ).toBe(true),
    );
    const fileCalls = callsOf(server, 'GET', `${FORGE}/packs/millforge/file`);
    expect(fileCalls.map((call) => call.search)).toEqual([
      '?path=industry%2Fsoftware.md',
    ]);

    failOn(server, 'GET', `${FORGE}/packs/millforge/file`, 500, {
      error: 'disk error',
    });
    await choose(getByLabel('模板条目'), 'industry/finance.md');
    await vi.waitFor(() =>
      expect(
        hasText('读取模板文件失败：API Error 500: {"error":"disk error"}'),
      ).toBe(true),
    );
    expect(writes(server)).toHaveLength(0);
  });

  it('编译失败（422）：分段显示编译器错误，不出预览与注入面板', async () => {
    const server = createServer();
    failOn(server, 'POST', `${FORGE}/compile`, 422, {
      stage: 'compile',
      error: 'boom',
      stderr_tail: 'line1',
    });
    await render(server);

    await compileTemplate(server);

    await findByText('编译失败');
    expect(hasText('编译失败（compile）：boom line1')).toBe(true);
    expect(hasText(/^编译预览（build/)).toBe(false);
    expect(queryAll('[data-testid="millforge-inject"]')).toHaveLength(0);
    expect(server.builds).toEqual({});
  });

  it('预算超支：预览标「超支」，注入按钮禁用，点了也不发请求', async () => {
    const server = createServer();
    server.overBudget = true;
    await render(server);

    await compileTemplate(server);

    expect(hasText('260 / 200 行')).toBe(true);
    expect(hasText('超支')).toBe(true);
    expect(hasText(/^预算未全绿——后端将拒绝注入/)).toBe(true);
    const injectButton = getByTestId<HTMLButtonElement>('millforge-inject');
    expect(injectButton.disabled).toBe(true);
    // 用原生 click()：与真实浏览器一样，禁用按钮不派发点击。
    // （helpers 的 userClick 是合成事件，会绕过 disabled，不能用来证明「点不动」。）
    injectButton.click();
    await settle();
    expect(writeLog(server)).toEqual(['POST /millforge/compile']);
  });
});

describe('千锻 · 注入到现有 Worker（mapping）', () => {
  it('改 mapping 后注入：先预检再注入，请求体即所选映射；结果表、回调与服务端 SOUL 都是新值', async () => {
    const server = createServer();
    const { onInjected } = await render(server);
    await type(must<HTMLInputElement>('[id="millforge-member-workers"]'), '1');
    await compileTemplate(server);

    await choose(mappingTrigger('worker-role'), 'w2');
    expect(await selectValue(mappingTrigger('worker-role'))).toBe('w2');

    await clickInject();
    await findByText('注入结果（全部成功）');

    const mapping = { 'lead-role': 'lead', 'worker-role': 'w2' };
    expect(writeLog(server)).toEqual([
      'POST /millforge/compile',
      'POST /millforge/inject/preflight',
      'POST /millforge/inject',
    ]);
    expect(lastBody(server, 'POST', `${FORGE}/inject/preflight`)).toEqual({
      build_id: 'b-1',
      mapping,
    });
    expect(lastBody(server, 'POST', `${FORGE}/inject`)).toEqual({
      build_id: 'b-1',
      team: 'alpha',
      mapping,
      create_workers: [],
      core_skill: false,
      apply_soul: true,
      overwrite: false,
    });

    expect(tableRows()).toEqual([
      ['lead', 'lead-role', '更新 SOUL', '成功（读回验证）', '写入', '—', '—'],
      ['w2', 'worker-role', '更新 SOUL', '成功（读回验证）', '写入', '—', '—'],
    ]);
    expect(onInjected).toHaveBeenCalledTimes(1);

    const roles = server.builds['b-1']?.roles ?? [];
    expect(server.souls).toEqual({
      lead: roles[0]?.soul,
      w2: roles[1]?.soul,
    });
  });

  it('注入后历史不自动刷新（同原版）；点「刷新」重新读取才出现这条记录', async () => {
    const server = createServer();
    await render(server);
    await compileTemplate(server);
    await clickInject();
    await findByText('注入结果（全部成功）');
    expect(reads(server, `${FORGE}/injections`)).toBe(1);

    await switchTab('注入历史');
    expect(hasText('暂无注入记录')).toBe(true);

    userClick(getByTestId('millforge-history-refresh'));
    await vi.waitFor(() =>
      expect(reads(server, `${FORGE}/injections`)).toBe(2),
    );
    // 读取期间表里是一行「读取中…」占位（单格），等到真正的 7 列数据行出现。
    await vi.waitFor(() => expect(tableRows()[0]).toHaveLength(7));

    const rows = tableRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.slice(1)).toEqual([
      'alpha',
      'b-1…',
      '全部成功',
      '3/3',
      '—',
      '跳过',
    ]);
  });

  it('关掉「写入 SOUL」：apply_soul=false 发出，服务端不写任何 SOUL', async () => {
    const server = createServer();
    await render(server);
    await compileTemplate(server);

    const applySoul = getByText('写入 SOUL（mapping/新建行）').querySelector(
      'input',
    ) as HTMLInputElement;
    expect(applySoul.checked).toBe(true);
    await setChecked(applySoul, false);

    await clickInject();
    await findByText('注入结果（全部成功）');

    expect(lastBody(server, 'POST', `${FORGE}/inject`)).toEqual({
      build_id: 'b-1',
      team: 'alpha',
      mapping: {
        'lead-role': 'lead',
        'worker-role': 'w1',
        'worker-role-2': 'w2',
      },
      create_workers: [],
      core_skill: false,
      apply_soul: false,
      overwrite: false,
    });
    expect(server.souls).toEqual({});
    expect(tableRows()).toEqual([['—']]);
  });

  it('SOUL 冲突：预检拦下先确认；取消不注入；确认后带 overwrite=true 注入并可回滚', async () => {
    const server = createServer();
    server.souls.w1 = 'old soul text';
    await render(server);
    await compileTemplate(server);

    await clickInject();
    await findByText('现有 SOUL 将被覆盖');
    expect(getByText('w1').isConnected).toBe(true);
    expect(hasText('现有来源：手工/未知')).toBe(true);
    expect(hasText('长度 13')).toBe(true);
    expect(hasText('old soul text')).toBe(true);
    expect(callsOf(server, 'POST', `${FORGE}/inject`)).toHaveLength(0);

    userClick(getButton('取消'));
    await vi.waitFor(() => expect(hasText('现有 SOUL 将被覆盖')).toBe(false));
    expect(callsOf(server, 'POST', `${FORGE}/inject`)).toHaveLength(0);
    expect(server.souls).toEqual({ w1: 'old soul text' });

    await clickInject();
    await findByText('现有 SOUL 将被覆盖');
    userClick(getButton('覆盖并注入'));
    await findByText('注入结果（全部成功）');

    expect(writeLog(server)).toEqual([
      'POST /millforge/compile',
      'POST /millforge/inject/preflight',
      'POST /millforge/inject/preflight',
      'POST /millforge/inject',
    ]);
    expect(lastBody(server, 'POST', `${FORGE}/inject`)).toEqual({
      build_id: 'b-1',
      team: 'alpha',
      mapping: {
        'lead-role': 'lead',
        'worker-role': 'w1',
        'worker-role-2': 'w2',
      },
      create_workers: [],
      core_skill: false,
      apply_soul: true,
      overwrite: true,
    });
    const roles = server.builds['b-1']?.roles ?? [];
    expect(server.souls.w1).toBe(roles[1]?.soul);
    expect(tableRows()).toEqual([
      ['lead', 'lead-role', '更新 SOUL', '成功（读回验证）', '写入', '—', '—'],
      [
        'w1',
        'worker-role',
        '更新 SOUL',
        '成功（读回验证）',
        '覆盖',
        '—',
        '回滚',
      ],
      [
        'w2',
        'worker-role-2',
        '更新 SOUL',
        '成功（读回验证）',
        '写入',
        '—',
        '—',
      ],
    ]);

    // 回滚：POST /millforge/rollback → 成功后重新读取注入历史。
    userClick(getButton('回滚'));
    await vi.waitFor(() =>
      expect(reads(server, `${FORGE}/injections`)).toBe(2),
    );
    expect(lastBody(server, 'POST', `${FORGE}/rollback`)).toEqual({
      worker: 'w1',
    });
    expect(server.souls.w1).toBe('old soul text');

    await switchTab('注入历史');
    await vi.waitFor(() => expect(tableRows()).toHaveLength(2));
    expect(tableRows().map((row) => row.slice(1))).toEqual([
      ['alpha', '…', '全部成功', '1/1', '—', '跳过'],
      ['alpha', 'b-1…', '全部成功', '3/3', '—', '跳过'],
    ]);
  });

  it('回滚失败：「注入失败」里给出上游错误，SOUL 保持覆盖后的值，不重读历史', async () => {
    const server = createServer();
    server.souls.w1 = 'old soul text';
    failOn(server, 'POST', `${FORGE}/rollback`, 500, {
      error: 'controller unreachable',
    });
    await render(server);
    await compileTemplate(server);
    await clickInject();
    await findByText('现有 SOUL 将被覆盖');
    userClick(getButton('覆盖并注入'));
    await findByText('注入结果（全部成功）');

    userClick(getButton('回滚'));
    await findByText('注入失败');

    expect(hasText('API Error 500: {"error":"controller unreachable"}')).toBe(
      true,
    );
    expect(server.souls.w1).toBe(server.builds['b-1']?.roles[1]?.soul);
    expect(reads(server, `${FORGE}/injections`)).toBe(1);
  });

  it('预检失败不阻断；注入被 409 拒绝时显示「注入失败」，不出结果、不回调、SOUL 不变', async () => {
    const server = createServer();
    server.souls.w1 = 'old soul text';
    failOn(server, 'POST', `${FORGE}/inject/preflight`, 500, {
      error: 'preflight down',
    });
    const { onInjected } = await render(server);
    await compileTemplate(server);

    await clickInject();
    await findByText('注入失败');

    expect(writeLog(server)).toEqual([
      'POST /millforge/compile',
      'POST /millforge/inject/preflight',
      'POST /millforge/inject',
    ]);
    expect(
      hasText('API Error 409: {"error":"soul differs; overwrite required"}'),
    ).toBe(true);
    expect(hasText(/^注入结果/)).toBe(false);
    expect(hasText('现有 SOUL 将被覆盖')).toBe(false);
    expect(onInjected).not.toHaveBeenCalled();
    expect(server.souls).toEqual({ w1: 'old soul text' });
    expect(server.injections).toHaveLength(0);
  });
});

describe('千锻 · 新建 Worker 并注入（create）', () => {
  it('没填名 / 名字不合法：就地报错，不发任何请求', async () => {
    const server = createServer();
    await render(server);
    await compileTemplate(server);
    userClick(getButton('新建 Worker 并注入'));
    await settle();

    await clickInject();
    expect(hasText('请填写至少 1 个新建 Worker 名（create_workers）')).toBe(
      true,
    );

    await type(
      getByLabel<HTMLInputElement>('Worker 名（lead-role）'),
      'Bad_Name',
    );
    await clickInject();
    expect(hasText('Worker 名须小写字母/数字/-（≤64 字符）：Bad_Name')).toBe(
      true,
    );

    expect(writeLog(server)).toEqual(['POST /millforge/compile']);
    expect(server.workers).toHaveLength(3);
  });

  it('填名 / 角色类型 / 模型后注入：不走预检，create_workers 逐行发出，服务端多出这些 Worker', async () => {
    const server = createServer();
    const { onInjected } = await render(server);
    await type(must<HTMLInputElement>('[id="millforge-member-workers"]'), '1');
    await compileTemplate(server);
    userClick(getButton('新建 Worker 并注入'));
    await settle();

    await type(
      getByLabel<HTMLInputElement>('Worker 名（lead-role）'),
      ' alpha-lead2 ',
    );
    await type(
      getByLabel<HTMLInputElement>('Worker 名（worker-role）'),
      'alpha-dev',
    );
    await choose(getByLabel('角色类型（lead-role）'), 'worker');
    await type(getByLabel<HTMLInputElement>('模型（worker-role）'), 'qwen-max');

    await clickInject();
    await findByText('注入结果（全部成功）');

    expect(writeLog(server)).toEqual([
      'POST /millforge/compile',
      'POST /millforge/inject',
    ]);
    expect(lastBody(server, 'POST', `${FORGE}/inject`)).toEqual({
      build_id: 'b-1',
      team: 'alpha',
      mapping: {},
      create_workers: [
        {
          name: 'alpha-lead2',
          role_id: 'lead-role',
          role: 'worker',
          runtime: 'qwenpaw',
        },
        {
          name: 'alpha-dev',
          role_id: 'worker-role',
          role: 'worker',
          model: 'qwen-max',
          runtime: 'qwenpaw',
        },
      ],
      core_skill: false,
      apply_soul: true,
      overwrite: false,
    });

    expect(tableRows()).toEqual([
      [
        'alpha-lead2',
        'lead-role',
        '新建 Worker',
        '成功（读回验证）',
        '写入',
        '—',
        '—',
      ],
      [
        'alpha-dev',
        'worker-role',
        '新建 Worker',
        '成功（读回验证）',
        '写入',
        '—',
        '—',
      ],
    ]);
    expect(onInjected).toHaveBeenCalledTimes(1);
    expect(server.workers.map((worker) => worker.name)).toEqual([
      'lead',
      'w1',
      'w2',
      'alpha-lead2',
      'alpha-dev',
    ]);
    expect(server.workers.at(-1)?.model).toBe('qwen-max');
    expect(server.souls['alpha-dev']).toBe(
      server.builds['b-1']?.roles[1]?.soul,
    );
  });

  it('重名被服务端逐项拒绝：结果标「部分失败」并给出该行错误', async () => {
    const server = createServer();
    await render(server);
    await type(must<HTMLInputElement>('[id="millforge-member-workers"]'), '1');
    await compileTemplate(server);
    userClick(getButton('新建 Worker 并注入'));
    await settle();

    await type(getByLabel<HTMLInputElement>('Worker 名（lead-role）'), 'w1');
    await type(
      getByLabel<HTMLInputElement>('Worker 名（worker-role）'),
      'alpha-dev',
    );
    await clickInject();
    await findByText('注入结果（部分失败）');

    expect(tableRows()).toEqual([
      [
        'w1',
        'lead-role',
        '新建 Worker',
        '失败',
        '—',
        'worker w1 already exists',
        '—',
      ],
      [
        'alpha-dev',
        'worker-role',
        '新建 Worker',
        '成功（读回验证）',
        '写入',
        '—',
        '—',
      ],
    ]);
    expect(server.workers.map((worker) => worker.name)).toEqual([
      'lead',
      'w1',
      'w2',
      'alpha-dev',
    ]);
  });
});

describe('千锻 · 自定义团队', () => {
  const TEAM_JSON = {
    name: 'custom-team',
    roles: [
      { role: 'architect', kind: 'leader' },
      { role: 'coder', kind: 'worker' },
    ],
  };

  it('表单 → 生成提示词 → 粘贴 JSON 校验 → 编译（team_json）→ 回注入 tab 用这次 build 注入', async () => {
    const server = createServer();
    await render(server);
    await switchTab('自定义团队');

    await type(
      await findByLabel<HTMLTextAreaElement>(
        '成员（成员/任务类型/运行时 之一）',
      ),
      '1 架构 + 1 开发',
    );
    await type(
      getByLabel<HTMLTextAreaElement>('任务类型（members 缺省时必填）'),
      '接口联调',
    );
    await type(getByLabel<HTMLInputElement>('运行时（选填）'), 'hermes');
    await type(getByLabel<HTMLInputElement>('团队名（选填）'), 'custom-team');
    await type(
      getByLabel<HTMLTextAreaElement>('最痛的 3 个问题（必填）'),
      '环境不稳',
    );

    userClick(getByTestId('millforge-prompt'));
    await findByText('提示词（发给 LLM）');
    expect(lastBody(server, 'POST', `${FORGE}/prompt`)).toEqual({
      pack: 'millforge',
      form: {
        members: '1 架构 + 1 开发',
        task_types: '接口联调',
        runtime: 'hermes',
        pains: '环境不稳',
        team_name: 'custom-team',
      },
    });
    expect(
      queryAll('pre').some((el) =>
        el.textContent?.includes('- 痛点：环境不稳'),
      ),
    ).toBe(true);

    const pasted = `好的：\n${JSON.stringify(TEAM_JSON)}`;
    await type(getByLabel<HTMLTextAreaElement>('LLM 返回的 JSON'), pasted);
    userClick(getByTestId('millforge-parse'));
    await findByText(/^校验通过（2 个角色）/);
    expect(lastBody(server, 'POST', `${FORGE}/parse-team-json`)).toEqual({
      pack: 'millforge',
      text: pasted,
    });

    userClick(getByTestId('millforge-compile-json'));
    await vi.waitFor(() =>
      expect(callsOf(server, 'POST', `${FORGE}/compile`)).toHaveLength(1),
    );
    await settle();
    expect(lastBody(server, 'POST', `${FORGE}/compile`)).toEqual({
      pack: 'millforge',
      team: 'custom-team',
      lang: 'zh',
      team_json: TEAM_JSON,
    });

    // 同一个 core：回到「注入」tab 就是这次自定义 build 的预览与注入面板。
    await switchTab('注入');
    await findByText('编译预览（build b-1 · 自定义（team_json））');
    expect(await selectValue(mappingTrigger('architect'))).toBe('lead');
    expect(await selectValue(mappingTrigger('coder'))).toBe('w1');

    await clickInject();
    await findByText('注入结果（全部成功）');
    // 注入目标仍是弹窗所属团队，不是表单里的团队名（同原版）。
    expect(lastBody(server, 'POST', `${FORGE}/inject`)).toEqual({
      build_id: 'b-1',
      team: 'alpha',
      mapping: { architect: 'lead', coder: 'w1' },
      create_workers: [],
      core_skill: false,
      apply_soul: true,
      overwrite: false,
    });
    expect(server.souls.lead).toBe(server.builds['b-1']?.roles[0]?.soul);
  });

  it('团队名留空：编译用弹窗所属团队名兜底', async () => {
    const server = createServer();
    await render(server);
    await switchTab('自定义团队');
    await type(
      await findByLabel<HTMLTextAreaElement>('LLM 返回的 JSON'),
      JSON.stringify(TEAM_JSON),
    );
    userClick(getByTestId('millforge-parse'));
    await findByText(/^校验通过/);
    userClick(getByTestId('millforge-compile-json'));
    await vi.waitFor(() =>
      expect(callsOf(server, 'POST', `${FORGE}/compile`)).toHaveLength(1),
    );
    expect(lastBody(server, 'POST', `${FORGE}/compile`)).toMatchObject({
      team: 'alpha',
      team_json: TEAM_JSON,
    });
  });

  it('校验未通过：列出字段级错误，不给「编译（team_json）」', async () => {
    const server = createServer();
    await render(server);
    await switchTab('自定义团队');

    userClick(getByTestId('millforge-parse'));
    await settle();
    expect(hasText('先粘贴 LLM 返回的 JSON 文本')).toBe(true);
    expect(writes(server)).toHaveLength(0);

    await type(
      getByLabel<HTMLTextAreaElement>('LLM 返回的 JSON'),
      '{"roles":[]}',
    );
    userClick(getByTestId('millforge-parse'));
    await findByText('校验未通过（2 处）');
    expect(queryAll('li').map((el) => norm(el.textContent))).toEqual([
      'name — required',
      'roles — required',
    ]);
    expect(queryAll('[data-testid="millforge-compile-json"]')).toHaveLength(0);
    expect(callsOf(server, 'POST', `${FORGE}/compile`)).toHaveLength(0);
  });

  it('生成提示词 / 校验请求失败：各自的失败提示带上游错误', async () => {
    const server = createServer();
    failOn(server, 'POST', `${FORGE}/prompt`, 500, { error: 'llm down' });
    failOn(server, 'POST', `${FORGE}/parse-team-json`, 500, {
      error: 'parser down',
    });
    await render(server);
    await switchTab('自定义团队');

    userClick(getByTestId('millforge-prompt'));
    await findByText('生成提示词失败');
    expect(hasText('API Error 500: {"error":"llm down"}')).toBe(true);
    expect(hasText('提示词（发给 LLM）')).toBe(false);

    await type(getByLabel<HTMLTextAreaElement>('LLM 返回的 JSON'), '{}');
    userClick(getByTestId('millforge-parse'));
    await findByText('校验失败');
    expect(hasText('API Error 500: {"error":"parser down"}')).toBe(true);
  });
});

describe('千锻 · 模块更新（团队 / Worker / Manager）', () => {
  const INSTALL_TEAM = `${API}/teams/alpha/modules/teamharness/install`;

  it('团队：确认后 POST /teams/{team}/modules/{module}/install，成功提示并重新读取已装版本', async () => {
    const server = createServer();
    await render(server);
    await openModules(server);
    expect(
      callsOf(server, 'GET', `${FORGE}/index`).map((call) => call.search),
    ).toEqual(['?source=github&channel=beta']);
    expect(norm(moduleRow('teamharness').textContent)).toContain('可更新');
    expect(norm(moduleRow('teamharness').textContent)).toContain('当前 0.1.0');

    userClick(getButton('更新', moduleRow('teamharness')));
    await findByText('更新 teamharness');
    // 二次确认前不发请求。
    expect(writes(server)).toHaveLength(0);
    userClick(getButton('确认更新'));
    await vi.waitFor(() =>
      expect(reads(server, `${API}/teams/alpha/modules`)).toBe(2),
    );
    await settle();

    expect(writeLog(server)).toEqual([
      'POST /teams/alpha/modules/teamharness/install',
    ]);
    expect(lastBody(server, 'POST', INSTALL_TEAM)).toEqual({
      module: 'teamharness',
      source: 'github',
      channel: 'beta',
      version: '0.2.0',
    });
    expect(toastSuccess).toHaveBeenCalledWith(
      '模块「teamharness」已更新（3 个成员）',
    );
    expect(toastError).not.toHaveBeenCalled();

    const row = norm(moduleRow('teamharness').textContent);
    expect(row).toContain('已是最新');
    expect(row).toContain('当前 0.2.0');
    expect(moduleRow('teamharness').querySelectorAll('button')).toHaveLength(0);
    expect(hasText('更新 teamharness')).toBe(false);
    expect(
      Object.values(server.workerPlugins).map((list) => list[0]?.version),
    ).toEqual(['0.2.0', '0.2.0', '0.2.0']);
  });

  it('Worker：选目标后读它的插件清单，POST /workers/{name}/plugins/install 并重新读取', async () => {
    const server = createServer();
    await render(server);
    await openModules(server);

    await choose(getByLabel('目标类型'), 'worker');
    expect(hasText('请选择一个目标以查看已安装版本。')).toBe(true);
    const target = getByLabel('Worker');
    expect(await selectValues(target)).toEqual(['lead', 'w1', 'w2']);
    await choose(target, 'w1');
    await vi.waitFor(() =>
      expect(reads(server, `${API}/workers/w1/plugins`)).toBe(1),
    );
    await vi.waitFor(() =>
      expect(norm(moduleRow('teamharness').textContent)).toContain('可更新'),
    );

    await confirmInstall('teamharness', '更新', '更新 teamharness');
    await vi.waitFor(() =>
      expect(reads(server, `${API}/workers/w1/plugins`)).toBe(2),
    );
    await settle();

    expect(writeLog(server)).toEqual(['POST /workers/w1/plugins/install']);
    expect(
      lastBody(server, 'POST', `${API}/workers/w1/plugins/install`),
    ).toEqual({
      module: 'teamharness',
      source: 'github',
      channel: 'beta',
      version: '0.2.0',
    });
    expect(toastSuccess).toHaveBeenCalledWith('模块「teamharness」已更新');
    expect(norm(moduleRow('teamharness').textContent)).toContain('已是最新');
    expect(server.workerPlugins.w1?.[0]?.version).toBe('0.2.0');
    expect(server.workerPlugins.w2?.[0]?.version).toBe('0.1.0');
  });

  it('Manager：POST /managers/{name}/plugins/install 并重新读取', async () => {
    const server = createServer();
    await render(server);
    await openModules(server);

    await choose(getByLabel('目标类型'), 'manager');
    await vi.waitFor(() => expect(reads(server, `${API}/managers`)).toBe(1));
    await settle();
    await choose(getByLabel('Manager'), 'manager-a');
    await vi.waitFor(() =>
      expect(reads(server, `${API}/managers/manager-a/plugins`)).toBe(1),
    );
    await vi.waitFor(() =>
      expect(norm(moduleRow('teamharness').textContent)).toContain('可更新'),
    );

    await confirmInstall('teamharness', '更新', '更新 teamharness');
    await vi.waitFor(() =>
      expect(reads(server, `${API}/managers/manager-a/plugins`)).toBe(2),
    );
    await settle();

    expect(writeLog(server)).toEqual([
      'POST /managers/manager-a/plugins/install',
    ]);
    expect(
      lastBody(server, 'POST', `${API}/managers/manager-a/plugins/install`),
    ).toEqual({
      module: 'teamharness',
      source: 'github',
      channel: 'beta',
      version: '0.2.0',
    });
    expect(toastSuccess).toHaveBeenCalledWith(
      '模块「teamharness」已更新（1 个成员）',
    );
    expect(norm(moduleRow('teamharness').textContent)).toContain('已是最新');
    expect(server.managerPlugins['manager-a']?.[0]?.version).toBe('0.2.0');
  });

  it('换通道与版本：索引按新通道重读，安装请求带所选通道与版本', async () => {
    const server = createServer();
    await render(server);
    await openModules(server);

    await choose(getByLabel('发布通道'), 'alpha');
    await vi.waitFor(() =>
      expect(
        callsOf(server, 'GET', `${FORGE}/index`).map((call) => call.search),
      ).toEqual([
        '?source=github&channel=beta',
        '?source=github&channel=alpha',
      ]),
    );
    await vi.waitFor(() =>
      expect(norm(moduleRow('teamharness').textContent)).toContain(
        '最新 0.3.0-alpha.1',
      ),
    );
    await settle();

    const version = getByLabel('teamharness 版本');
    expect(await selectState(version)).toEqual({
      value: '0.3.0-alpha.1',
      values: ['0.3.0-alpha.1', '0.2.0'],
    });
    await choose(version, '0.2.0');

    await confirmInstall('teamharness', '更新', '更新 teamharness');
    await vi.waitFor(() =>
      expect(reads(server, `${API}/teams/alpha/modules`)).toBe(2),
    );

    expect(lastBody(server, 'POST', INSTALL_TEAM)).toEqual({
      module: 'teamharness',
      source: 'github',
      channel: 'alpha',
      version: '0.2.0',
    });
    await vi.waitFor(() =>
      expect(norm(moduleRow('teamharness').textContent)).toContain(
        '当前 0.2.0',
      ),
    );
  });

  it('安装失败：toast 报错、确认弹窗留着、不重读、版本不变', async () => {
    const server = createServer();
    failOn(server, 'POST', INSTALL_TEAM, 502, { error: 'worker not running' });
    await render(server);
    await openModules(server);

    await confirmInstall('teamharness', '更新', '更新 teamharness');
    await vi.waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    await settle();

    expect(toastError).toHaveBeenCalledWith(
      '模块更新失败：服务器错误 (502): worker not running',
    );
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(hasText('更新 teamharness')).toBe(true);
    expect(getButton('确认更新').disabled).toBe(false);
    expect(reads(server, `${API}/teams/alpha/modules`)).toBe(1);
    expect(norm(moduleRow('teamharness').textContent)).toContain('当前 0.1.0');
    expect(server.workerPlugins.w1?.[0]?.version).toBe('0.1.0');
  });

  it('已装清单读失败：404 显示「控制器不支持」，其它错误显示读取失败与上游文案', async () => {
    const server = createServer();
    failOn(server, 'GET', `${API}/teams/alpha/modules`, 404, {
      message: 'team not found',
    });
    failOn(server, 'GET', `${API}/workers/w1/plugins`, 500, {
      error: 'runtime exploded',
    });
    await render(server);
    await switchTab('模块更新');

    // 模块面的读查询自带 retry: 1（同原版），失败态要等一次约 1s 的重试。
    await findByText('控制器不支持', 4000);
    expect(
      hasText(
        '当前 Controller 未提供 团队 模块读端点（404/405）——升级 Controller 后可用。',
      ),
    ).toBe(true);

    await choose(getByLabel('目标类型'), 'worker');
    await choose(getByLabel('Worker'), 'w1');
    await findByText('已安装模块读取失败', 4000);
    expect(hasText('服务器错误 (500): runtime exploded')).toBe(true);
    expect(writes(server)).toHaveLength(0);
  });
});

describe('千锻 · 注入历史', () => {
  it('读取失败给出错误与「重试」；重试成功后列表出现', async () => {
    const server = createServer();
    server.injections.push({
      id: 'i-9',
      at: AT,
      build_id: 'b-0123456789abc',
      team: 'alpha',
      partial: true,
      souls: [
        { worker: 'lead', role_id: 'lead-role', status: 'ok' },
        { worker: 'w1', role_id: 'worker-role', status: 'error', error: 'x' },
      ],
      created: [{ name: 'n1', role_id: 'worker-role', status: 'ok' }],
      core_skill: { status: 'partial' },
    });
    failOn(server, 'GET', `${FORGE}/injections`, 500, { error: 'db down' });
    await render(server);
    await switchTab('注入历史');

    expect(
      hasText('注入历史读取失败：API Error 500: {"error":"db down"}'),
    ).toBe(true);
    expect(queryAll('table')).toHaveLength(0);

    server.failures.clear();
    userClick(getButton('重试'));
    await vi.waitFor(() => expect(tableRows()).toHaveLength(1));

    expect(reads(server, `${FORGE}/injections`)).toBe(2);
    expect(hasText(/^注入历史读取失败/)).toBe(false);
    expect(tableRows()[0]?.slice(1)).toEqual([
      'alpha',
      'b-01234567…',
      '部分失败',
      '1/2',
      '1/1',
      '部分失败',
    ]);
  });
});

describe('千锻 · 只读权限', () => {
  it('canInstall=false：模块面只读——动作按钮禁用并给出原因，点了不弹确认、不发写请求', async () => {
    const server = createServer();
    await render(server, { canInstall: false });
    await openModules(server);

    const action = getButton('更新', moduleRow('teamharness'));
    expect(action.disabled).toBe(true);
    expect(hasText('更新需要管理员（L1）权限。')).toBe(true);

    // 原生 click()：禁用按钮不派发点击（合成事件会绕过 disabled）。
    action.click();
    await settle();
    expect(hasText('更新 teamharness')).toBe(false);
    expect(writes(server)).toHaveLength(0);
    // 读不受影响：索引与已装版本照常显示。
    expect(norm(moduleRow('teamharness').textContent)).toContain('当前 0.1.0');
  });

  it('会话级别 < 3：不请求 /managers，Manager 目标无可选项', async () => {
    const server = createServer();
    await render(server, { userLevel: 2 });
    await openModules(server);

    await choose(getByLabel('目标类型'), 'manager');
    await settle(50);

    expect(reads(server, `${API}/managers`)).toBe(0);
    const target = getByLabel<HTMLButtonElement>('Manager');
    expect(target.disabled).toBe(true);
    expect(norm(target.textContent)).toBe('暂无可选目标');
    expect(hasText('请选择一个目标以查看已安装版本。')).toBe(true);
    // 团队 / Worker 两个面的列表照常读取。
    expect(reads(server, `${API}/teams`)).toBe(1);
  });

  it('入口卡 disabled：不触发 click，原因写在 title 上；可用时点击触发一次', async () => {
    const onClick = vi.fn();
    const disabledCard = mount(MillforgeEntryCard, {
      attachTo: document.body,
      props: { disabled: true, disabledReason: '需要管理员权限', onClick },
    });
    wrappers.push(disabledCard);
    const card = getByTestId<HTMLButtonElement>('millforge-card');
    expect(card.disabled).toBe(true);
    expect(card.getAttribute('aria-disabled')).toBe('true');
    expect(card.title).toBe('需要管理员权限');
    card.click();
    expect(onClick).not.toHaveBeenCalled();

    await disabledCard.setProps({ disabled: false });
    expect(card.disabled).toBe(false);
    expect(card.hasAttribute('title')).toBe(false);
    card.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
