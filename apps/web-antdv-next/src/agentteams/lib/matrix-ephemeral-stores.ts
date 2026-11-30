/**
 * Split out of `hooks/use-matrix.ts`: the three in-memory zustand stores fed
 * by the global /sync loop (typing, read receipts, room meta). Store bodies
 * are verbatim; `hooks/use-matrix.ts` re-exports them.
 */
import { create } from '@/core/zstore';

// ============ Typing Users Store ============

export interface TypingUser {
  userId: string;
  displayName: string;
}

interface TypingStore {
  typingUsers: Record<string, TypingUser[]>;
  setTypingUsers: (_roomId: string, _users: TypingUser[]) => void;
  clearExpired: () => void;
  expiryMap: Record<string, number>;
}

export const useTypingStore = create<TypingStore>()(
  (set, get) => ({
    typingUsers: {},
    expiryMap: {},
    setTypingUsers: (roomId: string, users: TypingUser[]) => {
      set((state) => ({
        typingUsers: { ...state.typingUsers, [roomId]: users },
        expiryMap: { ...state.expiryMap, [roomId]: Date.now() + 15_000 }, // Expire after 15s
      }));
    },
    clearExpired: () => {
      const now = Date.now();
      const { expiryMap, typingUsers } = get();
      const newTyping: Record<string, TypingUser[]> = {};
      const newExpiry: Record<string, number> = {};
      for (const [roomId, expiry] of Object.entries(expiryMap)) {
        if (expiry > now) {
          newTyping[roomId] = typingUsers[roomId] || [];
          newExpiry[roomId] = expiry;
        }
      }
      set({ typingUsers: newTyping, expiryMap: newExpiry });
    },
  }),
  'matrix-typing',
);

// ============ Room Messages (Infinite Scroll) ============

/** Latest read position of a user in a room (from m.read receipts). */
export interface ReadReceiptEntry {
  eventId: string;
  ts: number;
}

interface ReceiptStore {
  /** roomId -> userId -> latest m.read receipt. */
  receipts: Record<string, Record<string, ReadReceiptEntry>>;
  setRoomReceipts: (
    _roomId: string,
    _receipts: Record<string, ReadReceiptEntry>,
  ) => void;
}

export const useReceiptStore = create<ReceiptStore>()(
  (set) => ({
    receipts: {},
    setRoomReceipts: (
      roomId: string,
      receipts: Record<string, ReadReceiptEntry>,
    ) =>
      set((state) => ({
        receipts: { ...state.receipts, [roomId]: receipts },
      })),
  }),
  'matrix-receipts',
);

/**
 * Room-level meta derived from /sync:
 *  - latest message timestamp (used to sort room list with newest on top)
 *  - unread counts from unread_notifications
 *
 * Stored in a small zustand store so that any code with the room id can
 * read these without re-running React Query per sidebar item.
 */
export interface RoomMeta {
  lastMessageTs?: number;
  /** Latest timeline body preview for the sidebar (plain text, truncated). */
  lastMessagePreview?: string;
  unreadCount?: number;
  unreadHighlightCount?: number;
  updatedAt: number;
  /**
   * Epoch ms at which the user last marked this room as read locally.
   * Used to ignore stale `unread_notifications` from the homeserver for
   * a short grace period (some self-hosted homeservers don't reset the
   * counter on `m.fully_read` and keep returning the old count).
   */
  clearedAt?: number;
  /**
   * Room display name (m.room.name from /sync state or /rooms/{id}/state).
   * Lets the sidebar surface rooms with no AgentTeams resource behind them
   * (project rooms etc.) — previously invisible because buildRooms only
   * derives resource-backed rooms.
   */
  roomName?: string;
  /**
   * Joined member count (sync summary m.joined_member_count, refined by the
   * one-shot state pass). Drives the plugin-style 群组/私聊 sidebar filter.
   */
  memberCount?: number;
}

interface RoomMetaStore {
  meta: Record<string, RoomMeta>;
  /**
   * The room currently open in the chat panel (null when none is selected).
   * The global sync loop only merges timeline events into the message cache
   * for this room, so per-room updates never fight over the React Query
   * cache while the user switches conversations.
   */
  activeRoomId: null | string;
  setActiveRoomId: (_roomId: null | string) => void;
  setRoomMeta: (
    _roomId: string,
    _meta: Partial<Omit<RoomMeta, 'clearedAt' | 'updatedAt'>>,
  ) => void;
  clearUnread: (_roomId: string) => void;
  forgetRoom: (_roomId: string) => void;
}

/** How long after clearUnread we ignore stale unread counts from /sync. */
const UNREAD_GRACE_MS = 30_000;

export const useRoomMetaStore = create<RoomMetaStore>()(
  (set) => ({
    meta: {},
    activeRoomId: null,
    setActiveRoomId: (roomId) => set(() => ({ activeRoomId: roomId })),
    setRoomMeta: (roomId, partial) =>
      set((state) => {
        const prev = state.meta[roomId] ?? { updatedAt: 0 };
        const next: RoomMeta = { ...prev, ...partial, updatedAt: Date.now() };

        // If the user just marked this room as read locally, ignore any
        // incoming non-zero unread counts from /sync until the grace
        // period elapses. lastMessageTs still flows through so the sidebar
        // recency sort remains accurate.
        if (prev.clearedAt && Date.now() - prev.clearedAt < UNREAD_GRACE_MS) {
          if ((partial.unreadCount ?? 0) > 0) delete next.unreadCount;
          if ((partial.unreadHighlightCount ?? 0) > 0)
            delete next.unreadHighlightCount;
        }

        if (
          prev.lastMessageTs === next.lastMessageTs &&
          prev.lastMessagePreview === next.lastMessagePreview &&
          prev.unreadCount === next.unreadCount &&
          prev.unreadHighlightCount === next.unreadHighlightCount &&
          // FUNC-02: a batch that only carries m.room.name (or a member-count
          // change) produces a patch with all four counters identical — it must
          // still be applied, otherwise room renames never reach the sidebar.
          prev.roomName === next.roomName &&
          prev.memberCount === next.memberCount
        ) {
          return state;
        }
        return { meta: { ...state.meta, [roomId]: next } };
      }),
    clearUnread: (roomId) =>
      set((state) => {
        const prev = state.meta[roomId];
        if (
          !prev ||
          (prev.unreadCount === 0 && prev.unreadHighlightCount === 0)
        ) {
          // Still stamp clearedAt so a future server-confirmed non-zero value
          // gets suppressed in the grace window.
          if (!prev?.clearedAt) {
            return {
              meta: {
                ...state.meta,
                [roomId]: {
                  ...(prev ?? { updatedAt: 0 }),
                  clearedAt: Date.now(),
                  updatedAt: Date.now(),
                },
              },
            };
          }
          return state;
        }
        return {
          meta: {
            ...state.meta,
            [roomId]: {
              ...prev,
              unreadCount: 0,
              unreadHighlightCount: 0,
              clearedAt: Date.now(),
              updatedAt: Date.now(),
            },
          },
        };
      }),
    forgetRoom: (roomId) =>
      set((state) => {
        if (!(roomId in state.meta)) return state;
        const next = { ...state.meta };
        Reflect.deleteProperty(next, roomId);
        return { meta: next };
      }),
  }),
  'matrix-room-meta',
);
