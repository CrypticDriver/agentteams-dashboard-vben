import type { ComputedRef, InjectionKey, Ref } from 'vue';

import type { ContentRegistry } from '../_shared/content-registry';
import type { ClassProp, PopupAlign, PopupSide } from '../_shared/types';

export interface TooltipProviderContext {
  delayDuration: Ref<number>;
}

export const TOOLTIP_PROVIDER_KEY: InjectionKey<TooltipProviderContext> =
  Symbol('at-ui-tooltip-provider');

export interface TooltipContentProps {
  align?: PopupAlign;
  class?: ClassProp;
  side?: PopupSide;
  sideOffset?: number;
}

export interface TooltipContext {
  contentId: string;
  /** 毫秒。 */
  delayDuration: ComputedRef<number>;
  open: ComputedRef<boolean>;
  registry: ContentRegistry<TooltipContentProps>;
  setOpen: (open: boolean) => void;
}

export const TOOLTIP_KEY: InjectionKey<TooltipContext> =
  Symbol('at-ui-tooltip');
