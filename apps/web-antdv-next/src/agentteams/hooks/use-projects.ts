import type { WorkflowResponse } from '@/lib/agentteams-projects-api';
import type { QueryClient } from '@tanstack/vue-query';

import type { MaybeRefOrGetter } from 'vue';

import { computed, toValue } from 'vue';

import {
  cancelProjectTask,
  getProjectWorkflow,
  listProjects,
  pauseProject,
  replanProject,
  resumeProject,
} from '@/lib/agentteams-projects-api';
import { workflowToBoard } from '@/lib/project-board';
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/vue-query';

export { projectActivityTs, workflowToBoard } from '@/lib/project-board';

/**
 * Fetch the AgentTeams project list through the dashboard proxy
 * (`GET /api/agentteams/projects`). The full ProjectListResponse is
 * returned so callers can distinguish a real empty list from a degraded
 * controller (`degraded` / `degradedReason` / `error`).
 */
export function useProjects(enabled: MaybeRefOrGetter<boolean> = true) {
  return useQuery({
    queryKey: ['agentteams-projects'],
    queryFn: () => listProjects(),
    enabled: () => toValue(enabled),
    refetchInterval: 15_000,
    retry: 1,
    placeholderData: (previousData) => previousData,
    // Don't take the whole overview / task board down with the section
    // error boundary when a controller hiccup 500s the list endpoint; let
    // useApiTaskBoard's `degraded` fallback (D5) take over instead.
    throwOnError: false,
  });
}

/**
 * Fetch one project's workflow graph (with task detail) through the
 * dashboard proxy (`GET /api/agentteams/projects/{id}/workflow?includeTasks=true`).
 * Disabled until a project id is selected.
 */
export function useProjectWorkflow(
  projectId: MaybeRefOrGetter<null | string>,
  teamId?: MaybeRefOrGetter<string | undefined>,
) {
  return useQuery({
    queryKey: computed(() => [
      'agentteams-project-workflow',
      toValue(teamId) ?? 'any',
      toValue(projectId) ?? 'none',
    ]),
    queryFn: () =>
      getProjectWorkflow(toValue(projectId) as string, {
        includeTasks: true,
        teamId: toValue(teamId),
      }),
    enabled: () => !!toValue(projectId),
    // Keep the detail fresh while a project is selected — mutations elsewhere
    // (e.g. an agent completing tasks) would otherwise never show up without
    // a manual refresh.
    refetchInterval: 15_000,
    retry: 1,
    // Same defensive contract as useProjects: a single detail-fetch failure
    // (404 on a deleted project, 500 on a controller hiccup) used to trip
    // the section error boundary and wipe the project view entirely. Drop
    // the failure to the query state so callers can show a "数据加载失败"
    // badge instead of the "模块遇到了问题" card.
    throwOnError: false,
  });
}

/**
 * Shared cache invalidation for project write mutations (#1172): after a
 * pause/resume/replan the controller returns the refreshed workflow, but we
 * invalidate the queries anyway so list + detail re-sync with the new
 * status (the mutation's onSuccess also updates the detail cache directly).
 */
function invalidateProjectQueries(
  queryClient: QueryClient,
  projectId: string,
  teamId?: string,
) {
  const detailKey = ['agentteams-project-workflow', teamId ?? 'any', projectId];
  queryClient.invalidateQueries({ queryKey: detailKey });
  queryClient.invalidateQueries({ queryKey: ['agentteams-projects'] });
}

/** Pause the currently selected project, then refresh list + detail. */
export function usePauseProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      projectId: string;
      reason?: string;
      teamId?: string;
    }) =>
      pauseProject(args.projectId, {
        reason: args.reason,
        teamId: args.teamId,
      }),
    // Cache keys must match the subscription keys, which are built from the
    // REQUEST-time teamId (`teamId ?? 'any'`). Using the response's team_id
    // here writes a key nobody subscribes to when the request had no teamId
    // but the controller returns one (panel would lag up to refetchInterval).
    onSuccess: (workflow, args) => {
      queryClient.setQueryData(
        ['agentteams-project-workflow', args.teamId ?? 'any', args.projectId],
        workflow,
      );
      invalidateProjectQueries(queryClient, args.projectId, args.teamId);
    },
  });
}

