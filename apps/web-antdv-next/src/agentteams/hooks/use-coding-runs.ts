import type { CodingRun } from '@/lib/agentteams-api';

import { agentteamsApi } from '@/lib/agentteams-api';
import { useQuery } from '@tanstack/vue-query';

export function useCodingRuns() {
  return useQuery<CodingRun[]>({
    queryKey: ['agentteams-coding-runs'],
    queryFn: () => agentteamsApi.listCodingRuns(),
    refetchInterval: 30_000,
    retry: 1,
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });
}
