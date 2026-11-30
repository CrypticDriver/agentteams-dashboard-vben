import type { ShallowRef } from 'vue';

import { getCurrentScope, onScopeDispose, shallowRef } from 'vue';

/**
 * Vue counterpart of React's `useSyncExternalStore`: a ref kept in sync with
 * a module-level `subscribe` / `getSnapshot` pair. The subscription is
 * released with the owning effect scope (component unmount).
 */
export function useExternalStore<T>(
  subscribe: (_onChange: () => void) => () => unknown,
  getSnapshot: () => T,
): Readonly<ShallowRef<T>> {
  const snapshot = shallowRef(getSnapshot());
  const unsubscribe = subscribe(() => {
    snapshot.value = getSnapshot();
  });
  if (getCurrentScope()) onScopeDispose(() => void unsubscribe());
  return snapshot;
}
