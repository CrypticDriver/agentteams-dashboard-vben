import type { Ref } from 'vue';

import { ref } from 'vue';

export type PersistentStateSetter<T> = (next: ((_prev: T) => T) | T) => void;

/**
 * A ref with best-effort localStorage persistence. Writes are skipped
 * silently when storage is unavailable (private mode, quota).
 *
 * The React original read the stored value post-mount only because SSR had
 * to render `initial`; there is no SSR here, so the stored value is applied
 * at creation. A value set afterwards (e.g. a deep link consumed during
 * setup) therefore still wins over the stored preference — an explicit
 * navigation should not be clobbered by a saved default.
 *
 * Values round-trip through JSON, so plain strings, null and numbers
 * persist as-is. Pass a `validate` type guard; stored values that fail it
 * are ignored (corrupt/legacy data falls back to `initial`).
 */
export function usePersistentState<T>(
  storageKey: string,
  initial: T,
  validate: (raw: unknown) => raw is T,
): [Ref<T>, PersistentStateSetter<T>] {
  const value = ref(initial) as Ref<T>;

  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw);
      if (validate(parsed)) value.value = parsed;
    }
  } catch {
    // storage unavailable or corrupt value — keep the default
  }

  const setAndPersist: PersistentStateSetter<T> = (next) => {
    const resolved =
      typeof next === 'function'
        ? (next as (_prev: T) => T)(value.value)
        : next;
    value.value = resolved;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(resolved));
    } catch {
      // persistence is best-effort — state still updates
    }
  };

  return [value, setAndPersist];
}
