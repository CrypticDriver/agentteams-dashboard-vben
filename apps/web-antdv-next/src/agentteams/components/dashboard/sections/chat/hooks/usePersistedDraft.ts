import type { MaybeRefOrGetter, Ref } from 'vue';

import { ref, toValue, watch } from 'vue';

/**
 * Per-room composer draft persistence.
 *
 * The chat composer state survives room switches (ChatRoom is not remounted),
 * so without drafts a half-typed message would follow the user into the next
 * room and could be sent to the wrong place. This composable restores the
 * saved draft synchronously when `roomId` changes and exposes a stable
 * `clear()` to wipe storage after a successful send.
 *
 * Falls back to an empty in-memory string when `localStorage` is unavailable
 * (Safari private mode, quota errors, etc.) — drafts are best-effort and
 * must never block the composer.
 */
export interface UsePersistedDraftResult {
  /** Reset both the in-memory value and the persisted draft. */
  clear: () => void;
  /**
   * Set the draft and write it to storage. Whitespace-only drafts are not
   *  persisted (matches element-web behaviour).
   */
  setValue: (_next: string) => void;
  /**
   * Replace the in-memory value without touching storage. Used when the
   *  composer is repurposed for an edit session — we do not want the
   *  in-flight edit body to leak into the room's draft on the next visit.
   */
  setValueLocal: (_next: string) => void;
  value: Readonly<Ref<string>>;
}

function draftKey(roomId: string): string {
  return `agentteams-chat-draft:${roomId}`;
}

function readDraft(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeDraft(key: string, value: string): void {
  try {
    if (value.trim()) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* storage unavailable — best-effort */
  }
}

function clearDraft(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

export function usePersistedDraft(
  roomId: MaybeRefOrGetter<string>,
): UsePersistedDraftResult {
  const value = ref(readDraft(draftKey(toValue(roomId))));

  watch(
    () => toValue(roomId),
    (next) => {
      value.value = readDraft(draftKey(next));
    },
    { flush: 'sync' },
  );

  const setValue = (next: string) => {
    value.value = next;
    writeDraft(draftKey(toValue(roomId)), next);
  };

  const setValueLocal = (next: string) => {
    value.value = next;
  };

  const clear = () => {
    value.value = '';
    clearDraft(draftKey(toValue(roomId)));
  };

  return { value, setValue, setValueLocal, clear };
}
