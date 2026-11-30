import type {
  MCPCatalogServer,
  MCPCatalogState,
  MCPWorkerRef,
} from '@/lib/mcp-catalog-types';

import type { ShallowRef } from 'vue';

import { onScopeDispose, shallowRef } from 'vue';

import { atFetch } from '@/core/request';

export { trustedCatalogServerNames } from '@/lib/mcp-catalog-types';
export type {
  MCPCatalogServer,
  MCPCatalogState,
  MCPWorkerRef,
} from '@/lib/mcp-catalog-types';

// MCP deployment catalog (Controller `GET /api/v1/mcp-servers`, upstream
// #1250) — read-only, carries per-server `workers[]` (which workers wire to
// it). The MinIO-based MCP registry (CRUD) does not carry wiring, so this
// Controller catalog is the authoritative source for the "wired workers"
// column in the MCP section.
//
// Older Controllers (predating the endpoint) return 404 → `off: true` and
// the UI hides the workers column (graceful degradation).

export function useMcpCatalog(): Readonly<ShallowRef<MCPCatalogState>> {
  const state = shallowRef<MCPCatalogState>({
    off: false,
    loading: true,
    workersByServer: new Map(),
    servers: [],
  });

  let cancelled = false;
  (async () => {
    try {
      const res = await atFetch('/api/agentteams/mcp-catalog', {
        cache: 'no-store',
      });
      if (cancelled) return;
      if (res.status === 404) {
        state.value = {
          off: true,
          loading: false,
          workersByServer: new Map(),
          servers: [],
        };
        return;
      }
      if (!res.ok) {
        state.value = {
          off: false,
          loading: false,
          workersByServer: new Map(),
          servers: [],
        };
        return;
      }
      const data = (await res.json()) as { servers?: MCPCatalogServer[] };
      if (cancelled) return;
      const map = new Map<string, MCPWorkerRef[]>();
      const servers: MCPCatalogServer[] = [];
      for (const s of Array.isArray(data.servers) ? data.servers : []) {
        if (s && typeof s.name === 'string') {
          map.set(s.name, Array.isArray(s.workers) ? s.workers : []);
          servers.push(s);
        }
      }
      state.value = {
        off: false,
        loading: false,
        workersByServer: map,
        servers,
      };
    } catch {
      if (!cancelled) {
        state.value = {
          off: false,
          loading: false,
          workersByServer: new Map(),
          servers: [],
        };
      }
    }
  })();
  onScopeDispose(() => {
    cancelled = true;
  });

  return state;
}