/** Resume a paused project, then refresh list + detail. */
export function useResumeProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: { projectId: string; teamId?: string }) =>
      resumeProject(args.projectId, { teamId: args.teamId }),
    onSuccess: (workflow, args) => {
      queryClient.setQueryData(
        ['agentteams-project-workflow', args.teamId ?? 'any', args.projectId],
        workflow,
      );
      invalidateProjectQueries(queryClient, args.projectId, args.teamId);
    },
  });
}

/**
 * Replace a DAG project's plan (JSON tasks payload from the replan dialog),
 * then refresh list + detail.
 */
export function useReplanProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      projectId: string;
      tasks: unknown[];
      teamId?: string;
    }) => replanProject(args.projectId, args.tasks, { teamId: args.teamId }),
    onSuccess: (workflow, args) => {
      queryClient.setQueryData(
        ['agentteams-project-workflow', args.teamId ?? 'any', args.projectId],
        workflow,
      );
      invalidateProjectQueries(queryClient, args.projectId, args.teamId);
    },
  });
}

/** Cancel a single task in a project, then refresh list + detail. */
export function useCancelProjectTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      projectId: string;
      reason: string;
      replacementTaskId?: string;
      taskId: string;
      teamId?: string;
    }) =>
      cancelProjectTask(args.projectId, args.taskId, {
        reason: args.reason,
        replacementTaskId: args.replacementTaskId,
        teamId: args.teamId,
      }),
    onSuccess: (workflow, args) => {
      queryClient.setQueryData(
        ['agentteams-project-workflow', args.teamId ?? 'any', args.projectId],
        workflow,
      );
      invalidateProjectQueries(queryClient, args.projectId, args.teamId);
    },
  });
}

// ----- Task board primary source (D5): Controller API over MinIO -----

/**
 * Primary task-board source: Controller projects + per-project workflow
 * (cap 20), mapped to the board shapes. Falls back to the MinIO board when
 * the API is degraded (list 404 = not deployed / 500 = controller error).
 */
export function useApiTaskBoard() {
  const listQuery = useProjects();
  const queryClient = useQueryClient();

  const projects = computed(() =>
    (listQuery.data.value?.projects ?? []).slice(0, 20),
  );

  // Degraded = list endpoint responded with a degraded payload (404 API not
  // deployed / 500 controller error) OR the request failed entirely (network
  // / proxy down). In both cases the caller falls back to the MinIO board —
  // otherwise the board would render blank on a proxy outage.
  const degraded = computed(
    () =>
      listQuery.data.value?.degraded === true ||
      listQuery.isError.value === true,
  );

  const workflowQueries = useQueries({
    queries: computed(() =>
      projects.value.map((p) => ({
        queryKey: [
          'agentteams-project-workflow',
          p.team_id ?? 'any',
          p.project_id,
        ],
        queryFn: () =>
          getProjectWorkflow(p.project_id, {
            includeTasks: true,
            teamId: p.team_id,
          }),
        enabled: !degraded.value,
        retry: 1,
        staleTime: 15_000,
        // Per-project workflow fetches failing (one stale runId, one
        // proxy hiccup, …) used to bubble up through useQueries and trip
        // the section error boundary — the whole overview / task board
        // would render the "module error" card and the operator would lose
        // every other section too. Drop the failure on the floor here; the
        // workflowToBoard mapper already skips projects with no workflow
        // payload, so the board just shows one fewer project instead of
        // crashing.
        throwOnError: false,
      })),
    ),
  });

  const board = computed(() => {
    const workflows = new Map<string, WorkflowResponse>();
    workflowQueries.value.forEach((q, i) => {
      const project = projects.value[i];
      if (q.data && project) workflows.set(project.project_id, q.data);
    });
    return workflowToBoard(projects.value, workflows);
  });

  // Refresh must re-pull the per-project workflows too — the list query
  // alone would leave stale workflow data behind (staleTime 15s).
  const refetch = () => {
    void queryClient.invalidateQueries({
      queryKey: ['agentteams-project-workflow'],
    });
    void listQuery.refetch();
  };

  return {
    tasks: computed(() => board.value.tasks),
    projects: computed(() => board.value.projects),
    degraded,
    degradedReason: computed(() => listQuery.data.value?.degradedReason),
    isLoading: listQuery.isLoading,
    isRefetching: listQuery.isRefetching,
    refetch,
  };
}
