import type { MockContext } from '../../../context';
import type {
  ProjectRecord,
  ProjectsSlice,
  ProjectTask,
} from '../../../state/slices/projects';
import type { Ctx, JsonObject } from '../../../types';

import { Buffer } from 'node:buffer';

import { proxyAuditPath } from '../../../http/registrar';
import { binary, json, param, query, readJson } from '../../../http/respond';
import { isoSeconds } from '../../../state/slices/projects';
import { isRecord } from '../../../types';
import {
  dedupeProjects,
  eventsOf,
  findProject,
  pushSignal,
  pushSnapshot,
  summaryOf,
  touch,
  workflowOf,
} from './project-views';
import {
  asString,
  forwardedQuery,
  intInRange,
  isTruthyFlag,
  NO_STORE,
  projectsOf,
  proxied,
  upstreamMessage,
  upstreamNotFound,
} from './shared';

const API_ERROR_MESSAGE = 'project store unavailable: minio unreachable';

/**
 * 「请求到了上游之后」的统一前置：Controller 不可达 → 代理的 502；
 * 项目 API 未部署 → Go mux 的 404 纯文本；端点失败 → 500 `{message}`。
 */
export function projectApiGate(ctx: MockContext, c: Ctx): null | Response {
  const down = ctx.controllerDown(c);
  if (down) return down;
  const { api } = projectsOf(ctx).config;
  if (api === 'not-deployed') return upstreamNotFound(c);
  if (api === 'error') return upstreamMessage(c, 500, API_ERROR_MESSAGE);
  return null;
}

function projectNotFound(c: Ctx): Response {
  return upstreamMessage(c, 404, 'project not found');
}

function upstreamPath(c: Ctx, id: string, suffix: string): string {
  return `/api/v1/projects/${encodeURIComponent(id)}${suffix}${forwardedQuery(c)}`;
}

function invalid(c: Ctx, what: string): Response {
  return upstreamMessage(c, 400, `invalid ${what}`);
}

// ---------------------------------------------------------------- #40

function listProjects(ctx: MockContext, c: Ctx): Response {
  const degraded = (status: number, error: string) =>
    proxiedList(c, {
      projects: [],
      total: 0,
      error,
      degraded: true,
      degradedReason: status >= 500 ? 'controller-error' : 'api-not-deployed',
    });
  if (!ctx.state.system.controller.healthy) {
    return degraded(
      502,
      '后端地址全部不可达 (all 1 backend address(es) unreachable)',
    );
  }
  const slice = projectsOf(ctx);
  if (slice.config.api === 'not-deployed') return degraded(404, 'HTTP 404');
  if (slice.config.api === 'error') return degraded(500, API_ERROR_MESSAGE);
  const team = query(c, 'team');
  const rows: JsonObject[] = [
    ...slice.projects
      .filter((project) => team === undefined || project.team_id === team)
      .map((project) => summaryOf(project)),
    ...slice.config.extraListRows,
  ];
  const projects = dedupeProjects(rows);
  return proxiedList(c, { projects, total: projects.length });
}

/** #40 的响应是 BFF 自己 `NextResponse.json` 出来的，不带代理的缓存头。 */
function proxiedList(c: Ctx, body: JsonObject): Response {
  return json(c, body);
}

// ---------------------------------------------------------------- 写操作

interface WriteTarget {
  actor: string;
  project: ProjectRecord;
  slice: ProjectsSlice;
}

/**
 * #48–#51 的共同前置：等级门槛（L3）→ 上游可达性 → 项目存在。
 * 审计路径带上转发的查询串（源里传给 `proxyToAgentTeams` 的就是它）。
 */
function writeTarget(
  ctx: MockContext,
  c: Ctx,
  resourceType: string,
  resourceName: string,
  suffix: string,
): Response | WriteTarget {
  const id = param(c, 'id');
  const denied = ctx.rbac.levelOnly(c, 'update', resourceType, resourceName);
  if (denied) return denied;
  proxyAuditPath(c, upstreamPath(c, id, suffix));
  const gate = projectApiGate(ctx, c);
  if (gate) return gate;
  const slice = projectsOf(ctx);
  const project = findProject(slice, id, query(c, 'team'));
  if (!project) return projectNotFound(c);
  return { actor: ctx.identity(c)?.username ?? '', project, slice };
}

