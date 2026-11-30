import type { BundledPluginSource } from '@/lib/plugins/bundled';
import type { PluginModule } from '@/lib/plugins/types';

import { registerBundledPlugins } from '@/lib/plugins/bundled';

import { manifest as monitorPanelManifest } from './monitor-panel/manifest';
import { manifest as wenTianManifest } from './wen-tian/manifest';

/**
 * Bundled plugin registry.
 *
 * Bundled plugins compile into the Dashboard bundle but still load lazily
 * (dynamic import) and run through the exact same manifest/activation flow
 * as URL plugins, so the full lifecycle stays testable end to end.
 */

export type { BundledPluginSource };

export const BUNDLED_PLUGINS: BundledPluginSource[] = [
  {
    manifest: monitorPanelManifest,
    load: () => import('./monitor-panel') as Promise<PluginModule>,
  },
  {
    manifest: wenTianManifest,
    load: () => import('./wen-tian') as Promise<PluginModule>,
  },
];

/**
 * 把内置插件交给插件管理器（原版是 `lib/plugins/manager.ts` 直接 import 本文件）。
 * 外壳在 `usePluginSystem()` 之前调用；可重复调用。
 */
export function installBundledPlugins(): void {
  registerBundledPlugins(BUNDLED_PLUGINS);
}
