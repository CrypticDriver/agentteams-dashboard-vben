import * as Vue from 'vue';

import { DASHBOARD_VERSION } from './api';
import { pluginEventBus } from './event-bus';

/**
 * Global host bridge for URL-loaded plugin bundles.
 *
 * The React dashboard exposed `React`/`ReactDOM` here so a plugin bundle
 * could share the host's renderer instance. This port exposes the host's
 * `Vue` module for the same reason (a plugin component must be created by
 * the same Vue runtime that renders it).
 */

export const HOST_GLOBAL_KEY = '__AGENTTEAMS_DASHBOARD_HOST__';

export interface DashboardPluginHost {
  version: string;
  pluginApiVersion: number;
  Vue: typeof Vue;
  events: {
    emit: (_event: string, _payload?: unknown) => void;
    off: (_event: string, _handler: (_payload?: unknown) => void) => void;
    on: (_event: string, _handler: (_payload?: unknown) => void) => void;
  };
}

export function installPluginHost(): void {
  if (typeof window === 'undefined') return;
  const target = window as unknown as Record<string, unknown>;
  if (target[HOST_GLOBAL_KEY]) return;
  const host: DashboardPluginHost = {
    version: DASHBOARD_VERSION,
    pluginApiVersion: 1,
    Vue,
    events: {
      on: (event, handler) => pluginEventBus.on(event, handler),
      off: (event, handler) => pluginEventBus.off(event, handler),
      emit: (event, payload) => pluginEventBus.emit(event, payload),
    },
  };
  target[HOST_GLOBAL_KEY] = host;
}

export function getPluginHost(): DashboardPluginHost | null {
  if (typeof window === 'undefined') return null;
  const target = window as unknown as Record<string, unknown>;
  return (target[HOST_GLOBAL_KEY] as DashboardPluginHost) ?? null;
}
