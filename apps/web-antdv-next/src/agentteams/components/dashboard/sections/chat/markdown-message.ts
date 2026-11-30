import { mxcToDownloadUrl } from '@/lib/matrix-media';

/** Block-level Markdown features that must keep the full renderer while streaming. */
export function hasBlockFeatures(text: string): boolean {
  return (
    /(?:^|\n)\s*```/.test(text) ||
    /(?:^|\n)\s*#{1,6}\s/.test(text) ||
    /(?:^|\n)\s*>\s/.test(text) ||
    /(?:^|\n)\s*(?:[-*+]|\d+[.)])\s+/.test(text) ||
    /\|.*\|/.test(text) ||
    /\$\$/.test(text)
  );
}

/** GFM table separator row, e.g. "| --- | --- |" or "|:--|--:|". */
const GFM_SEPARATOR_ROW = /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/m;

/** Whether the text carries a Markdown GFM table (pipe header + separator row). */
export function hasMarkdownTable(text: string): boolean {
  return text.includes('|') && GFM_SEPARATOR_ROW.test(text);
}

/** Strips HTML markup so a formatted_body can be inspected as plain text. */
export function htmlToPlainText(html: string): string {
  return html
    .replaceAll(/<br\s*\/?>/gi, '\n')
    .replaceAll(/<\/(?:p|div|tr|h[1-6]|li)>/gi, '\n')
    .replaceAll(/<[^>]+>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
}

/** Bare mxc:// URIs in plain-text bodies → clickable markdown download links. */
export function linkifyMxcUris(text: string, homeserver?: string): string {
  if (!text.includes('mxc://')) return text;
  return text.replaceAll(
    /mxc:\/\/([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)/g,
    (match) => {
      const url = mxcToDownloadUrl(match, homeserver, { download: true });
      return url ? `[${match}](${url})` : match;
    },
  );
}

export const HTML_INLINE_LIMIT = 512 * 1024;

export function formatFileSize(size?: number): string {
  if (!size) return '';
  if (size > 1024 * 1024) return `(${(size / (1024 * 1024)).toFixed(1)} MB)`;
  return `(${(size / 1024).toFixed(1)} KB)`;
}

/**
 * 引用块（回复时带进来的原消息）在气泡内的唯一一套版式（方案 v3 B-4）。
 *
 * 原来两处各写一份 `border-l-4 border-emerald-500/50 pl-4 italic`（一份在流式
 * 渲染的 [&_blockquote] 变体里，一份在 react-markdown 的 components 里），
 * 颜色写死绿色不跟随主题，缩进也比消息里其它次级信息宽一档。引用是「别人的
 * 话」而不是正文，统一成细左边线 + 12px 缩进 + 次要色。
 */
export const QUOTE_CLASS =
  'my-2 border-l-2 border-border pl-3 italic text-muted-foreground';
