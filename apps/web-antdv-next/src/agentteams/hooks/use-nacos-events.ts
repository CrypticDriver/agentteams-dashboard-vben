import { onScopeDispose, ref, shallowRef } from 'vue';

import { resolveApiUrl } from '@/core/request';

export interface SyncEvent {
  type:
    | 'error'
    | 'full-sync-end'
    | 'full-sync-start'
    | 'skill-failed'
    | 'skill-unchanged'
    | 'skill-updated';
  skillName?: string;
  version?: string;
  timestamp: number;
  message: string;
  synced?: number;
  failed?: number;
  skipped?: number;
}

const INITIAL_DELAY = 5000;
const MAX_DELAY = 60_000;

export function useNacosEvents() {
  const events = shallowRef<SyncEvent[]>([]);
  const connected = ref(false);
  let latest: EventSource | null = null;

  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let backoff = INITIAL_DELAY;
  let disposed = false;

  function connect() {
    if (disposed) return;
    const es = new EventSource(
      resolveApiUrl('/api/agentteams/skills/nacos/events'),
    );
    latest = es;

    es.addEventListener('open', () => {
      connected.value = true;
      backoff = INITIAL_DELAY;
    });

    es.addEventListener('message', (e) => {
      try {
        const event = JSON.parse(e.data) as SyncEvent;
        events.value = [...events.value.slice(-99), event];
      } catch {
        /* ignore parse errors */
      }
    });

    es.addEventListener('error', () => {
      connected.value = false;
      es.close();
      if (disposed) return;
      reconnectTimer = setTimeout(connect, backoff);
      backoff = Math.min(backoff * 2, MAX_DELAY);
    });
  }

  connect();

  onScopeDispose(() => {
    disposed = true;
    // Close the *latest* instance (a reconnect may have replaced the
    // original one) — see FUNC-08 cleanup race.
    latest?.close();
    latest = null;
    if (reconnectTimer) clearTimeout(reconnectTimer);
  });

  return { events, connected };
}
