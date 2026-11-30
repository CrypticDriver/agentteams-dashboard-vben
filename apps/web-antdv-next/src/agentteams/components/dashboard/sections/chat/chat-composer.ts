/** A single @mention that was inserted into the input */
export interface MentionEntry {
  displayName: string; // e.g. worker
  placeholder: string; // e.g. @worker  (what appears in the textarea)
  userId: string; // e.g. @worker:matrix.server
}

/** Composer-level edit session for the "ArrowUp edits my last message" flow */
export interface ComposerEditSession {
  eventId: string;
  initialText: string;
}
