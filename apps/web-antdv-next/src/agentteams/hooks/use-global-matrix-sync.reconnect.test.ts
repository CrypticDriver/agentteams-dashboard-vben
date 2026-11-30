import type { MatrixEvent } from '@/lib/matrix-api';

import { nextTick } from 'vue';

import { __resetRequestForTests } from '@/core/request';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useMatrixStore } from '@/lib/matrix-store';
import {
  consumeBufferedEvents,
  resetSyncBufferForTests,
  syncStatusOf,
  useSyncDiagnostics,
} from '@/lib/matrix-sync-buffer';
import { useTaskStore } from '@/lib/task-store';
import { QueryClient } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, renderComposable } from './test-utils';
import { useGlobalMatrixSync } from './use-global-matrix-sync';
import {
  useReceiptStore,
  useRoomMetaStore,
  useTypingStore,
} from './use-matrix';

interface SyncCall {
  at: number;
  authorization: null | string;
  filter: null | string;
  since: null | string;
}

type SyncStep = () => Response;

function getQueryClientMock(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function setRoomCache(queryClient: QueryClient, roomId: string): void {
  queryClient.setQueryData(['matrix-messages', roomId], {
    pages: [{ chunk: [] }],
    pageParams: [undefined],
  });
}

function cachedEventIds(queryClient: QueryClient, roomId: string): string[] {
  const data = queryClient.getQueryData(['matrix-messages', roomId]) as {
    pages: Array<{ chunk: MatrixEvent[] }>;
  };
  return data.pages.flatMap((page) => page.chunk.map((e) => e.event_id));
}

function resetStores() {
  useMatrixStore.setState({
    homeserver: 'https://matrix.test',
    accessToken: 'tok',
    userId: '@user:test',
    deviceId: 'dev',
    isLoggedIn: true,
    isLoggingIn: false,
    loginError: null,
    syncToken: null,
    isSyncing: false,
    syncGeneration: 0,
  });
  useRoomMetaStore.setState({ meta: {}, activeRoomId: null });
  useReceiptStore.setState({ receipts: {} });
  useTypingStore.setState({ typingUsers: {}, expiryMap: {} });
  useTaskStore.setState({ tasks: {} });
  useHitlInboxStore.setState({
    confirmations: {},
    pendingChatRoomId: null,
    pendingProjectKey: null,
  });
}

const msgEvent = (eventId: string, ts: number): MatrixEvent => ({
  event_id: eventId,
  sender: '@agent:test',
  type: 'm.room.message',
  origin_server_ts: ts,
  content: { msgtype: 'm.text', body: `msg ${eventId}` },
});

const syncOk =
  (nextBatch: string, rooms: Record<string, MatrixEvent[]> = {}): SyncStep =>
  () =>
    Response.json({
      next_batch: nextBatch,
      rooms: {
        join: Object.fromEntries(
          Object.entries(rooms).map(([rid, events]) => [
            rid,
            {
              timeline: { events, limited: false, prev_batch: 'p' },
              state: { events: [] },
              summary: { joined_member_count: 0, invited_member_count: 0 },
            },
          ]),
        ),
      },
    });

const networkDown: SyncStep = () => {
  throw new TypeError('Failed to fetch');
};

const badGateway: SyncStep = () => new Response('bad gateway', { status: 502 });

/**
 * Stub `globalThis.fetch`: `/api/matrix/sync` follows the scripted steps
 * (then `fallback` forever); the mount-time sweep endpoints answer empty.
 */
function installFetch(steps: SyncStep[], fallback: SyncStep) {
  const startedAt = Date.now();
  const syncCalls: SyncCall[] = [];
  const otherCalls: string[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const raw =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const url = new URL(raw, 'http://localhost');
      if (url.pathname.includes('/api/matrix/sync')) {
        syncCalls.push({
          at: Date.now() - startedAt,
          authorization: new Headers(init?.headers).get('Authorization'),
          filter: url.searchParams.get('filter'),
          since: url.searchParams.get('since'),
        });
        return (steps.shift() ?? fallback)();
      }
      otherCalls.push(url.pathname);
      if (url.pathname.includes('/api/matrix/joined-rooms')) {
        return Response.json({ joined_rooms: [] });
      }
      if (/\/api\/matrix\/rooms\/[^/]+\/state\/?$/.test(url.pathname)) {
        return Response.json([]);
      }
      throw new Error(`unexpected fetch: ${url.pathname}`);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, otherCalls, syncCalls };
}

beforeEach(() => {
  vi.useFakeTimers();
  __resetRequestForTests();
  resetStores();
  resetSyncBufferForTests();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('useGlobalMatrixSync — reconnection', () => {
  it('backs off on consecutive failures, resumes from the old since, and neither loses nor duplicates events', async () => {
    const now = Date.now();
    const e1 = msgEvent('$e1', now - 9000);
    const e2 = msgEvent('$e2', now - 8000);
    const e3 = msgEvent('$e3', now - 7000);
    const e4 = msgEvent('$e4', now - 6000);
    const b1 = msgEvent('$b1', now - 5000);
    const b2 = msgEvent('$b2', now - 4000);
    const { fetchMock, syncCalls } = installFetch(
      [
        syncOk('s1', { '!a:test': [e1], '!b:test': [b1] }),
        syncOk('s2', { '!a:test': [e2] }),
        networkDown,
        badGateway,
        networkDown,
        badGateway,
        // Recovery batch: everything since `s2`, overlapping the last event
        // that was already delivered before the outage.
        syncOk('s3', { '!a:test': [e2, e3, e4], '!b:test': [b2] }),
      ],
      syncOk('s4'),
    );
    const queryClient = getQueryClientMock();
    setRoomCache(queryClient, '!a:test');
    const { result: diagnostics, unmount } = renderComposable(() => {
      useGlobalMatrixSync();
      return useSyncDiagnostics();
    }, queryClient);
    const status = () => syncStatusOf(diagnostics.value, Date.now());

    await vi.advanceTimersByTimeAsync(600);
    expect(syncCalls).toHaveLength(1);
    expect(diagnostics.value.error).toBeNull();
    expect(diagnostics.value.failCount).toBe(0);
    expect(status()).toBe('live');

    await vi.advanceTimersByTimeAsync(1000);
    expect(syncCalls).toHaveLength(2);
    expect(cachedEventIds(queryClient, '!a:test').toSorted()).toEqual([
      '$e1',
      '$e2',
    ]);

    // 1st failure: marked, but one late batch is not yet "error".
    await vi.advanceTimersByTimeAsync(1000);
    expect(syncCalls).toHaveLength(3);
    expect(diagnostics.value.error).toBe('Failed to fetch');
    expect(diagnostics.value.failCount).toBe(1);
    expect(status()).toBe('live');

    // 2nd failure after a 2s backoff: disconnected.
    await vi.advanceTimersByTimeAsync(2000);
    expect(syncCalls).toHaveLength(4);
    expect(diagnostics.value.error).toBe('Sync failed');
    expect(diagnostics.value.failCount).toBe(2);
    expect(status()).toBe('error');

    // 3rd (4s) and 4th (capped 5s) failures.
    await vi.advanceTimersByTimeAsync(4000);
    expect(syncCalls).toHaveLength(5);
    await vi.advanceTimersByTimeAsync(5000);
    expect(syncCalls).toHaveLength(6);
    expect(diagnostics.value.failCount).toBe(4);

    // Still backing off (capped at 5s) right before the recovery attempt.
    await vi.advanceTimersByTimeAsync(4800);
    expect(syncCalls).toHaveLength(6);
    await vi.advanceTimersByTimeAsync(200);
    expect(syncCalls).toHaveLength(7);
    expect(diagnostics.value.error).toBeNull();
    expect(diagnostics.value.failCount).toBe(0);
    expect(status()).toBe('live');

    // Recovered: the delay is back to 1s and the loop moves on to `s3`.
    await vi.advanceTimersByTimeAsync(1000);
    expect(syncCalls).toHaveLength(8);
    expect(syncCalls.map((c) => c.since)).toEqual([
      null,
      's1',
      's2',
      's2',
      's2',
      's2',
      's2',
      's3',
    ]);
    expect(syncCalls.map((c) => c.at)).toEqual([
      500, 1500, 2500, 4500, 8500, 13_500, 18_500, 19_500,
    ]);

    // Cached room: every event exactly once, including the overlapped one.
    expect(cachedEventIds(queryClient, '!a:test').toSorted()).toEqual([
      '$e1',
      '$e2',
      '$e3',
      '$e4',
    ]);
    // Uncached room: pre- and post-outage events are both buffered, once.
    expect(consumeBufferedEvents('!b:test').map((e) => e.event_id)).toEqual([
      '$b1',
      '$b2',
    ]);

    // Scope disposed: no request of any kind afterwards.
    unmount();
    const callsAfterUnmount = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock.mock.calls.length).toBe(callsAfterUnmount);
  });

  it('stops retrying once the scope is disposed in the middle of a backoff', async () => {
    const { fetchMock, syncCalls } = installFetch([syncOk('s1')], networkDown);
    const { unmount } = renderComposable(() => useGlobalMatrixSync());

    await vi.advanceTimersByTimeAsync(600);
    await vi.advanceTimersByTimeAsync(1000);
    expect(syncCalls).toHaveLength(2);

    // A 2s retry is pending; disposing must cancel it.
    unmount();
    const callsAfterUnmount = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock.mock.calls.length).toBe(callsAfterUnmount);
  });

  it('drops the sync filter once after M_UNKNOWN and retries without extra backoff', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { syncCalls } = installFetch(
      [
        () =>
          Response.json(
            { errcode: 'M_UNKNOWN', error: 'bad filter' },
            { status: 400 },
          ),
      ],
      syncOk('s1'),
    );
    renderComposable(() => useGlobalMatrixSync());

    await vi.advanceTimersByTimeAsync(600);
    expect(syncCalls).toHaveLength(1);
    expect(syncCalls[0]?.filter).toContain('lazy_load_members');
    expect(warn).toHaveBeenCalledWith(
      'Matrix sync filter rejected by homeserver; falling back to unfiltered sync',
    );

    await vi.advanceTimersByTimeAsync(1000);
    expect(syncCalls).toHaveLength(2);
    expect(syncCalls[1]?.filter).toBeNull();
    expect(syncCalls[1]?.since).toBeNull();
  });

  it('treats 401 M_UNKNOWN_TOKEN like any other failure (backoff, no logout of its own) and stops on logout', async () => {
    const { syncCalls } = installFetch([], () =>
      Response.json(
        { errcode: 'M_UNKNOWN_TOKEN', error: 'Invalid access token' },
        { status: 401 },
      ),
    );
    const href = window.location.href;
    const { result: diagnostics } = renderComposable(() => {
      useGlobalMatrixSync();
      return useSyncDiagnostics();
    });

    await vi.advanceTimersByTimeAsync(600);
    expect(syncCalls).toHaveLength(1);
    expect(diagnostics.value.error).toBe('Invalid access token');
    await vi.advanceTimersByTimeAsync(2000);
    expect(syncCalls).toHaveLength(2);
    expect(useMatrixStore.getState().isLoggedIn).toBe(true);
    expect(window.location.href).toBe(href);

    useMatrixStore.getState().logout();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(syncCalls).toHaveLength(2);
  });

  it('restarts from scratch with the new credentials on account switch', async () => {
    const { otherCalls, syncCalls } = installFetch(
      [syncOk('s1'), syncOk('s2')],
      syncOk('s9'),
    );
    renderComposable(() => useGlobalMatrixSync());

    await vi.advanceTimersByTimeAsync(600);
    await vi.advanceTimersByTimeAsync(1000);
    expect(syncCalls.map((c) => c.since)).toEqual([null, 's1']);
    expect(syncCalls.every((c) => c.authorization === 'Bearer tok')).toBe(true);

    useHitlInboxStore.setState({ confirmations: { stale: {} as never } });
    useMatrixStore.setState({ accessToken: 'tok2', userId: '@two:test' });
    await nextTick();
    // The old loop's cleanup ran; the new one re-runs the mount-time sweep.
    expect(useHitlInboxStore.getState().confirmations).toEqual({});
    expect(
      otherCalls.filter((p) => p.includes('/api/matrix/joined-rooms')),
    ).toHaveLength(2);

    // The old loop's pending 1s reschedule is gone; the new loop starts after
    // its own 500ms delay, without a since token.
    await vi.advanceTimersByTimeAsync(400);
    expect(syncCalls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(200);
    expect(syncCalls).toHaveLength(3);
    expect(syncCalls[2]).toMatchObject({
      authorization: 'Bearer tok2',
      since: null,
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(syncCalls).toHaveLength(4);
    expect(syncCalls[3]).toMatchObject({
      authorization: 'Bearer tok2',
      since: 's9',
    });
  });
});

describe('useGlobalMatrixSync — single loop', () => {
  it('runs one loop no matter how many times it is started', async () => {
    const { otherCalls, syncCalls } = installFetch([], syncOk('s1'));
    const queryClient = getQueryClientMock();
    const first = renderComposable(() => {
      useGlobalMatrixSync();
      useGlobalMatrixSync();
    }, queryClient);
    const second = renderComposable(() => useGlobalMatrixSync(), queryClient);

    await vi.advanceTimersByTimeAsync(600);
    expect(syncCalls).toHaveLength(1);
    expect(
      otherCalls.filter((p) => p.includes('/api/matrix/joined-rooms')),
    ).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(syncCalls).toHaveLength(2);
    expect(syncCalls.map((c) => c.since)).toEqual([null, 's1']);

    // The loop outlives the caller that happened to start it…
    first.unmount();
    await vi.advanceTimersByTimeAsync(1000);
    expect(syncCalls).toHaveLength(3);

    // …and stops with the last one.
    second.unmount();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(syncCalls).toHaveLength(3);
  });

  it('starts a fresh loop after the previous one was fully released', async () => {
    const { syncCalls } = installFetch([], syncOk('s1'));
    const first = renderComposable(() => useGlobalMatrixSync());
    await vi.advanceTimersByTimeAsync(600);
    expect(syncCalls).toHaveLength(1);
    first.unmount();

    const second = renderComposable(() => useGlobalMatrixSync());
    await vi.advanceTimersByTimeAsync(600);
    expect(syncCalls).toHaveLength(2);
    expect(syncCalls[1]?.since).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(syncCalls).toHaveLength(3);
    second.unmount();
  });
});
