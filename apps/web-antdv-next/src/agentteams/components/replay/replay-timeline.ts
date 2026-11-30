import type { AuditEvent } from '@/hooks/use-audit-events';
import type { MatrixEvent } from '@/lib/matrix-api';
import type { DisplayMessage } from '@/lib/matrix-events';

import { parseAuditRef } from '@/lib/replay/audit-ref';

export interface ReplayTimelineProps {
  events: MatrixEvent[];
  auditEvents?: AuditEvent[];
  highlightEventId?: null | string;
}

export interface ReplayTimelineRow {
  key: number | string;
  /** 行容器的 `id`（原版 `message.id || message.eventId`）。 */
  anchorId: string | undefined;
  message: DisplayMessage;
  isContinuation: boolean;
  isHighlighted: boolean;
  relatedAudit: AuditEvent | undefined;
}

/** 各维度（eventId / confirmationId / taskId）到审计事件的快速索引（D-2）。 */
export function buildAuditIndex(
  auditEvents: readonly AuditEvent[],
): Map<string, AuditEvent> {
  const map = new Map<string, AuditEvent>();
  for (const audit of auditEvents) {
    const ref = parseAuditRef(audit);
    if (ref.eventId) map.set(ref.eventId, audit);
    if (ref.confirmationId) map.set(ref.confirmationId, audit);
    if (ref.taskId) map.set(ref.taskId, audit);
  }
  return map;
}

export function buildReplayRows(
  messages: readonly DisplayMessage[],
  auditEvents: readonly AuditEvent[],
  highlightEventId: null | string | undefined,
): ReplayTimelineRow[] {
  const auditMatches = buildAuditIndex(auditEvents);
  return messages.map((message, index) => {
    const prev = messages[index - 1];
    const isContinuation = Boolean(
      prev &&
      prev.sender === message.sender &&
      message.timestamp - prev.timestamp < 300_000,
    );
    const isHighlighted = Boolean(
      highlightEventId &&
      (message.id === highlightEventId ||
        message.eventId === highlightEventId ||
        message.canonicalEventId === highlightEventId ||
        message.sourceEventIds?.includes(highlightEventId)),
    );

    // 匹配该消息对应的 hitl.* 或 release.* 审计归因
    const relatedAudit =
      (message.id ? auditMatches.get(message.id) : undefined) ||
      (message.eventId ? auditMatches.get(message.eventId) : undefined) ||
      (message.canonicalEventId
        ? auditMatches.get(message.canonicalEventId)
        : undefined) ||
      auditEvents.find((a) => {
        if (!a.action.startsWith('hitl.') && !a.action.startsWith('release.'))
          return false;
        const delta = Math.abs(a.timestamp - message.timestamp);
        return delta < 5000;
      });

    return {
      key: message.id || message.eventId || index,
      anchorId: message.id || message.eventId,
      message,
      isContinuation,
      isHighlighted,
      relatedAudit,
    };
  });
}

/** 审计标记里紧跟在操作人后面的那段文字。 */
export function auditTraceSuffix(audit: AuditEvent): string {
  return `(${audit.action}) · ${new Date(audit.timestamp).toLocaleTimeString('zh-CN')}`;
}
