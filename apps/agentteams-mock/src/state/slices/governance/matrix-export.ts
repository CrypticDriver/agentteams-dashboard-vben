import type { JsonObject } from '../../../types';

import { isRecord } from '../../../types';

/**
 * Matrix 消息导出的纯函数部分（源工程 `debug-log/matrix.ts` + `debug-log/redact.ts`）。
 * 种子回放包与 #63 / #71 / #72 的运行期导出共用，保证两边格式一致。
 */

interface RedactPattern {
  keepPrefix: boolean;
  pattern: RegExp;
}

/** 源工程 `PII_PATTERNS`，顺序一致。 */
const PII_PATTERNS: RedactPattern[] = [
  {
    keepPrefix: false,
    pattern:
      /\b[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dX]\b/gi,
  },
  { keepPrefix: false, pattern: /(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d{9}(?!\d)/g },
  {
    keepPrefix: false,
    pattern: /\b[\w.%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
  },
  {
    keepPrefix: false,
    pattern: /\b(?:6\d{15,18}|4\d{15}|5[1-5]\d{14}|3[47]\d{13}|62\d{14,17})\b/g,
  },
  {
    keepPrefix: false,
    pattern:
      /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g,
  },
  { keepPrefix: false, pattern: /\bLTAI[A-Za-z0-9]{12,30}\b/g },
  {
    keepPrefix: true,
    pattern:
      /((?:access_?key_?secret|secret_?access_?key)\s*[:=]\s*)(\S{20,})/gi,
  },
  { keepPrefix: false, pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { keepPrefix: false, pattern: /\bsk-[A-Za-z0-9]{20,}\b/g },
  { keepPrefix: false, pattern: /\bsk-ant-[A-Za-z0-9-]{20,}\b/g },
  { keepPrefix: false, pattern: /\bsk-sp-[A-Za-z0-9]{20,}\b/g },
  { keepPrefix: false, pattern: /\bsk-[a-f0-9]{32,}\b/g },
  { keepPrefix: true, pattern: /(Bearer\s+)([\w.-]{20,})/gi },
  {
    keepPrefix: true,
    pattern:
      /((?:password|passwd|pwd|secret|token|access_?token|refresh_?token|id_?token|api_?key|access_?key|secret_?key|private_?key|credential|appkey|app_?secret|auth_?token|signing_?key|client_?secret|master_?key)\s*[:=]\s*)(\S+)/gi,
  },
  {
    keepPrefix: false,
    pattern: /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}\b/g,
  },
  { keepPrefix: false, pattern: /\bsyt_[\w-]{10,}\b/g },
  { keepPrefix: false, pattern: /\b[A-F0-9]{32,}\b/gi },
  { keepPrefix: false, pattern: /\b[EG]\d{8}\b/gi },
  { keepPrefix: false, pattern: /\b\d{3}-\d{2}-\d{4}\b/g },
];

const SECRET_FIELD_PATTERN =
  /^(?:password|passwd|pwd|secret|token|access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|access[_-]?key(?:[_-]?secret)?|secret[_-]?access[_-]?key|secret[_-]?key|private[_-]?key|credential|app[_-]?key|app[_-]?secret|auth[_-]?token|signing[_-]?key|client[_-]?secret|master[_-]?key)$/i;

export function redactPii(text: string): string {
  let out = text;
  for (const { keepPrefix, pattern } of PII_PATTERNS) {
    out = keepPrefix
      ? out.replace(pattern, '$1****')
      : out.replace(pattern, '****');
  }
  return out;
}

export function redactJsonStrings(value: unknown): unknown {
  if (typeof value === 'string') return redactPii(value);
  if (Array.isArray(value)) return value.map((item) => redactJsonStrings(item));
  if (isRecord(value)) {
    const out: JsonObject = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = SECRET_FIELD_PATTERN.test(key)
        ? '****'
        : redactJsonStrings(item);
    }
    return out;
  }
  return value;
}

export interface ExportableEvent {
  content: JsonObject;
  event_id: string;
  origin_server_ts: number;
  sender: string;
  type: string;
}

/** 源工程 `formatEvent`：JSONL 里的一行。 */
export function formatExportRecord(
  event: ExportableEvent,
  redact: boolean,
): unknown {
  const content = event.content;
  const record: JsonObject = {
    event_id: event.event_id,
    type: event.type,
    sender: event.sender,
    timestamp: event.origin_server_ts,
    time: new Date(event.origin_server_ts).toISOString(),
  };
  if (event.type === 'm.room.message') {
    record.msgtype = content.msgtype;
    record.body = content.body;
    if (content.format) record.format = content.format;
    if (content.url) record.url = content.url;
    if (content['m.relates_to']) record.relates_to = content['m.relates_to'];
  } else {
    record.content = content;
  }
  return redact ? redactJsonStrings(record) : record;
}

function sanitizeFilename(name: string): string {
  return name
    .replaceAll(/[^\w\-. ]/g, '_')
    .trim()
    .slice(0, 80);
}

/** `matrix-messages/<房间名>_<房间 id>.jsonl`（没有房间名时只有 id）。 */
export function exportFileKey(roomName: string, roomId: string): string {
  const namePart = roomName ? sanitizeFilename(roomName) : '';
  const idPart = sanitizeFilename(roomId);
  const filename = namePart ? `${namePart}_${idPart}.jsonl` : `${idPart}.jsonl`;
  return `matrix-messages/${filename}`;
}

export function exportFileContent(
  events: ExportableEvent[],
  redact: boolean,
): string {
  const lines = events.map((event) =>
    JSON.stringify(formatExportRecord(event, redact)),
  );
  return `${lines.join('\n')}\n`;
}
