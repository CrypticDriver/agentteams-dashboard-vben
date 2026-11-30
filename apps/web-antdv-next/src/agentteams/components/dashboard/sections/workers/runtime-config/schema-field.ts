import type { SurfaceField } from '@/lib/runtime-surface';

import { formatFieldValue } from '@/lib/runtime-surface';

export const MASK = '已设置，未修改时保持原值';

export type SchemaControlKind =
  | 'array'
  | 'json'
  | 'legacy-number'
  | 'number'
  | 'record'
  | 'secret'
  | 'select'
  | 'sensitive-object'
  | 'string-list'
  | 'switch'
  | 'text';

export interface RecordRow {
  key: string;
  text: string;
}

export function isMasked(field: SurfaceField, value: unknown): boolean {
  return field.sensitive === true && (value === '***' || value === undefined);
}

export function objectText(value: unknown): string {
  if (value === undefined || value === null) return '—';
  return typeof value === 'object'
    ? JSON.stringify(value, null, 2)
    : String(value);
}

export function prettyJson(value: unknown): string {
  return value === undefined || value === null
    ? ''
    : JSON.stringify(value, null, 2);
}

export function coerceText(text: string): unknown {
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (
    text !== '' &&
    Number.isFinite(Number(text)) &&
    String(Number(text)) === text
  ) {
    return Number(text);
  }
  return text;
}

export function controlKind(field: SurfaceField): SchemaControlKind {
  switch (field.type) {
    case 'array': {
      return 'array';
    }
    case 'bool':
    case 'boolean': {
      return 'switch';
    }
    case 'enum': {
      return 'select';
    }
    case 'float':
    case 'int': {
      return 'legacy-number';
    }
    case 'number': {
      return 'number';
    }
    case 'object': {
      return field.sensitive === true ? 'sensitive-object' : 'json';
    }
    case 'record': {
      return 'record';
    }
    case 'secret': {
      return 'secret';
    }
    case 'string': {
      return field.enum ? 'select' : 'text';
    }
    case 'string-list': {
      return 'string-list';
    }
    default: {
      return 'json';
    }
  }
}

export function arrayElemType(
  field: SurfaceField,
  rows: unknown[],
): 'boolean' | 'number' | 'string' {
  const first =
    rows.length > 0
      ? rows[0]
      : Array.isArray(field.default) && field.default.length > 0
        ? field.default[0]
        : field.default;
  return typeof first === 'number'
    ? 'number'
    : typeof first === 'boolean'
      ? 'boolean'
      : 'string';
}

export function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function recordRows(record: Record<string, unknown>): RecordRow[] {
  return Object.entries(record).map(([key, v]) => ({
    key,
    text: v === null || v === undefined ? '' : String(v),
  }));
}

export function rowsToRecord(rows: RecordRow[]): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (!key) continue;
    record[key] = coerceText(row.text);
  }
  return record;
}

export function readOnlyText(field: SurfaceField, value: unknown): string {
  return Array.isArray(value)
    ? value.map((v) => formatFieldValue(field, v)).join(', ')
    : formatFieldValue(field, value);
}
