import type { ClassProp } from '@/components/ui/_shared/types';

type ResourceKind = 'human' | 'manager' | 'team' | 'worker';

export interface PhaseBadgeProps {
  kind: ResourceKind;
  phase: string;
  class?: ClassProp;
}

export interface RuntimeBadgeProps {
  runtime: string;
  class?: ClassProp;
  /** 'sm' renders a compact corner badge (used on Chat thinking/tool cards). */
  size?: 'default' | 'sm';
  /** Show the runtime capability note on hover. */
  withTooltip?: boolean;
}
