import type { ComputedRef, InjectionKey, Ref, ShallowRef } from 'vue';

import type { ContentRegistry } from '../_shared/content-registry';
import type { ClassProp, PopupAlign, PopupSide } from '../_shared/types';

export interface DropdownMenuContentProps {
  align?: PopupAlign;
  alignOffset?: number;
  class?: ClassProp;
  side?: PopupSide;
  sideOffset?: number;
}

/** 一层菜单面板（根菜单 / 子菜单）共有的状态。 */
export interface MenuSurface {
  contentEl: ShallowRef<HTMLElement | null>;
  contentId: string;
  /** 本次打开期间是否"点到 / 聚焦到外面"过；是的话关闭后不把焦点还给触发元素。 */
  interactedOutside: { value: boolean };
  /** 是否由键盘打开：是则打开后聚焦第一项，否则聚焦面板自身。 */
  keyboardOpen: { value: boolean };
  open: ComputedRef<boolean>;
  registry: ContentRegistry<DropdownMenuContentProps>;
  setOpen: (open: boolean) => void;
  triggerEl: ShallowRef<HTMLElement | null>;
}

export interface DropdownMenuContext extends MenuSurface {
  /** 选中条目后关闭整个菜单，并把焦点还给触发元素。 */
  close: () => void;
}

export const DROPDOWN_MENU_KEY: InjectionKey<DropdownMenuContext> = Symbol(
  'at-ui-dropdown-menu',
);

export const DROPDOWN_MENU_SUB_KEY: InjectionKey<MenuSurface> = Symbol(
  'at-ui-dropdown-menu-sub',
);

export interface DropdownMenuRadioContext {
  select: (value: string) => void;
  value: Ref<string | undefined>;
}

export const DROPDOWN_MENU_RADIO_KEY: InjectionKey<DropdownMenuRadioContext> =
  Symbol('at-ui-dropdown-menu-radio');

export const ITEM_SELECTOR = '[role^="menuitem"]';
