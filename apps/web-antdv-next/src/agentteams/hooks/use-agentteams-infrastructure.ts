import type { InfrastructureInfo } from '@/lib/agentteams-api';

import { agentteamsApi } from '@/lib/agentteams-api';
import { useQuery } from '@tanstack/vue-query';

export function useInfrastructure() {
  return useQuery<InfrastructureInfo | null>({
    queryKey: ['agentteams-infrastructure'],
    queryFn: () => agentteamsApi.getInfrastructure(),
    refetchInterval: 30_000,
    retry: 1,
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });
}
