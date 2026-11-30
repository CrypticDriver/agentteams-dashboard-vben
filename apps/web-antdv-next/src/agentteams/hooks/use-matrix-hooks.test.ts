import type { MatrixEvent } from '@/lib/matrix-api';

import { nextTick, ref } from 'vue';

import { matrixApi } from '@/lib/matrix-api';
import { useMatrixStore } from '@/lib/matrix-store';
import {
  bufferSyncEvents,
  resetSyncBufferForTests,
} from '@/lib/matrix-sync-buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, renderComposable } from './test-utils';
import {
  useMatrixRoomMessages,
  useMatrixSendMessage,
  useMatrixTypingUsers,
  useTypingNotification,
  useTypingStore,
} from './use-matrix';

vi.mock('@/lib/matrix-api', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/matrix-api')>(
      '@/lib/matrix-api',
    );
  return {
    ...actual,
    matrixApi: {
      ...actual.matrixApi,
      getRoomMessages: vi.fn(),
      sendMessage: vi.fn(),
      sendTyping: vi.fn(),
    },
  };
});

const getRoomMessages = vi.mocked(matrixApi.getRoomMessages);
const sendMessage = vi.mocked(matrixApi.sendMessage);
const sendTyping = vi.mocked(matrixApi.sendTyping);

const msgEvent = (eventId: string, ts: number): MatrixEvent => ({
  event_id: eventId,
  sender: '@agent:test',
  type: 'm.room.message',
  origin_server_ts: ts,
  content: { msgtype: 'm.text', body: `msg ${eventId}` },
});

beforeEach(() => {
  vi.clearAllMocks();
  resetSyncBufferForTests();
  useMatrixStore.setState({
    homeserver: 'https://matrix.test',
    accessToken: 'tok',
    userId: '@user:test',
    isLoggedIn: true,
  });
  useTypingStore.setState({ typingUsers: {}, expiryMap: {} });
  sendTyping.mockResolvedValue();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useMatrixRoomMessages', () => {
  it('stays idle without a room, then follows the room ref with a per-room key', async () => {
    getRoomMessages.mockImplementation(async (_hs, _token, roomId) => ({
      chunk: [msgEvent(`$${roomId}`, 1000)],
      start: 's',
      end: '',
    }));
    const roomId = ref<null | string>(null);
    const { queryClient, result } = renderComposable(() =>
      useMatrixRoomMessages(roomId),
    );
    await nextTick();
    expect(getRoomMessages).not.toHaveBeenCalled();

    roomId.value = '!a:test';
    await vi.waitFor(() => expect(result.isSuccess.value).toBe(true));
    expect(getRoomMessages).toHaveBeenCalledWith(
      'https://matrix.test',
      'tok',
      '!a:test',
      { dir: 'b', limit: 50, from: undefined },
    );

    roomId.value = '!b:test';
    await vi.waitFor(() =>
      expect(result.data.value?.pages[0]?.chunk[0]?.event_id).toBe('$!b:test'),
    );
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .map((query) => query.queryKey),
    ).toEqual([
      ['matrix-messages', null],
      ['matrix-messages', '!a:test'],
      ['matrix-messages', '!b:test'],
    ]);
  });

  it('replays the /sync events buffered while the room had no cache', async () => {
    const now = Date.now();
    getRoomMessages.mockResolvedValue({
      chunk: [msgEvent('$old', now - 5000)],
      start: 's',
      end: '',
    });
    bufferSyncEvents('!a:test', [msgEvent('$live', now - 1000)]);
    const { result } = renderComposable(() => useMatrixRoomMessages('!a:test'));
    await vi.waitFor(() => expect(result.isSuccess.value).toBe(true));
    expect(
      result.data.value?.pages[0]?.chunk.map((e) => e.event_id).toSorted(),
    ).toEqual(['$live', '$old']);
  });
});

