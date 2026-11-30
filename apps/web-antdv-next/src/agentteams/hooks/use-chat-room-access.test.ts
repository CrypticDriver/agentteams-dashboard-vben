import { nextTick } from 'vue';

import { matrixApi } from '@/lib/matrix-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { QueryClient } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, renderComposable } from './test-utils';
import { useChatRoomAccess } from './use-chat-room-access';

vi.mock('@/lib/matrix-api', () => ({ matrixApi: { getJoinedRooms: vi.fn() } }));
beforeEach(() => {
  vi.clearAllMocks();
  useMatrixStore.setState({
    userId: '@one:test',
    homeserver: 'https://test',
    accessToken: 'memory-only',
    isLoggedIn: true,
    syncGeneration: 1,
  });
  vi.mocked(matrixApi.getJoinedRooms).mockResolvedValue({
    joined_rooms: ['!one:test'],
  });
});
afterEach(cleanup);
function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: 0, retry: false, retryDelay: 0 } },
  });
  const { result } = renderComposable(() => useChatRoomAccess(), client);
  return { result, client };
}
describe('own-session Leader DM access', () => {
  it('does not infer membership while disconnected', () => {
    useMatrixStore.setState({ isLoggedIn: false });
    const { result } = setup();
    expect(result.state.value).toBe('disconnected');
    expect(matrixApi.getJoinedRooms).not.toHaveBeenCalled();
  });
  it('uses the current user token and keeps credentials out of the query key', async () => {
    const { result, client } = setup();
    expect(result.state.value).toBe('checking');
    await vi.waitFor(() => expect(result.state.value).toBe('joined'));
    expect(result.joinedRooms.value).toEqual(['!one:test']);
    expect(matrixApi.getJoinedRooms).toHaveBeenCalledWith(
      'https://test',
      'memory-only',
    );
    expect(
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((query) => query.queryKey),
      ),
    ).not.toContain('memory-only');
  });
  it('does not reuse another account membership and removes access after a refresh failure', async () => {
    const { result } = setup();
    await vi.waitFor(() => expect(result.state.value).toBe('joined'));
    let resolveSecond!: (_v: { joined_rooms: string[] }) => void;
    vi.mocked(matrixApi.getJoinedRooms).mockReturnValue(
      new Promise((resolve) => {
        resolveSecond = resolve;
      }),
    );
    useMatrixStore.setState({
      userId: '@two:test',
      accessToken: 'another-token',
    });
    await nextTick();
    expect(result.joinedRooms.value).toBeUndefined();
    resolveSecond({ joined_rooms: [] });
    await vi.waitFor(() => expect(result.joinedRooms.value).toEqual([]));
    vi.mocked(matrixApi.getJoinedRooms).mockRejectedValue(
      new Error('temporarily unavailable'),
    );
    await result.refetch();
    await vi.waitFor(() => expect(result.state.value).toBe('error'));
  });
});
