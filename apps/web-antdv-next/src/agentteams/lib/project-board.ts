/**
 * Split out of `hooks/use-projects.ts`: the pure Controller-workflow → board
 * mapping. `hooks/use-projects.ts` re-exports `workflowToBoard`.
 */
import type {
  ProjectSummary,
  WorkflowResponse,
} from '@/lib/agentteams-projects-api';
import type {
  BoardProject,
  BoardTask,
  TaskStatus,
} from '@/lib/task-board-types';

/** Sortable timestamp for an API project. The current controller
 * `ListProjects` (projectSummary) returns NO timestamps (source-verified:
 * the struct carries project_id/title/status/plan_type/team_id/mode only);
 * `created_at`/`updated_at` are declared optional on ProjectSummary and light
 * up automatically once the controller adds them (its lifecycle write API
 * already persists `updated_at` into meta.json). Fallback chain — same
 * semantics as the plugin's projectActivityTs:
 *   updated_at ?? created_at ?? date embedded in project_id (YYYYMMDD) ?? 0.
 * Callers park 0-timestamp entries at the bottom (name-order fallback), so
 * "时间 新→旧" degrades honestly instead of silently sorting by name while
 * claiming to sort by time. */
export function projectActivityTs(p: ProjectSummary): number {
  const raw = p.updated_at ?? p.created_at;
  let best = 0;
  if (typeof raw === 'string') best = Date.parse(raw) || 0;
  else if (typeof raw === 'number') best = raw;
  const m = String(p.project_id || '').match(/(20\d{6})/);
  if (m) {
    const approx = new Date(
      Number(m[1]!.slice(0, 4)),
      Number(m[1]!.slice(4, 6)) - 1,
      Number(m[1]!.slice(6, 8)),
    ).getTime();
    if (approx > best) best = approx;
  }
  return best;
}

/** Workflow node status → board TaskStatus. Mirrors the controller's
 * normalizeTaskStatus: revision keeps its own board column (需修订) so the
 * board and the projects section render the same task identically. */
function workflowStatusToTaskStatus(status?: string): TaskStatus {
  switch (status) {
    case '':
    case 'pending':
    case 'planned': {
      return 'pending';
    }
    case 'assigned':
    case 'delegated': {
      return 'assigned';
    }
    case 'blocked':
    case 'cancelled': {
      return 'blocked';
    }
    case 'completed': {
      return 'completed';
    }
    case 'error':
    case 'failed': {
      return 'failed';
    }
    case 'in-progress':
    case 'in_progress': {
      return 'in_progress';
    }
    case 'revision': {
      return 'revision';
    }
    case 'submitted': {
      return 'submitted';
    }
    default: {
      return 'unknown';
    }
  }
}

function resultStatusToOutcome(resultStatus?: string): BoardTask['outcome'] {
  switch (resultStatus) {
    case 'BLOCKED': {
      return 'BLOCKED';
    }
    case 'REVISION_NEEDED': {
      return 'REVISION_NEEDED';
    }
    case 'SUCCESS': {
      return 'SUCCESS';
    }
    case 'SUCCESS_WITH_NOTES': {
      return 'SUCCESS_WITH_NOTES';
    }
    default: {
      return null;
    }
  }
}

/** Map the Controller projects + workflows to the task-board shapes so the
 * existing board UI renders from the API primary source (D5). Dependencies
 * are rebuilt from workflow edges (edge source → target means target depends
 * on source) — this is also the D8 data-source upgrade for the DAG view. */
export function workflowToBoard(
  projects: ProjectSummary[],
  workflows: Map<string, WorkflowResponse>,
): { projects: BoardProject[]; tasks: BoardTask[] } {
  const boardTasks: BoardTask[] = [];
  const boardProjects: BoardProject[] = [];

  for (const proj of projects) {
    const wf = workflows.get(proj.project_id);
    boardProjects.push({
      runId: proj.project_id,
      name: proj.title,
      status: proj.status,
      roomId: wf?.source_room_id ?? '',
      // Team scoping for the workflow detail panel: keeps useProjectWorkflow's
      // queryKey ('any' fallback) identical to useApiTaskBoard's list query.
      teamId: proj.team_id,
      leader: wf?.requester || undefined,
      workers: [],
      phases: [], // plan.md phases are MinIO-only; the API board renders tasks directly
      // 9/17 round-7 fix: the board's time sort read this and always got 0 →
      // "时间 新→旧" silently degenerated to name order. Derive a real
      // activity timestamp (controller fields when present, else project_id
      // date) so the sort is truthful.
      createdAt: projectActivityTs(proj),
      completedAt: undefined,
      source: 'api',
    });
    if (!wf) continue;

    // Dependencies: edge source -> target means target depends on source.
    const dependsOf = new Map<string, string[]>();
    for (const edge of wf.edges) {
      const list = dependsOf.get(edge.target) ?? [];
      list.push(edge.source);
      dependsOf.set(edge.target, list);
    }

    // Per-task detail (result_status → outcome) when includeTasks was fetched.
    const detailByTask = new Map(
      (wf.tasks_detail ?? []).map((t) => [t.task_id, t]),
    );

    for (const node of wf.nodes) {
      const detail = detailByTask.get(node.id);
      boardTasks.push({
        runId: node.id,
        title: node.name || node.id,
        status: workflowStatusToTaskStatus(detail?.status ?? node.status),
        assignedTo: node.assignee ?? '',
        projectId: proj.project_id,
        roomId: wf.source_room_id ?? '',
        dependsOn: dependsOf.get(node.id) ?? [],
        createdAt: 0,
        // The workflow API does not expose per-task timestamps; completedAt
        // stays unset until the controller schema adds one.
        completedAt: undefined,
        outcome: resultStatusToOutcome(detail?.result_status),
        spec: detail?.summary || undefined,
        source: 'api',
      });
    }
  }

  return { tasks: boardTasks, projects: boardProjects };
}