describe('useMatrixSendMessage', () => {
  it('invalidates the room timeline, plus the thread for thread replies', async () => {
    sendMessage.mockResolvedValue({ event_id: '$sent' });
    const { queryClient, result } = renderComposable(() =>
      useMatrixSendMessage(),
    );
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    await result.mutateAsync({ roomId: '!a:test', body: 'hi' });
    expect(invalidate.mock.calls.map(([filters]) => filters)).toEqual([
      { queryKey: ['matrix-messages', '!a:test'] },
    ]);

    invalidate.mockClear();
    await result.mutateAsync({
      roomId: '!a:test',
      body: 'reply',
      relatesTo: { rel_type: 'm.thread', event_id: '$root' },
    });
    expect(invalidate.mock.calls.map(([filters]) => filters)).toEqual([
      { queryKey: ['matrix-messages', '!a:test'] },
      { queryKey: ['matrix-thread', '!a:test', '$root'] },
    ]);
  });

  it('rejects when not logged in to Matrix', async () => {
    useMatrixStore.setState({ accessToken: '' });
    const { result } = renderComposable(() => useMatrixSendMessage());
    await expect(
      result.mutateAsync({ roomId: '!a:test', body: 'hi' }),
    ).rejects.toThrow('Not logged in to Matrix');
    expect(sendMessage).not.toHaveBeenCalled();
  });
});

describe('useTypingNotification', () => {
  const typingCalls = () =>
    sendTyping.mock.calls.map((args) => [args[2], args[4]]);

  it('throttles typing=true and sends typing=false after the idle window', () => {
    vi.useFakeTimers();
    const { result } = renderComposable(() => useTypingNotification('!a:test'));

    result.notifyTyping();
    vi.advanceTimersByTime(1000);
    result.notifyTyping();
    expect(typingCalls()).toEqual([['!a:test', true]]);

    // Refreshed once the throttle window (4s) has passed.
    vi.advanceTimersByTime(3000);
    result.notifyTyping();
    expect(typingCalls()).toEqual([
      ['!a:test', true],
      ['!a:test', true],
    ]);

    // Idle for 4s after the last keystroke.
    vi.advanceTimersByTime(4000);
    expect(typingCalls().at(-1)).toEqual(['!a:test', false]);
    expect(typingCalls()).toHaveLength(3);
  });

  it('stops typing in the old room on room switch and on dispose', () => {
    vi.useFakeTimers();
    const roomId = ref<null | string>('!a:test');
    const { result, unmount } = renderComposable(() =>
      useTypingNotification(roomId),
    );

    result.notifyTyping();
    roomId.value = '!b:test';
    expect(typingCalls()).toEqual([
      ['!a:test', true],
      ['!a:test', false],
    ]);
    // The idle timer of the old room is gone.
    vi.advanceTimersByTime(10_000);
    expect(typingCalls()).toHaveLength(2);

    result.notifyTyping();
    unmount();
    expect(typingCalls().slice(2)).toEqual([
      ['!b:test', true],
      ['!b:test', false],
    ]);
    vi.advanceTimersByTime(10_000);
    expect(typingCalls()).toHaveLength(4);
  });

  it('does nothing when there is nothing to stop', () => {
    const { result, unmount } = renderComposable(() =>
      useTypingNotification('!a:test'),
    );
    result.stopTyping();
    unmount();
    expect(sendTyping).not.toHaveBeenCalled();
  });
});

describe('useMatrixTypingUsers', () => {
  it('filters out the current user and sweeps expired entries every 5s', () => {
    vi.useFakeTimers();
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
    const { result, unmount } = renderComposable(() =>
      useMatrixTypingUsers('!a:test'),
    );
    expect(result.value).toEqual([]);

    useTypingStore.getState().setTypingUsers('!a:test', [
      { userId: '@user:test', displayName: 'user' },
      { userId: '@bob:test', displayName: 'bob' },
    ]);
    expect(result.value).toEqual([{ userId: '@bob:test', displayName: 'bob' }]);

    // Entries expire after 15s; the 5s sweep drops them.
    vi.advanceTimersByTime(20_000);
    expect(result.value).toEqual([]);

    unmount();
    expect(clearIntervalSpy).toHaveBeenCalled();
    clearIntervalSpy.mockRestore();
  });
});
