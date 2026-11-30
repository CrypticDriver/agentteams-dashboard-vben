import type { ComputedRef, InjectionKey, Ref, ShallowRef } from 'vue';

import type { ContentRegistry } from '../_shared/content-registry';
import type { ClassProp, PopupAlign, PopupSide } from '../_shared/types';

export interface PopoverContentProps {
  align?: PopupAlign;
  alignOffset?: number;
  class?: ClassProp;
  /** 仅为兼容原版写法而接收；越界时的翻转 / 平移由 antd 自动处理。 */
  collisionPadding?: number;
  side?: PopupSide;
  sideOffset?: number;
}

export type PopoverFocusEventName = 'closeAutoFocus' | 'openAutoFocus';

export interface PopoverContext {
  /** 有 PopoverAnchor 时弹层以它定位，PopoverTrigger 只负责开关。 */
  anchorCount: Ref<number>;
  anchorEl: ShallowRef<HTMLElement | null>;
  contentEl: ShallowRef<HTMLElement | null>;
  contentId: string;
  /** 本次打开期间是否"点到 / 聚焦到外面"过；是的话关闭后不把焦点还给触发元素。 */
  interactedOutside: { value: boolean };
  /** 把 openAutoFocus / closeAutoFocus 转给 PopoverContent 的监听者。 */
  notify: ShallowRef<
    ((name: PopoverFocusEventName, event: Event) => void) | undefined
  >;
  open: ComputedRef<boolean>;
  registry: ContentRegistry<PopoverContentProps>;
  setOpen: (open: boolean) => void;
  triggerEl: ShallowRef<HTMLElement | null>;
}

export const POPOVER_KEY: InjectionKey<PopoverContext> =
  Symbol('at-ui-popover');
