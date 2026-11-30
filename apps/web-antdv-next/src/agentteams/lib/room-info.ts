/**
 * Moved from `components/dashboard/sections/chat/room-info.ts` (type only) so
 * lib does not import from components; the component path re-exports it.
 */
import type { TeamResponse } from '@/lib/agentteams-api';

export interface RoomInfo {
  id: string;
  name: string;
  type: 'human' | 'manager' | 'project' | 'team' | 'unknown' | 'worker';
  /** Product role of a direct assistant conversation. */
  agentRole?: 'leader' | 'operations';
  /** Room membership verified with the current user's own Matrix session. */
  access?: 'checking' | 'disconnected' | 'error' | 'joined' | 'not-joined';
  members: string[];
  parentTeam?: string;
  /** Controller project behind a project room (project rooms only). */
  projectId?: string;
  /** AgentTeams team owning a project room (project rooms only). */
  teamId?: string;
  teamRole?: 'admin' | 'member';
  matrixUserId?: string;
  /** Worker MXIDs of this room (worker rooms: [the worker]; team rooms:
   *  the team's workers). Drives the session running dot (A17). */
  workerMatrixUserIds?: string[];
  phase?: string;
  /** Worker runtime (worker rooms only). */
  runtime?: string;
  /** AgentTeams worker resource name owning this room (worker rooms). */
  workerName?: string;
  /** Full AgentTeams team resource behind a team room (drives the header detail). */
  team?: TeamResponse;
  /** Latest message timestamp in this room (epoch ms). Drives sidebar sort. */
  lastMessageTs?: number;
  /** Latest message preview shown under the room name. */
  lastMessagePreview?: string;
  /** Unread message count (from /sync unread_notifications). */
  unreadCount?: number;
  /** Unread count of @mentions / highlighted messages. */
  unreadHighlightCount?: number;
  /** Joined member count (drives the 群组/私聊 kind filter; >2 = group). */
  memberCount?: number;
}
