import type { WorkflowResponse } from '@/lib/agentteams-projects-api';
import type { RoomInfo } from '@/lib/room-info';

import type { MaybeRefOrGetter } from 'vue';

import { computed, toValue } from 'vue';

import { getProjectWorkflow } from '@/lib/agentteams-projects-api';
import { useQueries, useQueryClient } from '@tanstack/vue-query';

import { useProjects } from './use-projects';

/** The switcher and the open note share the same project/workflow query cache. */
export function useAssistantTaskFeed(
  room?: MaybeRefOrGetter<RoomInfo | undefined>,
  enabled: MaybeRefOrGetter<boolean> = true,
) {
  const list = useProjects(enabled);
  const client = useQueryClient();
  const projects = computed(() => {
    const current = toValue(room);
    return (list.data.value?.projects ?? []).filter(
      (project) =>
        !current ||
        current.agentRole === 'operations' ||
        !project.team_id ||
        [
          current.parentTeam,
          current.team?.name,
          current.team?.teamName,
        ].includes(project.team_id),
    );
  });
  const degraded = computed(
    () => list.isError.value || Boolean(list.data.value?.degraded),
  );
  const queries = useQueries({
    queries: computed(() => {
      const on = toValue(enabled);
      return projects.value.map((project) => ({
        queryKey: [
          'agentteams-project-workflow',
          project.team_id ?? 'any',
          project.project_id,
        ],
        queryFn: () =>
          getProjectWorkflow(project.project_id, {
            includeTasks: true,
            teamId: project.team_id,
          }),
        enabled: on && !degraded.value,
        refetchInterval: (query: { state: { data?: WorkflowResponse } }) =>
          on && query.state.data?.status !== 'completed'
            ? 15_000
            : (false as const),
        staleTime: 15_000,
        retry: 1,
        throwOnError: false,
      }));
    }),
  });
  return {
    workflows: computed(() =>
      queries.value.flatMap((query, index) =>
        query.data
          ? [
              {
                ...query.data,
                team_id: query.data.team_id ?? projects.value[index]?.team_id,
              },
            ]
          : [],
      ),
    ),
    loading: computed(
      () =>
        list.isLoading.value || queries.value.some((query) => query.isLoading),
    ),
    degraded,
    partialError: computed(() => queries.value.some((query) => query.isError)),
    refresh: () => {
      void list.refetch();
      void client.invalidateQueries({
        queryKey: ['agentteams-project-workflow'],
      });
    },
  };
}

export type AssistantTaskFeed = ReturnType<typeof useAssistantTaskFeed>;
