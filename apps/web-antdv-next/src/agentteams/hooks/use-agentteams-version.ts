import type { VersionInfo } from '@/lib/agentteams-api';

import { agentteamsApi } from '@/lib/agentteams-api';
import { useQuery } from '@tanstack/vue-query';

export function useVersion() {
  return useQuery<null | VersionInfo>({
    queryKey: ['agentteams-version'],
    queryFn: () => agentteamsApi.getVersion(),
    refetchInterval: 300_000,
    retry: 1,
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });
}
