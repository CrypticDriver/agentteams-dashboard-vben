import type { ComputedRef, InjectionKey, Ref, ShallowRef, Slots } from 'vue';

import type { ContentRegistry } from '../_shared/content-registry';
import type { ClassProp, PopupAlign, PopupSide } from '../_shared/types';

export interface SelectContentProps {
  align?: PopupAlign;
  class?: ClassProp;
  /** 仅为兼容原版写法而接收；始终按 `popper`（贴着触发器弹出）处理。 */
  position?: 'item-aligned' | 'popper';
  side?: PopupSide;
  sideOffset?: number;
}

export interface SelectItemRecord {
  disabled: boolean;
  slots: Slots;
  value: string;
}

export interface SelectContext {
  /** 选中后关闭，并把焦点还给触发器。 */
  close: () => void;
  contentEl: ShallowRef<HTMLElement | null>;
  contentId: string;
  disabled: ComputedRef<boolean>;
  interactedOutside: { value: boolean };
  /** 已登记的条目（SelectContent 关着的时候也在），供 SelectValue 显示选中项的内容。 */
  items: Map<symbol, SelectItemRecord>;
  /** `items` 不是响应式的，增删改时自增。 */
  itemsVersion: Ref<number>;
  open: ComputedRef<boolean>;
  registry: ContentRegistry<SelectContentProps>;
  required: ComputedRef<boolean>;
  select: (value: string) => void;
  setOpen: (open: boolean) => void;
  triggerEl: ShallowRef<HTMLElement | null>;
  value: ComputedRef<string | undefined>;
}

export const SELECT_KEY: InjectionKey<SelectContext> = Symbol('at-ui-select');

/**
 * SelectContent 的插槽会被渲染两次：
 * - `collect`：由 SelectContent 自己渲染到一个不挂进文档的节点里，条目只登记、不产生 DOM
 *   （这样没打开时 SelectValue 也知道选中项长什么样）；
 * - `render`：打开时由弹层渲染出真正的条目。
 */
export type SelectMode = 'collect' | 'render';

export const SELECT_MODE_KEY: InjectionKey<SelectMode> =
  Symbol('at-ui-select-mode');

export interface SelectScrollContext {
  canScrollDown: Ref<boolean>;
  canScrollUp: Ref<boolean>;
  startScroll: (direction: -1 | 1) => void;
  stopScroll: () => void;
}

export const SELECT_SCROLL_KEY: InjectionKey<SelectScrollContext> = Symbol(
  'at-ui-select-scroll',
);

export const OPTION_SELECTOR = '[role="option"]';

/** 没有选中值时显示 placeholder（与 Radix 一致：`''` 与 `undefined` 都算没有）。 */
export function isEmptyValue(value: string | undefined): boolean {
  return value === undefined || value === '';
}
