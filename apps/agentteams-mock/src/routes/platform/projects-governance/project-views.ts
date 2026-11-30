import type {
  ProjectRecord,
  ProjectsSlice,
  ProjectTask,
} from '../../../state/slices/projects';
import type { JsonObject } from '../../../types';

import { isoSeconds } from '../../../state/slices/projects';

/** 源 `normalizeNodeStatus`：原始任务状态 → `nodes[].status`（未知值一律 `blocked`）。 */
const NODE_STATUS: Record<string, string> = {
  '': 'pending',
  planned: 'pending',
  assigned: 'delegated',
  in_progress: 'in-progress',
  submitted: 'in-progress',
  completed: 'completed',
  revision: 'revision',
};

export function nodeStatus(raw: string): string {
  return NODE_STATUS[raw] ?? 'blocked';
}

/** 带 `?team=` 时按 (team, project_id) 找；团队对不上等同于不存在。 */
export function findProject(
  slice: ProjectsSlice,
  id: string,
  team: string | undefined,
): ProjectRecord | undefined {
  const project = slice.projects.find((row) => row.project_id === id);
  if (!project) return undefined;
  return team !== undefined && project.team_id !== team ? undefined : project;
}

/** #40 的一行。 */
export function summaryOf(project: ProjectRecord): JsonObject {
  return {
    project_id: project.project_id,
    title: project.title,
    status: project.status,
    plan_type: project.plan_type,
    team_id: project.team_id,
    mode: project.mode,
    created_at: project.created_at,
    updated_at: project.updated_at,
  };
}

