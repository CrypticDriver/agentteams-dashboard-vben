import type { DeploymentMode } from '@/lib/deployment-mode';

import { computed } from 'vue';

import { atFetch } from '@/core/request';
import { apiUrl } from '@/lib/api-base';
import { useQuery } from '@tanstack/vue-query';

import { useClusterStatus } from './use-agentteams-cluster-status';
import { useVersion } from './use-agentteams-version';

interface ModeResponse {
  mode: DeploymentMode;
  source: 'controller' | 'env' | 'filesystem';
}

async function fetchMode(): Promise<ModeResponse> {
  const res = await atFetch(apiUrl('/api/agentteams/mode'));
  if (!res.ok) throw new Error('Failed to fetch deployment mode');
  return res.json();
}

export function useDeploymentMode() {
  const { data: version, isLoading: versionLoading } = useVersion();
  const { data: clusterStatus, isLoading: clusterLoading } = useClusterStatus();

  // Always consult the mode API to check for env var override (highest priority)
  const { data: fallbackMode, isLoading: fallbackLoading } =
    useQuery<ModeResponse>({
      queryKey: ['agentteams-mode'],
      queryFn: fetchMode,
      refetchInterval: false,
      retry: 1,
      throwOnError: false,
    });

  const isLoading = computed(
    () => versionLoading.value || clusterLoading.value || fallbackLoading.value,
  );

  const resolved = computed<{
    isEmbedded: boolean;
    isKube: boolean;
    mode: DeploymentMode | null;
  }>(() => {
    const controllerKubeMode =
      version.value?.kubeMode ?? clusterStatus.value?.kubeMode;
    const fallback = fallbackMode.value;

    // Env var (via /api/agentteams/mode with source='env') overrides controller's kubeMode
    if (fallback?.source === 'env') {
      const mode = fallback.mode;
      return { mode, isKube: mode === 'k8s', isEmbedded: mode === 'embedded' };
    }

    // Controller API response is the next priority
    if (controllerKubeMode !== undefined) {
      const mode = controllerKubeMode ? 'k8s' : 'embedded';
      return {
        mode,
        isKube: controllerKubeMode,
        isEmbedded: !controllerKubeMode,
      };
    }

    // Filesystem fallback
    if (fallback) {
      const mode = fallback.mode;
      return { mode, isKube: mode === 'k8s', isEmbedded: mode === 'embedded' };
    }

    return { mode: null, isKube: false, isEmbedded: false };
  });

  return {
    mode: computed(() => resolved.value.mode),
    isKube: computed(() => resolved.value.isKube),
    isEmbedded: computed(() => resolved.value.isEmbedded),
    isLoading,
  };
}