async function pauseProject(ctx: MockContext, c: Ctx): Promise<Response> {
  const id = param(c, 'id');
  const target = writeTarget(ctx, c, 'project', id, '/pause');
  if (target instanceof Response) return target;
  const { actor, project, slice } = target;
  if (project.status === 'paused') {
    return upstreamMessage(c, 409, 'project is already paused');
  }
  if (project.status === 'completed') {
    return upstreamMessage(c, 409, 'cannot pause a completed project');
  }
  const body = await readJson(c);
  const reason = isRecord(body) ? asString(body.reason).trim() : '';
  const now = ctx.clock.now();
  pushSnapshot(slice, project, now);
  project.status = 'paused';
  if (reason) project.pause_reason = reason;
  else Reflect.deleteProperty(project, 'pause_reason');
  if (project.loop) {
    project.loop.status = 'paused';
    if (!project.loop.pause_sources.includes('user')) {
      project.loop.pause_sources.push('user');
    }
  }
  touch(project, actor, now);
  pushSignal(slice, project, 'SIG_PAUSE', now);
  return proxied(c, workflowOf(project, false));
}

function resumeProject(ctx: MockContext, c: Ctx): Response {
  const id = param(c, 'id');
  const target = writeTarget(ctx, c, 'project', id, '/resume');
  if (target instanceof Response) return target;
  const { actor, project, slice } = target;
  if (project.status !== 'paused') {
    return upstreamMessage(c, 409, 'project is not paused');
  }
  const now = ctx.clock.now();
  pushSnapshot(slice, project, now);
  project.status = 'active';
  Reflect.deleteProperty(project, 'pause_reason');
  if (project.loop) {
    project.loop.status = 'active';
    project.loop.pause_sources = project.loop.pause_sources.filter(
      (source) => source !== 'user',
    );
  }
  touch(project, actor, now);
  pushSignal(slice, project, 'SIG_RESUME', now);
  return proxied(c, workflowOf(project, false));
}

interface PlannedTask {
  assignedTo?: string;
  dependsOn: string[];
  taskId: string;
  title: string;
}

/** 解析 #50 的请求体；返回错误文案或任务表。 */
function parsePlan(body: unknown): PlannedTask[] | string {
  if (!isRecord(body) || !Array.isArray(body.tasks)) return 'tasks is required';
  const tasks: PlannedTask[] = [];
  for (const entry of body.tasks) {
    if (!isRecord(entry)) return 'task must be an object';
    const taskId = asString(entry.taskId).trim();
    if (!taskId) return 'task id is required';
    const dependsOn = Array.isArray(entry.dependsOn)
      ? entry.dependsOn.filter(
          (item): item is string => typeof item === 'string',
        )
      : [];
    const assignedTo = asString(entry.assignedTo).trim();
    tasks.push({
      taskId,
      title: asString(entry.title).trim() || taskId,
      dependsOn,
      ...(assignedTo ? { assignedTo } : {}),
    });
  }
  return tasks;
}

/** TeamHarness 的 DAG 校验：重复 id、依赖未知 id、有环。返回错误文案或 undefined。 */
function validatePlan(tasks: PlannedTask[]): string | undefined {
  const ids = new Set<string>();
  for (const task of tasks) {
    if (ids.has(task.taskId)) return `duplicate task id: ${task.taskId}`;
    ids.add(task.taskId);
  }
  for (const task of tasks) {
    const unknown = task.dependsOn.find((dependency) => !ids.has(dependency));
    if (unknown !== undefined) {
      return `task ${task.taskId} depends on unknown task ${unknown}`;
    }
  }
  // Kahn：能排完拓扑序就没有环。
  const remaining = new Map(
    tasks.map((task) => [task.taskId, new Set(task.dependsOn)]),
  );
  for (;;) {
    const ready = [...remaining.entries()]
      .filter(([, dependencies]) => dependencies.size === 0)
      .map(([taskId]) => taskId);
    if (ready.length === 0) break;
    for (const taskId of ready) remaining.delete(taskId);
    for (const dependencies of remaining.values()) {
      for (const taskId of ready) dependencies.delete(taskId);
    }
  }
  return remaining.size > 0 ? 'task dependency cycle detected' : undefined;
}

