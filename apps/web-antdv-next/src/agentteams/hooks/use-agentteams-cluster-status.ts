import type { ClusterStatus } from '@/lib/agentteams-api';

import { agentteamsApi } from '@/lib/agentteams-api';
import { useQuery } from '@tanstack/vue-query';

const defaultStatus: ClusterStatus = {
  kubeMode: false,
  totalWorkers: 0,
  totalTeams: 0,
  totalHumans: 0,
};

export function useClusterStatus() {
  return useQuery<ClusterStatus>({
    queryKey: ['agentteams-cluster-status'],
    queryFn: () => agentteamsApi.getStatus(),
    refetchInterval: 15_000,
    retry: 1,
    placeholderData: (previousData) => previousData ?? defaultStatus,
    throwOnError: false,
  });
}
