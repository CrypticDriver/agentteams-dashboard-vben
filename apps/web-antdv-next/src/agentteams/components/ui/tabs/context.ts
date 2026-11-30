import type { ComputedRef, InjectionKey } from 'vue';

export interface TabsContext {
  baseId: string;
  orientation: ComputedRef<'horizontal' | 'vertical'>;
  select: (value: string) => void;
  value: ComputedRef<string | undefined>;
}

export const TABS_KEY: InjectionKey<TabsContext> = Symbol('at-ui-tabs');

export function tabTriggerId(baseId: string, value: string): string {
  return `${baseId}-trigger-${value}`;
}

export function tabContentId(baseId: string, value: string): string {
  return `${baseId}-content-${value}`;
}
