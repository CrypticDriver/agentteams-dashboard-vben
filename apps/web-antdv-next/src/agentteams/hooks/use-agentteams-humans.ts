import type { HumanResponse } from '@/lib/agentteams-api';

import { computed } from 'vue';

import { agentteamsApi } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useQuery } from '@tanstack/vue-query';

export function useHumans() {
  const userLevel = useAgentTeamsStore((state) => state.userLevel);
  return useQuery<HumanResponse[]>({
    enabled: computed(() => userLevel.value >= 3),
    queryKey: ['agentteams-humans'],
    queryFn: () => agentteamsApi.listHumans(),
    refetchInterval: 15_000,
    retry: 1,
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });
}