async function replanProject(ctx: MockContext, c: Ctx): Promise<Response> {
  const id = param(c, 'id');
  const target = writeTarget(ctx, c, 'project', id, '/replan');
  if (target instanceof Response) return target;
  const { actor, project, slice } = target;
  const plan = parsePlan(await readJson(c));
  if (typeof plan === 'string') return upstreamMessage(c, 400, plan);
  if (project.plan_type !== 'dag') {
    return upstreamMessage(c, 409, 'replan is only supported for dag projects');
  }
  if (project.status !== 'active') {
    return upstreamMessage(c, 409, `cannot replan a ${project.status} project`);
  }
  const problem = validatePlan(plan);
  if (problem !== undefined) return upstreamMessage(c, 400, problem);
  const kept = new Set(plan.map((task) => task.taskId));
  const droppedRunning = project.tasks.some(
    (task) => task.status === 'in_progress' && !kept.has(task.task_id),
  );
  if (droppedRunning) {
    return proxied(c, { error: 'cannot replan while tasks are running' }, 409);
  }
  const now = ctx.clock.now();
  pushSnapshot(slice, project, now);
  const existing = new Map(project.tasks.map((task) => [task.task_id, task]));
  project.tasks = plan.map((planned): ProjectTask => {
    const previous = existing.get(planned.taskId);
    if (previous) {
      const next: ProjectTask = {
        ...previous,
        title: planned.title,
        depends_on: planned.dependsOn,
      };
      if (planned.assignedTo) next.assigned_to = planned.assignedTo;
      else Reflect.deleteProperty(next, 'assigned_to');
      return next;
    }
    return {
      task_id: planned.taskId,
      title: planned.title,
      status: 'planned',
      ...(planned.assignedTo ? { assigned_to: planned.assignedTo } : {}),
      depends_on: planned.dependsOn,
      deliverables: [],
      history: [
        {
          ts: isoSeconds(now),
          from: '',
          to: 'planned',
          action: 'create',
          actor,
          seq: 1,
        },
      ],
    };
  });
  touch(project, actor, now);
  return proxied(c, workflowOf(project, false));
}

const TERMINAL_STATUSES = new Set(['cancelled', 'completed', 'failed']);

async function cancelTask(ctx: MockContext, c: Ctx): Promise<Response> {
  const id = param(c, 'id');
  const taskId = param(c, 'taskId');
  const target = writeTarget(
    ctx,
    c,
    'project.task',
    `${id}/${taskId}`,
    `/tasks/${encodeURIComponent(taskId)}/cancel`,
  );
  if (target instanceof Response) return target;
  const { actor, project, slice } = target;
  const body = await readJson(c);
  const reason = isRecord(body) ? asString(body.reason).trim() : '';
  if (!reason) return upstreamMessage(c, 400, 'reason is required');
  const task = project.tasks.find((row) => row.task_id === taskId);
  if (!task) return upstreamMessage(c, 404, 'task not found in project');
  if (TERMINAL_STATUSES.has(task.status)) {
    return upstreamMessage(
      c,
      409,
      `cannot cancel terminal task: ${task.status}`,
    );
  }
  const replacement = isRecord(body) ? asString(body.replacementTaskId) : '';
  if (
    replacement &&
    !project.tasks.some((row) => row.task_id === replacement)
  ) {
    return upstreamMessage(c, 400, 'replacement task not found in project');
  }
  const now = ctx.clock.now();
  pushSnapshot(slice, project, now);
  task.history.push({
    ts: isoSeconds(now),
    from: task.status,
    to: 'cancelled',
    action: 'cancel',
    actor,
    note: reason,
    seq: (task.history.at(-1)?.seq ?? 0) + 1,
  });
  task.status = 'cancelled';
  task.cancel_reason = reason;
  touch(project, actor, now);
  return proxied(c, workflowOf(project, false));
}

// ---------------------------------------------------------------- 只读

/** 只读接口的共同前置：上游可达性 → 项目存在。 */
function readTarget(
  ctx: MockContext,
  c: Ctx,
): Response | { project: ProjectRecord; slice: ProjectsSlice } {
  const gate = projectApiGate(ctx, c);
  if (gate) return gate;
  const slice = projectsOf(ctx);
  const project = findProject(slice, param(c, 'id'), query(c, 'team'));
  if (!project) return projectNotFound(c);
  return { project, slice };
}

function getWorkflow(ctx: MockContext, c: Ctx): Response {
  const target = readTarget(ctx, c);
  if (target instanceof Response) return target;
  const includeTasks = isTruthyFlag(query(c, 'includeTasks'));
  return proxied(c, workflowOf(target.project, includeTasks));
}

function getAttention(ctx: MockContext, c: Ctx): Response {
  const target = readTarget(ctx, c);
  if (target instanceof Response) return target;
  const { project, slice } = target;
  const limit = intInRange(query(c, 'limit'), 1, 500, 200);
  if (limit === undefined) return invalid(c, 'limit');
  const includeResolved = isTruthyFlag(query(c, 'include_resolved'));
  const items = (slice.attention[project.project_id] ?? [])
    .filter((item) => includeResolved || !item.resolved)
    .slice(0, limit);
  return proxied(c, {
    project_id: project.project_id,
    items,
    count: items.length,
  });
}

