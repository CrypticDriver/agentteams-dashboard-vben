import { computed } from 'vue';

import { atFetch } from '@/core/request';
import { apiUrl } from '@/lib/api-base';
import { useQuery } from '@tanstack/vue-query';

interface SessionResponse {
  authenticated: boolean;
  level?: number;
}

async function getControllerSession(): Promise<SessionResponse> {
  const response = await atFetch(apiUrl('/api/auth/session'), {
    credentials: 'same-origin',
  });
  if (!response.ok) return { authenticated: false };
  return response.json();
}

export function useHigressConsoleAccess() {
  const session = useQuery({
    queryKey: ['higress-console-session'],
    queryFn: getControllerSession,
    refetchInterval: 30_000,
    retry: false,
    throwOnError: false,
  });
  const canManage = computed(
    () =>
      session.data.value?.authenticated === true &&
      session.data.value.level === 3,
  );
  const reason = computed(() => {
    if (session.isLoading.value) return undefined;
    if (!session.data.value?.authenticated) return '请先登录后再使用模型管理。';
    return canManage.value ? undefined : '模型网关管理需要 L1 管理员权限。';
  });
  return { canManage, isLoading: session.isLoading, reason };
}
