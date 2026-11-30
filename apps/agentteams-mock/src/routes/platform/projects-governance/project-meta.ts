import type { MockContext } from '../../../context';
import type {
  MetaRecord,
  ProjectsSlice,
  TaskMetaRecord,
} from '../../../state/slices/projects';
import type { Ctx } from '../../../types';

import { proxyAuditPath } from '../../../http/registrar';
import { param, query } from '../../../http/respond';
import { isRecord } from '../../../types';
import { bumpEtag, findProject, pushSnapshot, touch } from './project-views';
import { projectApiGate } from './projects';
import {
  forwardedQuery,
  projectsOf,
  proxied,
  proxiedText,
  upstreamMessage,
} from './shared';

/** meta.json 原文 + ETag（代理透传 `etag` 头；content-type 是上游的 `application/json`）。 */
function metaResponse(c: Ctx, record: MetaRecord): Response {
  return proxiedText(c, record.raw, 200, {
    'content-type': 'application/json',
    etag: record.etag,
  });
}

/** 四条 meta 路由的共同前置：上游可达性 → 旧 Controller 没有 meta 接口（405）。 */
function metaGate(ctx: MockContext, c: Ctx): null | Response {
  const gate = projectApiGate(ctx, c);
  if (gate) return gate;
  if (projectsOf(ctx).config.metaUnsupported) {
    return proxiedText(c, 'Method Not Allowed\n', 405);
  }
  return null;
}

type Parsed = { error: Response } | { raw: string; title: string | undefined };

/**
 * PUT 的校验链（Controller 侧）：等级 → If-Match → ETag → 体必须是 JSON 对象。
 * 通过后返回原文与其中的 `title`（字符串时才有）。
 */
async function checkWrite(
  ctx: MockContext,
  c: Ctx,
  current: MetaRecord,
): Promise<Parsed> {
  const { metaWriteMinLevel } = projectsOf(ctx).config;
  const level = ctx.identity(c)?.level ?? 1;
  if (level < metaWriteMinLevel) {
    return { error: upstreamMessage(c, 403, 'forbidden') };
  }
  const ifMatch = c.req.header('if-match');
  if (!ifMatch) {
    return {
      error: proxied(
        c,
        {
          code: 'precondition_required',
          message: 'If-Match header is required',
        },
        428,
      ),
    };
  }
  if (ifMatch !== current.etag) {
    return { error: proxied(c, { code: 'conflict' }, 409) };
  }
  const raw = await c.req.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = undefined;
  }
  if (!isRecord(parsed)) {
    return { error: upstreamMessage(c, 400, 'meta must be a JSON object') };
  }
  const title =
    typeof parsed.title === 'string' && parsed.title.trim() !== ''
      ? parsed.title
      : undefined;
  return { raw, title };
}

// ---------------------------------------------------------------- 项目 meta

function projectMetaOf(slice: ProjectsSlice, id: string): MetaRecord {
  const saved = slice.projectMeta[id];
  if (saved) return saved;
  const project = slice.projects.find((row) => row.project_id === id);
  return {
    etag: `"m-${id}-1"`,
    raw: JSON.stringify({
      title: project?.title ?? '',
      status: project?.status ?? '',
      plan_type: project?.plan_type ?? 'dag',
    }),
  };
}

function getProjectMeta(ctx: MockContext, c: Ctx): Response {
  const gate = metaGate(ctx, c);
  if (gate) return gate;
  const slice = projectsOf(ctx);
  const project = findProject(slice, param(c, 'id'), undefined);
  if (!project) return upstreamMessage(c, 404, 'project not found');
  return metaResponse(c, projectMetaOf(slice, project.project_id));
}

async function putProjectMeta(ctx: MockContext, c: Ctx): Promise<Response> {
  const id = param(c, 'id');
  proxyAuditPath(c, `/api/v1/projects/${encodeURIComponent(id)}/meta`);
  const gate = metaGate(ctx, c);
  if (gate) return gate;
  const slice = projectsOf(ctx);
  const project = findProject(slice, id, undefined);
  if (!project) return upstreamMessage(c, 404, 'project not found');
  const current = projectMetaOf(slice, id);
  const checked = await checkWrite(ctx, c, current);
  if ('error' in checked) return checked.error;
  const now = ctx.clock.now();
  pushSnapshot(slice, project, now);
  const next: MetaRecord = { etag: bumpEtag(current.etag), raw: checked.raw };
  slice.projectMeta[id] = next;
  if (checked.title !== undefined) project.title = checked.title;
  touch(project, ctx.identity(c)?.username ?? '', now);
  return metaResponse(c, next);
}

