/**
 * Moved from `components/dashboard/sections/chat/room-builders.ts` so
 * `hooks/use-global-matrix-sync.ts` does not import from components;
 * `room-builders.ts` re-exports it.
 */
const PREVIEW_MAX = 72;

/** Flatten a Matrix event body into a one-line sidebar preview. */
export function extractMessagePreview(event: {
  content?: { body?: unknown; msgtype?: string };
  type?: string;
}): string | undefined {
  if (event.type && event.type !== 'm.room.message') return undefined;
  const content = event.content;
  if (!content) return undefined;
  if (content.msgtype === 'm.image') return '[图片]';
  if (content.msgtype === 'm.file') return '[文件]';
  if (content.msgtype === 'm.audio') return '[音频]';
  if (content.msgtype === 'm.video') return '[视频]';
  const body = content.body;
  if (typeof body !== 'string') return undefined;
  const flat = body.replaceAll(/\s+/g, ' ').trim();
  if (!flat) return undefined;
  return flat.length > PREVIEW_MAX ? `${flat.slice(0, PREVIEW_MAX)}…` : flat;
}