function getEvents(ctx: MockContext, c: Ctx): Response {
  const target = readTarget(ctx, c);
  if (target instanceof Response) return target;
  const limit = intInRange(query(c, 'limit'), 1, 200, 50);
  if (limit === undefined) return invalid(c, 'limit');
  const all = eventsOf(target.project);
  // cursor = 下一页起始下标（十进制字符串）。
  const start = intInRange(query(c, 'cursor'), 0, all.length, 0);
  if (start === undefined) return invalid(c, 'cursor');
  const end = start + limit;
  return proxied(c, {
    project_id: target.project.project_id,
    events: all.slice(start, end),
    ...(end < all.length ? { next_cursor: String(end) } : {}),
  });
}

function getHistory(ctx: MockContext, c: Ctx): Response {
  const target = readTarget(ctx, c);
  if (target instanceof Response) return target;
  const { project, slice } = target;
  return proxied(c, {
    project_id: project.project_id,
    snapshots: (slice.snapshots[project.project_id] ?? []).map((snapshot) => ({
      timestamp: snapshot.timestamp,
    })),
  });
}

function getSnapshot(ctx: MockContext, c: Ctx): Response {
  const target = readTarget(ctx, c);
  if (target instanceof Response) return target;
  const { project, slice } = target;
  const ts = param(c, 'ts');
  const snapshot = (slice.snapshots[project.project_id] ?? []).find(
    (row) => row.timestamp === ts,
  );
  if (!snapshot) return upstreamMessage(c, 404, 'snapshot not found');
  return proxied(c, snapshot.detail);
}

