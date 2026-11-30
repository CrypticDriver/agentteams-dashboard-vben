import type { FunctionalComponent } from 'vue';

import type { ToolRendererProps } from './tool-call-card';

import { h } from 'vue';

import {
  ApplyPatchToolCall,
  ExecuteCommandToolCall,
  FallbackToolCall,
  ListDirectoryToolCall,
  ReadFileToolCall,
  WebSearchToolCall,
  WriteFileToolCall,
} from './tool-call-card-renderers';

export interface ToolCallPayload {
  [key: string]: unknown;
  args?: Record<string, unknown> | string;
  arguments?: Record<string, unknown> | string;
  /** 'low' = heuristically recognized from a plain notice (no structured protocol). */
  confidence?: string;
  isStreaming?: boolean;
  /** Original notice text for heuristic recognitions. */
  note?: string;
  result?: unknown;
  status?: string;
  tool_name?: string;
}

export type ToolCallRenderer = FunctionalComponent<ToolRendererProps>;

const RENDERERS: Record<string, ToolCallRenderer> = {
  read_file: ReadFileToolCall,
  read: ReadFileToolCall,
  write_file: WriteFileToolCall,
  write: WriteFileToolCall,
  apply_patch: ApplyPatchToolCall,
  applypatch: ApplyPatchToolCall,
  web_search: WebSearchToolCall,
  websearch: WebSearchToolCall,
  execute_command: ExecuteCommandToolCall,
  executecommand: ExecuteCommandToolCall,
  list_directory: ListDirectoryToolCall,
  listdirectory: ListDirectoryToolCall,
};

function normalizeToolName(toolName?: string) {
  return toolName?.replaceAll(/[\s-]/g, '_').toLowerCase();
}

export function resolveToolCallRenderer(
  payload: ToolCallPayload,
): ToolCallRenderer {
  return (
    RENDERERS[normalizeToolName(payload.tool_name) || ''] || FallbackToolCall
  );
}

/**
 * payload: the tool call.
 * runtime: Runtime that produced this tool call (drives the corner badge).
 * eventId: Root Matrix event id, shown when the card is expanded.
 * revisionCount: Number of m.replace revisions merged into the message.
 * embedded: Rendered as a step inside the run-process disclosure.
 */
export const ToolCallView: FunctionalComponent<ToolRendererProps> = (props) =>
  h(resolveToolCallRenderer(props.payload), {
    payload: props.payload,
    runtime: props.runtime,
    eventId: props.eventId,
    revisionCount: props.revisionCount,
    embedded: props.embedded,
  });
ToolCallView.props = [
  'payload',
  'runtime',
  'eventId',
  'revisionCount',
  'embedded',
];
