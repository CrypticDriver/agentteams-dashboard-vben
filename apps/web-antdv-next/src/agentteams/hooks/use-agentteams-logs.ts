import type { LogLine } from '@/lib/agentteams-api';

import type { MaybeRefOrGetter } from 'vue';

import { computed, toValue } from 'vue';

import { agentteamsApi } from '@/lib/agentteams-api';
import { useQuery } from '@tanstack/vue-query';

export function useLogs(
  component: MaybeRefOrGetter<null | string>,
  options?: MaybeRefOrGetter<
    undefined | { level?: string; since?: string; tail?: number }
  >,
) {
  return useQuery<LogLine[]>({
    queryKey: computed(() => [
      'agentteams-logs',
      toValue(component),
      toValue(options),
    ]),
    queryFn: () => agentteamsApi.getLogs(toValue(component)!, toValue(options)),
    enabled: () => !!toValue(component),
    refetchInterval: 5000,
    retry: 1,
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });
}
