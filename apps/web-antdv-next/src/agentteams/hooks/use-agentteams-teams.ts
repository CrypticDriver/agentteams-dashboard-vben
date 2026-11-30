import type { TeamResponse } from '@/lib/agentteams-api';

import { agentteamsApi } from '@/lib/agentteams-api';
import { useQuery } from '@tanstack/vue-query';

export function useTeams() {
  return useQuery<TeamResponse[]>({
    queryKey: ['agentteams-teams'],
    queryFn: () => agentteamsApi.listTeams(),
    refetchInterval: 15_000,
    retry: 1,
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });
}
