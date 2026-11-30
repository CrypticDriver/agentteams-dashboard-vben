import type { MockContext } from '../../../context';
import type {
  ObservabilityConfig,
  TraceRecord,
} from '../../../state/slices/governance';
import type { Ctx, Identity, JsonObject } from '../../../types';

import { json, param, query, readJson } from '../../../http/respond';
import {
  findWorker,
  isWorkerRunning,
  listTeams,
  listWorkers,
} from '../../../state/resource-lookup';
import {
  actorOf,
  appendAudit,
  recordProxyAudit,
} from '../../../state/slices/governance';
import { isRecord } from '../../../types';
import { governanceOf, proxied } from './shared';

const PAGE_SIZE = 20;
const HOURS = new Set([1, 24, 168]);
const AGENTLOOP_CONSOLE = 'https://agentloop.console.aliyun.com/';
const CONFIG_PATH = '/api/v1/observability/config';
/** 连接测试回的项目 id 的兜底（草稿与已保存配置里都没有 projectId 时）。 */
const MOCK_LANGFUSE_PROJECT_ID = 'p-mock';

class TracingError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface ScopeWorker {
  name: string;
  runtime?: string;
  team: string;
}

interface TraceScope {
  teams: { label: string; name: string }[];
  workers: ScopeWorker[];
}

const byName = (a: { name: string }, b: { name: string }): number =>
  a.name.localeCompare(b.name);

/**
 * 源 `getTraceScope`：按调用者自己的凭据读 Controller 的 Worker / 团队列表。
 * 等级 3 看全部；其余只看自己所在团队及其成员。
 */
function traceScope(ctx: MockContext, identity: Identity): TraceScope {
  const level = identity.level;
  const scoped = level !== undefined && level < 3;
  // 没有 Matrix 凭据的会话不能借服务账号放大范围。
  if (scoped && identity.mode !== 'matrix' && identity.mode !== 'stateless') {
    throw new TracingError(401, '请重新登录以确认资源访问范围');
  }
  if (!ctx.state.system.controller.healthy) {
    throw new TracingError(503, '无法确认当前账号的资源访问范围');
  }
  const all = level === 3;
  const workers = listWorkers(ctx.state)
    .filter((worker) => all || identity.teams.includes(worker.team))
    .map((worker) => ({
      name: worker.name,
      team: worker.team,
      ...(worker.runtime ? { runtime: worker.runtime } : {}),
    }))
    .toSorted(byName);
  const teams = listTeams(ctx.state)
    .filter((team) => all || identity.teams.includes(team.name))
    // 源 `lib/tracing-access.ts`：label 取团队显示名，没有才退回 name。
    .map((team) => ({ name: team.name, label: team.teamName || team.name }))
    .toSorted(byName);
  return { teams, workers };
}

function tracingFailure(c: Ctx, error: unknown, notFound?: string): Response {
  if (!(error instanceof TracingError)) {
    return json(c, { error: 'Tracing 查询失败' }, 502);
  }
  const message =
    error.status === 404 && notFound !== undefined ? notFound : error.message;
  return json(c, { error: message }, error.status);
}

