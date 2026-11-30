import type { ConsumerResponse } from '@/lib/agentteams-api';

import { computed } from 'vue';

import { agentteamsApi } from '@/lib/agentteams-api';
import { isUnsupportedEndpointError } from '@/lib/api-error';
import { useQuery } from '@tanstack/vue-query';

export function useConsumers() {
  const query = useQuery<ConsumerResponse[]>({
    queryKey: ['agentteams-consumers'],
    queryFn: () => agentteamsApi.listConsumers(),
    refetchInterval: 30_000,
    retry: (failureCount, error) =>
      !isUnsupportedEndpointError(error) && failureCount < 1,
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });

  // AgentTeams v1.2.0-beta.1 has no GET /api/v1/gateway/consumers (405):
  // treat the list as empty instead of an error so the UI can show a
  // friendly notice while create/bind/delete keep working.
  const listUnsupported = computed(() =>
    isUnsupportedEndpointError(query.error.value),
  );

  return {
    ...query,
    data: computed(() => (listUnsupported.value ? [] : query.data.value)),
    error: computed(() => (listUnsupported.value ? null : query.error.value)),
    isError: computed(() =>
      listUnsupported.value ? false : query.isError.value,
    ),
    listUnsupported,
  };
}
