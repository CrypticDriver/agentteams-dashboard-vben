import type { HumanResponse, UpdateHumanRequest } from '@/lib/agentteams-api';

export function parseNameList(value: string): string[] {
  return value
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface HumanEditDraft {
  displayName: string;
  email: string;
  permissionLevel: 1 | 2 | 3;
  accessibleTeams: string;
  accessibleWorkers: string;
  note: string;
}

/**
 * #1209 PUT /humans/{name} is merge-patch semantics: absent key = unchanged,
 * present key = replace, explicit empty list = clear. This builds the minimal
 * diff so an untouched field is never re-sent (and a cleared list is sent as
 * `[]` rather than omitted, which would leave it unchanged).
 */
export function buildHumanUpdatePayload(
  human: HumanResponse,
  draft: HumanEditDraft,
): UpdateHumanRequest {
  const payload: UpdateHumanRequest = {};
  if (draft.displayName !== (human.displayName ?? '')) {
    payload.displayName = draft.displayName;
  }
  if (draft.email !== (human.email ?? '')) {
    payload.email = draft.email;
  }
  if (draft.permissionLevel !== (human.permissionLevel ?? 2)) {
    payload.permissionLevel = draft.permissionLevel;
  }
  if (
    parseNameList(draft.accessibleTeams).join('|') !==
    (human.accessibleTeams ?? []).join('|')
  ) {
    payload.accessibleTeams = parseNameList(draft.accessibleTeams);
  }
  if (
    parseNameList(draft.accessibleWorkers).join('|') !==
    (human.accessibleWorkers ?? []).join('|')
  ) {
    payload.accessibleWorkers = parseNameList(draft.accessibleWorkers);
  }
  if (draft.note !== (human.note ?? '')) {
    payload.note = draft.note;
  }
  return payload;
}
