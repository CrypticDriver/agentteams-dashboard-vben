import type { AgentHealthScore } from '@/lib/agent-health';
import type { WorkerResponse } from '@/lib/agentteams-api';

import type { ComputedRef, MaybeRefOrGetter } from 'vue';

import { computed, toValue } from 'vue';

import { computeAgentHealth } from '@/lib/agent-health';

/**
 * Compute health scores for a single worker.
 * Pure computation from cached data — no extra API call needed.
 */
export function useAgentHealth(
  worker: MaybeRefOrGetter<null | undefined | WorkerResponse>,
): ComputedRef<AgentHealthScore | null> {
  return computed(() => {
    const current = toValue(worker);
    if (!current) return null;
    return computeAgentHealth(current);
  });
}
