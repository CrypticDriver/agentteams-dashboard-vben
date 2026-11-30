import type { WorkerResponse } from '@/lib/agentteams-api';

import { agentteamsApi } from '@/lib/agentteams-api';
import { useQuery } from '@tanstack/vue-query';

export function useWorkers() {
  return useQuery<WorkerResponse[]>({
    queryKey: ['agentteams-workers'],
    queryFn: () => agentteamsApi.listWorkerSummaries(),
    refetchInterval: 15_000,
    retry: 1,
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });
}
