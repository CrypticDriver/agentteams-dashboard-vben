import type { PluginManifest, PluginModule } from './types';

/**
 * Bundled plugin registry.
 *
 * Bundled plugins compile into the Dashboard bundle but still load lazily
 * (dynamic import) and run through the exact same manifest/activation flow
 * as URL plugins, so the full lifecycle stays testable end to end.
 *
 * The source had `lib/plugins/manager.ts` import `BUNDLED_PLUGINS` straight
 * from `src/plugins/index.ts`, i.e. lib depended on the plugin components.
 * Here the direction is inverted: `plugins/index.ts` registers its list
 * before `pluginManager.init()` runs, and the manager reads it from here.
 */

export interface BundledPluginSource {
  manifest: PluginManifest;
  load: () => Promise<PluginModule>;
}

const sources = new Map<string, BundledPluginSource>();

/** Idempotent: a source with an already-registered manifest id replaces it. */
export function registerBundledPlugins(
  list: readonly BundledPluginSource[],
): void {
  for (const source of list) sources.set(source.manifest.id, source);
}

export function getBundledPlugins(): BundledPluginSource[] {
  return [...sources.values()];
}

export function clearBundledPluginsForTests(): void {
  sources.clear();
}
