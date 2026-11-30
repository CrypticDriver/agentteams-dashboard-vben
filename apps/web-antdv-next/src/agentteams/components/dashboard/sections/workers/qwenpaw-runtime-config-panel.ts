import type { EditMap, Rc } from '@/lib/qwenpaw-runtime-config-model';

export interface Banner {
  kind: 'err' | 'info' | 'ok' | 'warn';
  text: string;
}

export function asObject(v: unknown): Rc {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Rc) : {};
}

/** Mask credentials inside the read-only memory JSON view (never dump a
 * password/secret back to the page). */
export function maskSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => maskSensitive(entry));
  if (value && typeof value === 'object') {
    const out: Rc = {};
    for (const [key, entry] of Object.entries(value as Rc)) {
      out[key] = /pass(word)?|secret|token|api[_-]?key|credential|auth/i.test(
        key,
      )
        ? '***'
        : maskSensitive(entry);
    }
    return out;
  }
  return value;
}

const BANNER_CLASS: Record<Banner['kind'], string> = {
  ok: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',
  warn: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
  info: 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200',
  err: 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300',
};

export function bannerClass(kind: Banner['kind']): string {
  return BANNER_CLASS[kind];
}

export function valueOf(
  edits: EditMap,
  key: string,
  fallback: unknown,
): string {
  const edited = edits[key];
  if (edited !== undefined) return String(edited);
  return fallback === null || fallback === undefined ? '' : String(fallback);
}

export function boolOf(
  edits: EditMap,
  key: string,
  fallback: boolean,
): boolean {
  const edited = edits[key];
  return edited === undefined ? fallback : edited === true;
}

export function joinList(value: unknown): string {
  return (value as string[] | undefined)?.join(', ') ?? '';
}
