import { afterEach, describe, expect, it, vi } from 'vitest';

import { getPluginHost, HOST_GLOBAL_KEY, installPluginHost } from './host';

// The plugin API pulls in `@/core/toast` (antdv-next message/notification);
// these suites never surface a toast, so keep the UI kit out of the graph.
vi.mock('@/core/toast', () => ({
  toast: { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

describe('plugin host bridge', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, HOST_GLOBAL_KEY);
  });

  it('installs the host global with Vue and events', () => {
    installPluginHost();
    const host = getPluginHost();
    expect(host).not.toBeNull();
    expect(typeof host!.Vue.h).toBe('function');
    expect(typeof host!.Vue.ref).toBe('function');
    expect(typeof host!.events.on).toBe('function');
    expect(typeof host!.events.emit).toBe('function');
    expect(host!.version).toBeTruthy();
    expect(host!.pluginApiVersion).toBe(1);
  });

  it('is idempotent (does not overwrite an existing host)', () => {
    installPluginHost();
    const first = getPluginHost();
    installPluginHost();
    const second = getPluginHost();
    expect(second).toBe(first);
  });

  it('getPluginHost returns null before installation', () => {
    expect(getPluginHost()).toBeNull();
  });
});
