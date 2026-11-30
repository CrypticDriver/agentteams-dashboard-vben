import type { ManagerResponse } from '@/lib/agentteams-api';

import { computed } from 'vue';

import { agentteamsApi } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useQuery } from '@tanstack/vue-query';

export function useManagers() {
  const userLevel = useAgentTeamsStore((state) => state.userLevel);
  return useQuery<ManagerResponse[]>({
    enabled: computed(() => userLevel.value >= 3),
    queryKey: ['agentteams-managers'],
    queryFn: () => agentteamsApi.listManagers(),
    refetchInterval: 15_000,
    retry: 1,
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });
}
