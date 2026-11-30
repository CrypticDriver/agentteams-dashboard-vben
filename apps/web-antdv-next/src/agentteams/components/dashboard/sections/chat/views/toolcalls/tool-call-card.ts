import type { Component } from 'vue';

import type { ToolCallPayload } from './index';

export interface ToolCallCardProps {
  accent: string;
  detail?: unknown;
  detailLabel?: string;
  /** Rendered as a step inside the run-process disclosure. */
  embedded?: boolean;
  /** Root Matrix event id, available via the debug affordance (AC-C7). */
  eventId?: string;
  icon: Component;
  payload: ToolCallPayload;
  /** Number of m.replace revisions merged into the message. */
  revisionCount?: number;
  /** Runtime that produced this tool call (drives the corner badge). */
  runtime?: null | string;
  title: string;
}

export interface ToolRendererProps {
  /** Rendered as a step inside the run-process disclosure. */
  embedded?: boolean;
  eventId?: string;
  payload: ToolCallPayload;
  revisionCount?: number;
  runtime?: null | string;
}

export function parseArguments(
  payload: ToolCallPayload,
): Record<string, unknown> {
  const value = payload.arguments ?? payload.args;
  if (typeof value === 'object' && value !== null && !Array.isArray(value))
    return value;
  if (typeof value !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : { value };
  } catch {
    return { value };
  }
}

export function displayValue(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function statusLabel(status?: string) {
  // `succeeded` is the v1 runtime protocol spelling; the legacy spellings are
  // kept for heuristic cards.
  if (status === 'success' || status === 'succeeded' || status === 'completed')
    return '已完成';
  if (status === 'error' || status === 'failed') return '失败';
  if (status === 'running' || status === 'in_progress') return '进行中';
  return status || '等待中';
}

export function isErrorStatus(status?: string) {
  return status === 'error' || status === 'failed';
}

export function isRunningStatus(status?: string) {
  return status === 'running' || status === 'in_progress';
}

/** First error line of a tool result/note, truncated for the collapsed summary. */
export function errorSummaryOf(payload: ToolCallPayload): null | string {
  const raw =
    typeof payload.result === 'string'
      ? payload.result
      : typeof payload.note === 'string'
        ? payload.note
        : null;
  if (!raw) return null;
  const firstLine = raw
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) return null;
  return firstLine.length > 120 ? `${firstLine.slice(0, 119)}…` : firstLine;
}

export function pathFrom(payload: ToolCallPayload) {
  const args = parseArguments(payload);
  return args.filePath || args.path || args.file;
}