function metaString(trace: TraceRecord, key: string): string | undefined {
  const value = trace.metadata[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function traceTeams(trace: TraceRecord): string[] {
  const teams = trace.tags
    .filter((tag) => tag.startsWith('team:'))
    .map((tag) => tag.slice(5));
  const recorded = metaString(trace, 'agentteams.team.id');
  if (recorded) teams.push(recorded);
  return teams;
}

/**
 * 源 `traceInScope`：trace 的 `userId` 是范围内的 Worker，且 trace 记下的团队
 * 就是这个 Worker 现在的团队（改过团队的 Worker 不暴露旧团队的 trace）。
 * mock 不要求 `worker-turn` 标签（种子里 tr-0004 没有，盘点要求管理员能看到它）。
 */
function traceInScope(trace: TraceRecord, workers: ScopeWorker[]): boolean {
  const worker = workers.find((item) => item.name === trace.userId);
  if (!worker || !trace.tags.includes('agentteams')) return false;
  const recorded = metaString(trace, 'agentteams.worker.name');
  if (recorded !== undefined && recorded !== worker.name) return false;
  const teams = traceTeams(trace);
  return worker.team
    ? teams.length > 0 && teams.every((team) => team === worker.team)
    : teams.length === 0;
}

function summaryOf(trace: TraceRecord): JsonObject {
  return {
    id: trace.id,
    name: trace.name,
    timestamp: trace.timestamp,
    userId: trace.userId,
    sessionId: trace.sessionId,
    tags: trace.tags,
    metadata: trace.metadata,
    latency: trace.latency,
    totalCost: trace.totalCost,
  };
}

/** 六个可选过滤：`session` / `runtime` / `task` / `team` / `room` / `project`。 */
function matchesFilters(ctx: MockContext, c: Ctx, trace: TraceRecord): boolean {
  const session = query(c, 'session');
  if (session !== undefined && trace.sessionId !== session) return false;
  const runtime = query(c, 'runtime');
  if (runtime !== undefined) {
    const actual =
      metaString(trace, 'agentteams.runtime') ??
      findWorker(ctx.state, trace.userId ?? '')?.runtime;
    if (actual !== runtime) return false;
  }
  const team = query(c, 'team');
  if (team !== undefined && !traceTeams(trace).includes(team)) return false;
  for (const filter of ['task', 'room', 'project']) {
    const wanted = query(c, filter);
    if (
      wanted !== undefined &&
      metaString(trace, `agentteams.${filter}.id`) !== wanted
    ) {
      return false;
    }
  }
  return true;
}

function listTraces(ctx: MockContext, c: Ctx, scope: TraceScope): JsonObject {
  const current = c.req.query('page') ?? '1';
  if (!/^[1-9]\d{0,4}$/.test(current)) throw new TracingError(400, '无效页码');
  const page = Number(current);
  const worker = query(c, 'worker');
  const team = query(c, 'team');
  if (
    (worker !== undefined &&
      !scope.workers.some((item) => item.name === worker)) ||
    (team !== undefined && !scope.teams.some((item) => item.name === team))
  ) {
    throw new TracingError(404, '资源不存在或无权访问');
  }
  const allowed = scope.workers.filter(
    (item) =>
      (worker === undefined || item.name === worker) &&
      (team === undefined || item.team === team),
  );
  if (allowed.length === 0) {
    return { data: [], meta: { page, totalPages: 0, totalItems: 0 } };
  }
  const hours = Number(c.req.query('hours') ?? '24');
  if (!HOURS.has(hours)) throw new TracingError(400, '无效时间范围');
  // 按会话查（导出会话）时不截时间窗。
  const since =
    query(c, 'session') === undefined ? ctx.clock.now() - hours * 3_600_000 : 0;
  const rows = governanceOf(ctx)
    .traces.filter(
      (trace) =>
        Date.parse(trace.timestamp) >= since &&
        traceInScope(trace, allowed) &&
        matchesFilters(ctx, c, trace),
    )
    .toSorted((a, b) => b.timestamp.localeCompare(a.timestamp));
  return {
    data: rows
      .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
      .map((trace) => summaryOf(trace)),
    meta: {
      page,
      totalPages: Math.ceil(rows.length / PAGE_SIZE),
      totalItems: rows.length,
    },
  };
}

function tracingConfigured(config: ObservabilityConfig): boolean {
  const target =
    config.backend === 'agentloop'
      ? config.agentloop.project
      : config.langfuseUrl;
  return Boolean(config.collectorEndpoint && target);
}

// #65 —— 列表；`?options=resources` 返回可筛选的资源范围与两个配置开关。
function getTraces(ctx: MockContext, c: Ctx): Response {
  const identity = ctx.identity(c);
  if (!identity) return json(c, { error: '请先登录' }, 401);
  try {
    const scope = traceScope(ctx, identity);
    const { config } = governanceOf(ctx).observability;
    if (query(c, 'options') === 'resources') {
      return json(c, {
        ...scope,
        canConfigure: identity.level === 3,
        tracingConfigured: tracingConfigured(config),
        tracingEnabled: config.enabled,
      });
    }
    const list = listTraces(ctx, c, scope);
    // langfuse 后端由 Controller 查询（响应经代理），agentloop 后端由 BFF 自己查。
    return config.backend === 'agentloop' ? json(c, list) : proxied(c, list);
  } catch (error) {
    return tracingFailure(c, error);
  }
}

/** 管理员才拿得到观测后台的深链。 */
function backendLinks(
  config: ObservabilityConfig,
  traceId: string,
  admin: boolean,
): JsonObject {
  if (config.backend === 'agentloop') {
    return {
      backend: 'agentloop',
      backendUrl: admin ? AGENTLOOP_CONSOLE : null,
      langfuseUrl: null,
    };
  }
  const base = (config.publicUrl || config.langfuseUrl).replace(/\/+$/, '');
  const url = `${base}/project/${config.projectId}/traces/${traceId}`;
  return {
    backend: 'langfuse',
    backendUrl: admin ? url : null,
    langfuseUrl: admin ? url : null,
  };
}

// #66 —— 详情（含 observations）。
function getTrace(ctx: MockContext, c: Ctx): Response {
  const identity = ctx.identity(c);
  if (!identity) return json(c, { error: '请先登录' }, 401);
  try {
    const scope = traceScope(ctx, identity);
    const { config } = governanceOf(ctx).observability;
    const traceId = param(c, 'traceId');
    const trace = governanceOf(ctx).traces.find((item) => item.id === traceId);
    if (!trace || !traceInScope(trace, scope.workers)) {
      throw new TracingError(404, 'Trace 不存在或无权访问');
    }
    const body = {
      ...summaryOf(trace),
      ...backendLinks(config, trace.id, (identity.level ?? 0) >= 3),
      observations: trace.observations,
    };
    return config.backend === 'agentloop' ? json(c, body) : proxied(c, body);
  } catch (error) {
    return tracingFailure(c, error, 'Trace 不存在或无权访问');
  }
}

// ------------------------------------------------------------- 可观测配置

function viewOf(config: ObservabilityConfig): JsonObject {
  const { collectorHeaders, secretKey, ...rest } = config;
  return {
    ...rest,
    agentloop: { ...rest.agentloop },
    secretKeyConfigured: secretKey !== '',
    collectorHeadersConfigured: collectorHeaders !== '',
  };
}

const STRING_KEYS = [
  'mode',
  'langfuseUrl',
  'publicUrl',
  'projectId',
  'publicKey',
  'collectorEndpoint',
] as const;
const AGENTLOOP_KEYS = ['region', 'workspace', 'project', 'logstore'] as const;

/**
 * 把草稿合并到配置上：只认类型正确的已知键；`secretKey` / `collectorHeaders`
 * 为空串表示「保留已保存的值」。
 */
function mergeConfig(
  saved: ObservabilityConfig,
  draft: JsonObject,
): ObservabilityConfig {
  const next: ObservabilityConfig = {
    ...saved,
    agentloop: { ...saved.agentloop },
  };
  if (draft.backend === 'langfuse' || draft.backend === 'agentloop') {
    next.backend = draft.backend;
  }
  if (typeof draft.enabled === 'boolean') next.enabled = draft.enabled;
  if (typeof draft.captureContent === 'boolean') {
    next.captureContent = draft.captureContent;
  }
  for (const key of STRING_KEYS) {
    const value = draft[key];
    if (typeof value === 'string') next[key] = value;
  }
  if (isRecord(draft.agentloop)) {
    for (const key of AGENTLOOP_KEYS) {
      const value = draft.agentloop[key];
      if (typeof value === 'string') next.agentloop[key] = value;
    }
  }
  if (typeof draft.secretKey === 'string' && draft.secretKey !== '') {
    next.secretKey = draft.secretKey;
  }
  if (
    typeof draft.collectorHeaders === 'string' &&
    draft.collectorHeaders !== ''
  ) {
    next.collectorHeaders = draft.collectorHeaders;
  }
  return next;
}

function nextRevision(current: string): string {
  return /^\d+$/.test(current) ? String(Number(current) + 1) : '1';
}

/** 三个方法共用的前置：登录 → 仅等级 3（GET 也拦）。 */
function adminGate(ctx: MockContext, c: Ctx): Identity | Response {
  const identity = ctx.identity(c);
  if (!identity) return json(c, { error: '请先登录' }, 401);
  if (identity.level !== 3) {
    return json(c, { error: '仅管理员可以配置可观测' }, 403);
  }
  return identity;
}

async function objectBody(c: Ctx): Promise<JsonObject | Response> {
  const body = await readJson(c);
  if (!isRecord(body)) return json(c, { error: '请求须为 JSON 对象' }, 400);
  return body;
}

// #67
function getObservability(ctx: MockContext, c: Ctx): Response {
  const identity = adminGate(ctx, c);
  if (identity instanceof Response) return identity;
  const down = ctx.controllerDown(c);
  if (down) return down;
  return proxied(c, viewOf(governanceOf(ctx).observability.config));
}

/**
 * 上游有了响应之后记代理审计（与源一致：先代理审计，后路由自己的显式审计）。
 * 这两条路由没有用 `{ audit: 'proxy' }`，是为了保住这个先后顺序。
 */
function auditUpstream(
  ctx: MockContext,
  c: Ctx,
  identity: Identity,
  path: string,
  status: number,
): void {
  recordProxyAudit(
    ctx.state,
    ctx.clock.now(),
    identity,
    c.req.method,
    path,
    status,
  );
}

// #68 —— 保存配置：revision 乐观并发，成功后 revision 递增。
async function putObservability(ctx: MockContext, c: Ctx): Promise<Response> {
  const identity = adminGate(ctx, c);
  if (identity instanceof Response) return identity;
  const body = await objectBody(c);
  if (body instanceof Response) return body;
  const down = ctx.controllerDown(c);
  if (down) return down;
  const observability = governanceOf(ctx).observability;
  const saved = observability.config;
  if (typeof body.revision === 'string' && body.revision !== saved.revision) {
    auditUpstream(ctx, c, identity, CONFIG_PATH, 409);
    return proxied(c, { error: 'configuration changed' }, 409);
  }
  const next = mergeConfig(saved, body);
  next.revision = nextRevision(saved.revision);
  observability.config = next;
  auditUpstream(ctx, c, identity, CONFIG_PATH, 200);
  appendAudit(ctx.state, ctx.clock.now(), {
    ...actorOf(identity),
    entity_type: 'system',
    entity_name: 'observability',
    action: 'observability.configure',
    details: 'Controller 可观测配置已保存',
    severity: 'info',
  });
  return proxied(c, viewOf(next));
}

function agentloopInvalid(config: ObservabilityConfig): boolean {
  const { logstore, project, region, workspace } = config.agentloop;
  return (
    !region ||
    !workspace ||
    !project ||
    !logstore ||
    !/^[a-z0-9-]+$/.test(region) ||
    !/^[a-z0-9-]+$/.test(project) ||
    !/^[a-z0-9_-]+$/.test(logstore)
  );
}

/** `action: 'test'`：用「已保存的配置 + 草稿」试连，不改状态。 */
function testConnection(ctx: MockContext, c: Ctx, body: JsonObject): Response {
  const observability = governanceOf(ctx).observability;
  const settings = isRecord(body.settings) ? body.settings : {};
  const config = mergeConfig(observability.config, settings);
  const unreachable =
    config.langfuseUrl.includes('invalid') ||
    config.collectorEndpoint.includes('invalid');
  if (settings.backend === 'agentloop') {
    // AgentLoop 的查询认证在 BFF 本地做：先向 Controller 读已保存的配置，
    // 再校验合并后的参数，Collector 测试仍走 Controller。
    if (!ctx.state.system.controller.healthy) {
      return json(c, { error: '无法读取 Controller 可观测配置' }, 502);
    }
    if (agentloopInvalid(config)) {
      return json(
        c,
        {
          error:
            '请填写 AgentLoop 地域、CMS Workspace 和已定位的 Trace Project / Logstore',
        },
        400,
      );
    }
    const down = ctx.controllerDown(c);
    if (down) return down;
    if (unreachable) return proxied(c, { error: '连接失败' }, 502);
    return json(c, {
      projectId: config.agentloop.project,
      projectName: `AgentLoop / ${config.agentloop.workspace}`,
      source: 'dashboard',
      message:
        'Trace 数据源查询认证成功；Collector 可达不代表云上入库，需运行 Worker 任务验证。',
    });
  }
  const down = ctx.controllerDown(c);
  if (down) return down;
  if (unreachable) return proxied(c, { error: '连接失败' }, 502);
  // 上游用公私钥连上 Langfuse 后回的是「这对密钥所属的项目」，与草稿里填没填
  // projectId 无关；设置弹窗正是在草稿的 projectId 为空时用它自动回填。
  return proxied(c, {
    projectId:
      config.projectId ||
      observability.config.projectId ||
      MOCK_LANGFUSE_PROJECT_ID,
    projectName: observability.projectName,
    message: '连接成功',
  });
}

/** `action: 'apply'`：把当前 revision 下发到所选 Worker。 */
function applyToWorkers(
  ctx: MockContext,
  c: Ctx,
  identity: Identity,
  body: JsonObject,
): Response {
  const down = ctx.controllerDown(c);
  if (down) return down;
  const path = '/api/v1/observability/apply';
  const observability = governanceOf(ctx).observability;
  const { revision } = observability.config;
  if (typeof body.revision === 'string' && body.revision !== revision) {
    auditUpstream(ctx, c, identity, path, 409);
    return proxied(c, { error: 'configuration changed' }, 409);
  }
  const names = Array.isArray(body.workers)
    ? body.workers.filter((name): name is string => typeof name === 'string')
    : [];
  const results = names.map((name) => {
    const worker = findWorker(ctx.state, name);
    if (!worker) {
      return { name, success: false, message: 'worker not found' };
    }
    // 「未运行」跟主表的 phase 走；`offlineWorkers` 是强制报未运行的覆盖项。
    if (
      observability.offlineWorkers.includes(name) ||
      !isWorkerRunning(worker)
    ) {
      return { name, success: false, message: 'worker not running' };
    }
    observability.applied[name] = revision;
    return { name, success: true, message: '已下发' };
  });
  auditUpstream(ctx, c, identity, path, 200);
  return proxied(c, { results });
}

// #69
async function postObservability(ctx: MockContext, c: Ctx): Promise<Response> {
  const identity = adminGate(ctx, c);
  if (identity instanceof Response) return identity;
  const body = await objectBody(c);
  if (body instanceof Response) return body;
  if (body.action === 'test') return testConnection(ctx, c, body);
  if (body.action === 'apply') return applyToWorkers(ctx, c, identity, body);
  return json(c, { error: '未知可观测操作' }, 400);
}

/** H 组 #65–#69。 */
export function registerTracing(ctx: MockContext): void {
  const { api } = ctx;
  api.get('/api/agentteams/traces', (c) => getTraces(ctx, c), {
    name: 'traces.list',
  });
  api.get('/api/agentteams/traces/:traceId', (c) => getTrace(ctx, c), {
    name: 'traces.get',
  });
  api.get('/api/agentteams/observability', (c) => getObservability(ctx, c), {
    name: 'observability.get',
  });
  api.put('/api/agentteams/observability', (c) => putObservability(ctx, c), {
    name: 'observability.put',
  });
  api.post('/api/agentteams/observability', (c) => postObservability(ctx, c), {
    name: 'observability.action',
  });
  // Worker 被删后，它名下的「已下发 revision」记录与「强制未运行」开关项一并清掉。
  ctx.events.on('worker.deleted', ({ name }) => {
    const { observability } = ctx.state.governance;
    Reflect.deleteProperty(observability.applied, name);
    observability.offlineWorkers = observability.offlineWorkers.filter(
      (worker) => worker !== name,
    );
  });
}