function isEmptyValue(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

/** 源 `dedupeProjects`：同 `project_id` 的多行逐字段取第一个非空值。 */
export function dedupeProjects(rows: JsonObject[]): JsonObject[] {
  const merged = new Map<string, JsonObject>();
  for (const row of rows) {
    const id = typeof row.project_id === 'string' ? row.project_id : '';
    const key = id || JSON.stringify(row);
    const previous = merged.get(key);
    if (!previous) {
      merged.set(key, row);
      continue;
    }
    const out: JsonObject = { ...previous };
    for (const [field, value] of Object.entries(row)) {
      if (isEmptyValue(out[field]) && !isEmptyValue(value)) out[field] = value;
    }
    merged.set(key, out);
  }
  return [...merged.values()];
}

function taskDetail(project: ProjectRecord, task: ProjectTask): JsonObject {
  return {
    task_id: task.task_id,
    project_id: project.project_id,
    status: task.status,
    ...(task.spec_path === undefined ? {} : { spec_path: task.spec_path }),
    ...(task.assigned_to === undefined
      ? {}
      : { assigned_to: task.assigned_to }),
    ...(task.summary === undefined ? {} : { summary: task.summary }),
    ...(task.result_status === undefined
      ? {}
      : { result_status: task.result_status }),
    deliverables: task.deliverables,
    ...(task.result_path === undefined
      ? {}
      : { result_path: task.result_path }),
    ...(task.cancel_reason === undefined
      ? {}
      : { cancel_reason: task.cancel_reason }),
    history: task.history,
  };
}

/** 依赖全部完成、自己还没开工（`planned` / `assigned`）的任务。 */
function nextTasks(tasks: ProjectTask[]): string[] {
  const done = new Set(
    tasks.filter((task) => task.status === 'completed').map((t) => t.task_id),
  );
  return tasks
    .filter(
      (task) =>
        (task.status === 'planned' || task.status === 'assigned') &&
        task.depends_on.every((dependency) => done.has(dependency)),
    )
    .map((task) => task.task_id);
}

/**
 * `values.task_count`：按**归一化**状态计数（与 `nodes[].status` 同一套），
 * 前端类型注释是「per normalized status, e.g. { pending: 2, delegated: 1 }」。
 */
function taskCount(tasks: ProjectTask[]): Record<string, number> {
  const count: Record<string, number> = {};
  for (const task of tasks) {
    const status = nodeStatus(task.status);
    count[status] = (count[status] ?? 0) + 1;
  }
  return count;
}

/** #41（以及 #48–#51 成功后回的「刷新后的 workflow」）。 */
export function workflowOf(
  project: ProjectRecord,
  includeTasks: boolean,
): JsonObject {
  const { tasks } = project;
  const header = {
    project_id: project.project_id,
    title: project.title,
    status: project.status,
    plan_type: project.plan_type,
    team_id: project.team_id,
    mode: project.mode,
  };
  const interrupts =
    project.status === 'paused'
      ? [
          {
            id: 'int-resume-1',
            value: '项目已暂停',
            action_request: { action: 'resume' },
            config: {
              allow_ignore: false,
              allow_respond: false,
              allow_edit: false,
              allow_accept: true,
            },
            description: project.pause_reason || '人工暂停：等待确认',
          },
        ]
      : [];
  return {
    ...header,
    nodes: tasks.map((task) => ({
      id: task.task_id,
      name: task.title,
      status: nodeStatus(task.status),
      ...(task.assigned_to === undefined ? {} : { assignee: task.assigned_to }),
    })),
    edges: tasks.flatMap((task) =>
      task.depends_on.map((dependency) => ({
        source: dependency,
        target: task.task_id,
      })),
    ),
    next: nextTasks(tasks),
    interrupts,
    values: { ...header, task_count: taskCount(tasks) },
    ...(project.loop
      ? {
          loop: {
            ...project.loop,
            tasks: tasks.map((task) => ({
              task_id: task.task_id,
              title: task.title,
              ...(task.assigned_to === undefined
                ? {}
                : { assigned_to: task.assigned_to }),
              depends_on: task.depends_on,
              status: task.status,
            })),
          },
        }
      : {}),
    requester: project.requester,
    ...(project.source_room_id === undefined
      ? {}
      : { source_room_id: project.source_room_id }),
    ...(includeTasks
      ? { tasks_detail: tasks.map((task) => taskDetail(project, task)) }
      : {}),
    updated_by: project.updated_by,
    updated_at: project.updated_at,
    ...(project.pause_reason === undefined
      ? {}
      : { pause_reason: project.pause_reason }),
  };
}

/**
 * #43：所有任务的 `history` 摊平，旧 → 新（同一时刻按 seq 小的在前，再按任务次序）。
 * 前端 `lib/agentteams-projects-api.ts` 的约定是「oldest first (page 1 = the beginning)」，
 * 事件面板自己倒过来显示。
 */
export function eventsOf(project: ProjectRecord): JsonObject[] {
  const rows = project.tasks.flatMap((task, taskIndex) =>
    task.history.map((step) => ({ step, task, taskIndex })),
  );
  rows.sort(
    (a, b) =>
      Date.parse(a.step.ts) - Date.parse(b.step.ts) ||
      a.step.seq - b.step.seq ||
      a.taskIndex - b.taskIndex,
  );
  return rows.map(({ step, task }) => ({
    ts: step.ts,
    task_id: task.task_id,
    from: step.from,
    to: step.to,
    actor: step.actor,
    action: step.action,
    ...(step.note === undefined ? {} : { note: step.note }),
    seq: step.seq,
  }));
}

/**
 * 项目写操作（#47–#51）之前把当时的状态存成一份快照，插到列表头部。
 * 时间戳 = 毫秒时钟 + 6 位计数器（19 位纳秒串；同一毫秒内的多次写也不重复）。
 */
export function pushSnapshot(
  slice: ProjectsSlice,
  project: ProjectRecord,
  now: number,
): string {
  slice.counters.snapshot += 1;
  const low = String(slice.counters.snapshot % 1_000_000).padStart(6, '0');
  const timestamp = `${now}${low}`;
  const list = slice.snapshots[project.project_id] ?? [];
  list.unshift({
    timestamp,
    detail: {
      title: project.title,
      status: project.status,
      updated_by: project.updated_by,
      updated_at: project.updated_at,
      ...(project.pause_reason === undefined
        ? {}
        : { pause_reason: project.pause_reason }),
      tasks: project.tasks.map((task) => ({
        task_id: task.task_id,
        title: task.title,
        status: task.status,
      })),
    },
  });
  slice.snapshots[project.project_id] = list;
  return timestamp;
}

export function touch(
  project: ProjectRecord,
  actor: string,
  now: number,
): void {
  project.updated_by = actor;
  project.updated_at = isoSeconds(now);
}

/** #48 / #49 追加的信号事件（`origin: controller`、`payload.source: user`）。 */
export function pushSignal(
  slice: ProjectsSlice,
  project: ProjectRecord,
  eventType: 'SIG_PAUSE' | 'SIG_RESUME',
  now: number,
): void {
  slice.counters.signal += 1;
  const list = slice.signalEvents[project.project_id] ?? [];
  list.unshift({
    event_id: `sig-rt-${String(slice.counters.signal).padStart(4, '0')}`,
    task_id: '',
    ...(project.loop ? { loop_id: project.project_id } : {}),
    event_type: eventType,
    is_signal: eventType === 'SIG_PAUSE',
    source_event: { origin: 'controller' },
    ...(project.loop
      ? { iteration_index: project.loop.current_iteration }
      : {}),
    occurred_at: isoSeconds(now),
    payload: { source: 'user' },
  });
  slice.signalEvents[project.project_id] = list;
}

/** ETag 末尾的版本号加 1：`"m-proj-login-3"` → `"m-proj-login-4"`。 */
export function bumpEtag(etag: string): string {
  const match = /^(.*-)(\d+)"$/.exec(etag);
  if (!match) return `${etag.replace(/"$/, '')}-2"`;
  return `${match[1] ?? ''}${Number(match[2]) + 1}"`;
}