// ---------------------------------------------------------------- 任务 meta

interface TaskMetaTarget {
  /** `taskMeta` 里已有的那条；没有时是按任务表现造的（PUT 成功才落库）。 */
  record: TaskMetaRecord;
  saved: boolean;
}

/**
 * 任务 id 只在团队内唯一：先收集「哪些团队有这个任务」，再按 `?team=` 消歧。
 * 多个团队都有且没带 `team` → 409 `ambiguous_task`。
 */
function taskMetaTarget(
  slice: ProjectsSlice,
  c: Ctx,
  taskId: string,
): Response | TaskMetaTarget {
  const titles = new Map<string, string>();
  for (const project of slice.projects) {
    const task = project.tasks.find((row) => row.task_id === taskId);
    if (task && !titles.has(project.team_id)) {
      titles.set(project.team_id, task.title);
    }
  }
  for (const record of slice.taskMeta) {
    if (record.task_id === taskId && !titles.has(record.team)) {
      titles.set(record.team, '');
    }
  }
  const requested = query(c, 'team');
  let team = requested;
  if (requested === undefined) {
    if (titles.size > 1) return proxied(c, { code: 'ambiguous_task' }, 409);
    team = [...titles.keys()][0];
  }
  if (team === undefined || !titles.has(team)) {
    return upstreamMessage(c, 404, 'task not found');
  }
  const saved = slice.taskMeta.find(
    (record) => record.task_id === taskId && record.team === team,
  );
  if (saved) return { record: saved, saved: true };
  return {
    record: {
      team,
      task_id: taskId,
      etag: `"m-task-${team}-${taskId}-1"`,
      raw: JSON.stringify({ task_id: taskId, title: titles.get(team) ?? '' }),
    },
    saved: false,
  };
}

function getTaskMeta(ctx: MockContext, c: Ctx): Response {
  const gate = metaGate(ctx, c);
  if (gate) return gate;
  const target = taskMetaTarget(projectsOf(ctx), c, param(c, 'id'));
  if (target instanceof Response) return target;
  return metaResponse(c, target.record);
}

async function putTaskMeta(ctx: MockContext, c: Ctx): Promise<Response> {
  const taskId = param(c, 'id');
  proxyAuditPath(
    c,
    `/api/v1/tasks/${encodeURIComponent(taskId)}/meta${forwardedQuery(c)}`,
  );
  const gate = metaGate(ctx, c);
  if (gate) return gate;
  const slice = projectsOf(ctx);
  const target = taskMetaTarget(slice, c, taskId);
  if (target instanceof Response) return target;
  const { record, saved } = target;
  const checked = await checkWrite(ctx, c, record);
  if ('error' in checked) return checked.error;
  record.etag = bumpEtag(record.etag);
  record.raw = checked.raw;
  if (!saved) slice.taskMeta.push(record);
  const now = ctx.clock.now();
  const actor = ctx.identity(c)?.username ?? '';
  for (const project of slice.projects) {
    if (project.team_id !== record.team) continue;
    const task = project.tasks.find((row) => row.task_id === taskId);
    if (!task) continue;
    if (checked.title !== undefined) task.title = checked.title;
    touch(project, actor, now);
  }
  return metaResponse(c, record);
}

/** #46 / #47（项目 meta）与 #56 / #57（任务 meta）。 */
export function registerProjectMeta(ctx: MockContext): void {
  const { api } = ctx;
  api.get('/api/agentteams/projects/:id/meta', (c) => getProjectMeta(ctx, c), {
    name: 'projects.meta.get',
  });
  api.put('/api/agentteams/projects/:id/meta', (c) => putProjectMeta(ctx, c), {
    audit: 'proxy',
    name: 'projects.meta.put',
  });
  api.get('/api/agentteams/tasks/:id/meta', (c) => getTaskMeta(ctx, c), {
    name: 'tasks.meta.get',
  });
  api.put('/api/agentteams/tasks/:id/meta', (c) => putTaskMeta(ctx, c), {
    audit: 'proxy',
    name: 'tasks.meta.put',
  });
}
