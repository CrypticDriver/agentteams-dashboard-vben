import type { RoomInfo } from '@/lib/room-info';

import { computed } from 'vue';

import { matrixApi } from '@/lib/matrix-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { useQuery } from '@tanstack/vue-query';

export function useChatRoomAccess() {
  const matrix = useMatrixStore();
  const connected = computed(() => {
    const { homeserver, accessToken, userId, isLoggedIn } = matrix.value;
    return Boolean(isLoggedIn && homeserver && accessToken && userId);
  });
  const query = useQuery({
    queryKey: computed(() => [
      'chat-room-access',
      matrix.value.homeserver,
      matrix.value.userId,
      matrix.value.syncGeneration,
    ]),
    queryFn: () =>
      matrixApi.getJoinedRooms(
        matrix.value.homeserver,
        matrix.value.accessToken,
      ),
    enabled: connected,
    staleTime: 15_000,
    refetchInterval: 15_000,
    retry: 1,
  });
  const state = computed<NonNullable<RoomInfo['access']>>(() => {
    if (!connected.value) return 'disconnected';
    if (query.isError.value) return 'error';
    return query.data.value ? 'joined' : 'checking';
  });
  const joinedRooms = computed(() => query.data.value?.joined_rooms);
  return { joinedRooms, state, refetch: query.refetch };
}
