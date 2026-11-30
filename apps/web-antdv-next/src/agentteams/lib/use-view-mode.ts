import type { Ref } from 'vue';

import { ref } from 'vue';

export type ViewMode = 'card' | 'compact' | 'table';

export interface UseViewModeReturn {
  viewMode: Ref<ViewMode>;
  setViewMode: (_next: ((_prev: ViewMode) => ViewMode) | ViewMode) => void;
  handleViewModeChange: (_value: string) => void;
}

const VALID_MODES: readonly ViewMode[] = ['card', 'table', 'compact'];

function readStoredMode(storageKey: string): null | ViewMode {
  try {
    const raw = window.localStorage.getItem(storageKey);
    return raw && (VALID_MODES as readonly string[]).includes(raw)
      ? (raw as ViewMode)
      : null;
  } catch {
    return null;
  }
}

/**
 * Card/table(/compact) view switcher state. Pass `storageKey` to persist the
 * preference to localStorage; the stored value is applied at creation (the
 * React original deferred it to post-mount for SSR, which does not exist here).
 */
export function useViewMode(
  initial: ViewMode = 'card',
  storageKey?: string,
): UseViewModeReturn {
  const viewMode = ref<ViewMode>(initial);

  if (storageKey) {
    const stored = readStoredMode(storageKey);
    if (stored && stored !== initial) viewMode.value = stored;
  }

  const setViewMode: UseViewModeReturn['setViewMode'] = (next) => {
    viewMode.value = typeof next === 'function' ? next(viewMode.value) : next;
  };

  const handleViewModeChange = (value: string) => {
    if (!(VALID_MODES as readonly string[]).includes(value)) return;
    viewMode.value = value as ViewMode;
    if (storageKey) {
      try {
        window.localStorage.setItem(storageKey, value);
      } catch {
        // preference persistence is best-effort
      }
    }
  };
  return { viewMode, setViewMode, handleViewModeChange };
}