/** #53 的游标：base64url(`<occurred_at>\0<event_id>`)，指向上一页的最后一条。 */
function encodeCursor(occurredAt: string, eventId: string): string {
  return Buffer.from(`${occurredAt}\0${eventId}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): string | undefined {
  if (!/^[\w-]+$/.test(cursor)) return undefined;
  const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
  const separator = decoded.indexOf('\0');
  if (separator <= 0 || separator === decoded.length - 1) return undefined;
  return decoded.slice(separator + 1);
}

function getSignalEvents(ctx: MockContext, c: Ctx): Response {
  const target = readTarget(ctx, c);
  if (target instanceof Response) return target;
  const { project, slice } = target;
  const limit = intInRange(query(c, 'limit'), 1, 200, 50);
  if (limit === undefined) return invalid(c, 'limit');
  const since = query(c, 'since');
  const sinceMs = since === undefined ? undefined : Date.parse(since);
  if (sinceMs !== undefined && Number.isNaN(sinceMs)) {
    return invalid(c, 'since');
  }
  const types = new Set(
    (c.req.queries('type') ?? [])
      .flatMap((value) => value.split(','))
      .map((value) => value.trim())
      .filter(Boolean),
  );
  const task = query(c, 'task') ?? query(c, 'taskId');
  let events = (slice.signalEvents[project.project_id] ?? []).filter(
    (event) =>
      (types.size === 0 || types.has(event.event_type)) &&
      (task === undefined || event.task_id === task) &&
      (sinceMs === undefined || Date.parse(event.occurred_at) >= sinceMs),
  );
  const cursor = query(c, 'cursor');
  if (cursor !== undefined) {
    const lastId = decodeCursor(cursor);
    const index =
      lastId === undefined
        ? -1
        : events.findIndex((event) => event.event_id === lastId);
    if (index === -1) return invalid(c, 'cursor');
    events = events.slice(index + 1);
  }
  const cap = slice.config.signalPageCap;
  const size = cap > 0 ? Math.min(limit, cap) : limit;
  const page = events.slice(0, size);
  const last = page.at(-1);
  return proxied(c, {
    project_id: project.project_id,
    events: page,
    count: page.length,
    ...(events.length > size && last
      ? { next_cursor: encodeCursor(last.occurred_at, last.event_id) }
      : {}),
  });
}

function getSpawns(ctx: MockContext, c: Ctx): Response {
  const target = readTarget(ctx, c);
  if (target instanceof Response) return target;
  const { project, slice } = target;
  return proxied(c, {
    project_id: project.project_id,
    workers: slice.spawns[project.project_id] ?? [],
  });
}

function getSpawnMessages(ctx: MockContext, c: Ctx): Response {
  const target = readTarget(ctx, c);
  if (target instanceof Response) return target;
  const { project, slice } = target;
  const limit = intInRange(query(c, 'limit'), 1, 50, 50);
  if (limit === undefined) return invalid(c, 'limit');
  const sessionId = param(c, 'sessionId');
  const owned = (slice.spawns[project.project_id] ?? []).some((worker) =>
    worker.spawns.some((spawn) => spawn.session_id === sessionId),
  );
  const session = owned ? slice.spawnMessages[sessionId] : undefined;
  if (!session) return upstreamMessage(c, 404, 'session not found');
  const truncated = session.messages.length > limit;
  return proxied(c, {
    session_id: session.session_id,
    task: session.task,
    // 只回最近的 `limit` 条；被截掉时 `has_more` 为真。
    messages: truncated ? session.messages.slice(-limit) : session.messages,
    has_more: session.has_more || truncated,
  });
}

function isSafeArtifactPath(path: string): boolean {
  if (path.startsWith('/') || path.includes('\\')) return false;
  return path.split('/').every((segment) => segment !== '' && segment !== '..');
}

function getArtifact(ctx: MockContext, c: Ctx): Response {
  const target = readTarget(ctx, c);
  if (target instanceof Response) return target;
  const { project, slice } = target;
  const taskId = param(c, 'taskId');
  const task = project.tasks.find((row) => row.task_id === taskId);
  if (!task) return upstreamMessage(c, 404, 'task not found in project');
  const path = query(c, 'path') ?? task.result_path;
  if (path !== undefined && !isSafeArtifactPath(path)) {
    return upstreamMessage(c, 400, 'invalid artifact path');
  }
  const artifact = slice.artifacts.find(
    (row) =>
      row.project_id === project.project_id &&
      row.task_id === taskId &&
      row.path === path,
  );
  if (!artifact) return upstreamMessage(c, 404, 'artifact not found');
  const bytes =
    artifact.base64 === undefined
      ? Buffer.from(artifact.text ?? '', 'utf8')
      : Buffer.from(artifact.base64, 'base64');
  const fileName = artifact.path.split('/').at(-1) ?? artifact.path;
  // 流式代理：只带上游 content-type、透传的 content-disposition 与 cache-control。
  return binary(c, bytes, {
    'content-type': artifact.contentType,
    'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    'cache-control': NO_STORE,
  });
}

/** E 组 #40–#45、#48–#55（meta 四条在 `./project-meta.ts`）。 */
export function registerProjects(ctx: MockContext): void {
  const { api } = ctx;
  api.get('/api/agentteams/projects', (c) => listProjects(ctx, c), {
    name: 'projects.list',
  });
  api.get('/api/agentteams/projects/:id/workflow', (c) => getWorkflow(ctx, c), {
    name: 'projects.workflow',
  });
  api.get(
    '/api/agentteams/projects/:id/attention',
    (c) => getAttention(ctx, c),
    { name: 'projects.attention' },
  );
  api.get('/api/agentteams/projects/:id/events', (c) => getEvents(ctx, c), {
    name: 'projects.events',
  });
  api.get('/api/agentteams/projects/:id/history', (c) => getHistory(ctx, c), {
    name: 'projects.history.list',
  });
  api.get(
    '/api/agentteams/projects/:id/history/:ts',
    (c) => getSnapshot(ctx, c),
    { name: 'projects.history.get' },
  );
  api.post('/api/agentteams/projects/:id/pause', (c) => pauseProject(ctx, c), {
    audit: 'proxy',
    name: 'projects.pause',
  });
  api.post(
    '/api/agentteams/projects/:id/resume',
    (c) => resumeProject(ctx, c),
    { audit: 'proxy', name: 'projects.resume' },
  );
  api.post(
    '/api/agentteams/projects/:id/replan',
    (c) => replanProject(ctx, c),
    { audit: 'proxy', name: 'projects.replan' },
  );
  api.post(
    '/api/agentteams/projects/:id/tasks/:taskId/cancel',
    (c) => cancelTask(ctx, c),
    { audit: 'proxy', name: 'projects.tasks.cancel' },
  );
  api.get(
    '/api/agentteams/projects/:id/tasks/:taskId/artifact',
    (c) => getArtifact(ctx, c),
    { name: 'projects.tasks.artifact' },
  );
  api.get(
    '/api/agentteams/projects/:id/signal-events',
    (c) => getSignalEvents(ctx, c),
    { name: 'projects.signal-events' },
  );
  api.get('/api/agentteams/projects/:id/spawns', (c) => getSpawns(ctx, c), {
    name: 'projects.spawns.list',
  });
  api.get(
    '/api/agentteams/projects/:id/spawns/:sessionId/messages',
    (c) => getSpawnMessages(ctx, c),
    { name: 'projects.spawns.messages' },
  );
}
