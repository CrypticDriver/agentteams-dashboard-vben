/**
 * `class` 作为显式 prop 接收（而不是走 attrs 透传），这样封装内部才能用 `cn()`
 * 做 tailwind-merge：调用方传入的类覆盖封装自带的同组类（与原版 `className` 语义一致）。
 */
export type ClassProp =
  | boolean
  | ClassProp[]
  | null
  | number
  | Record<string, unknown>
  | string
  | undefined;

export type PopupSide = 'bottom' | 'left' | 'right' | 'top';
export type PopupAlign = 'center' | 'end' | 'start';
