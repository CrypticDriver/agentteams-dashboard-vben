import type { ParsedA2uiBlock } from '@/lib/a2ui/parser';

import type { ToolCallPayload } from './toolcalls';

export interface RunProcessDisclosureProps {
  /** Turn is still open (pending/running): keep progress visible. */
  active?: boolean;
  /** Contiguous thinking / tool-call blocks of one run segment. */
  blocks: ParsedA2uiBlock[];
  eventId?: string;
  /** Message-level streaming flag, used when a block carries no own flag. */
  isStreaming?: boolean;
  revisionCount?: number;
  runtime?: null | string;
}

export function toolPayloadOf(block: ParsedA2uiBlock): null | ToolCallPayload {
  if (block.type === 'tool_call') {
    return (block.payload ?? {}) as ToolCallPayload;
  }
  if (block.type === 'card') {
    const payload = block.payload as ToolCallPayload | undefined;
    if (
      payload &&
      (payload.type === 'tool_call' || typeof payload.tool_name === 'string')
    ) {
      return payload;
    }
  }
  return null;
}

/**
 * Process blocks are folded behind one disclosure per run segment. Interactive
 * output (confirmation cards, A2UI surfaces, final text) stays outside so a
 * collapsed process never hides something the human must act on.
 */
export function isProcessBlock(block: ParsedA2uiBlock): boolean {
  // Narrated steps (ChatIR marks qwenpaw thread text / earlier answer steps as
  // inProcess) belong inside the fold. Attachments stay outside so a
  // step-scoped file card remains visible next to its fold, unless the step
  // itself is a long-message narration (the attachment *is* its content).
  if (block.type === 'text') return block.inProcess === true;
  if (block.type === 'attachment') return block.inProcess === true;
  return (
    block.type === 'thinking' ||
    block.type === 'tool_call' ||
    toolPayloadOf(block) !== null
  );
}

export function isBlockRunning(
  block: ParsedA2uiBlock,
  messageStreaming: boolean,
): boolean {
  if (block.type === 'thinking')
    return (block.isStreaming ?? messageStreaming) === true;
  const payload = toolPayloadOf(block);
  if (!payload) return false;
  // Keyword-heuristic cards always claim `running`; that is a guess, not a
  // live signal, so it must not keep the finished fold open.
  if (payload.confidence === 'low') return false;
  const status = typeof payload.status === 'string' ? payload.status : '';
  if (block.isStreaming === true || payload.isStreaming === true) return true;
  if (status === 'running' || status === 'in_progress') return true;
  // Some parsers emit tool steps without status; while the message is still
  // streaming they count as in-flight unless a result already landed.
  return !status && messageStreaming && payload.result === undefined;
}

export function isBlockFailed(block: ParsedA2uiBlock): boolean {
  const payload = toolPayloadOf(block);
  const status = typeof payload?.status === 'string' ? payload.status : '';
  return status === 'error' || status === 'failed';
}
