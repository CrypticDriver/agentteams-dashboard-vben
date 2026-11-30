import type { CapabilityBucket, PanelField } from '@/lib/runtime-section-model';
import type { RuntimeSurface } from '@/lib/runtime-surface';

export interface RuntimeConfigPanelProps {
  surface: RuntimeSurface;
  runtime?: string;
  bucket?: CapabilityBucket;
  /** Flat dotted draft (buildDraft output). */
  draft: Record<string, unknown>;
  /** Load-time baseline (buildDraft) — changed count + reset target. */
  initialDraft: Record<string, unknown>;
  disabled?: boolean;
  errors?: Record<string, string>;
  values?: Record<string, unknown>;
}

export interface PanelSub {
  id: string;
  label: string;
  fields: PanelField[];
}

export interface PanelTab {
  key: string;
  label: string;
  fields: PanelField[];
  subs: PanelSub[];
}

export interface PanelGroup {
  id: string;
  title: string;
  fields: PanelField[];
}

export function fieldsFor(
  fields: PanelField[],
  query: string,
  advancedKeys: ReadonlySet<string>,
  showAdvanced: boolean,
): PanelField[] {
  const q = query.trim().toLowerCase();
  return fields.filter((field) => {
    if (!showAdvanced && advancedKeys.has(field.key)) return false;
    if (q === '') return true;
    return `${field.key} ${field.label ?? ''} ${field.description ?? ''}`
      .toLowerCase()
      .includes(q);
  });
}

export function countHits(groups: PanelGroup[], tabs: PanelTab[]): number {
  return groups.length > 0
    ? groups.reduce((n, group) => n + group.fields.length, 0)
    : tabs.reduce(
        (n, tab) =>
          n +
          (tab.subs.length > 0
            ? tab.subs.reduce((m, sub) => m + sub.fields.length, 0)
            : tab.fields.length),
        0,
      );
}
