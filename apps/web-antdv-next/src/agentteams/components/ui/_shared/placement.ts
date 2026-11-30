import type { PopupAlign, PopupSide } from './types';

export type AntPlacement =
  | 'bottom'
  | 'bottomLeft'
  | 'bottomRight'
  | 'left'
  | 'leftBottom'
  | 'leftTop'
  | 'right'
  | 'rightBottom'
  | 'rightTop'
  | 'top'
  | 'topLeft'
  | 'topRight';

/** Radix 的 side + align → antd 的 placement。 */
export function toPlacement(
  side: PopupSide = 'bottom',
  align: PopupAlign = 'center',
): AntPlacement {
  if (align === 'center') return side;
  if (side === 'top' || side === 'bottom') {
    return `${side}${align === 'start' ? 'Left' : 'Right'}`;
  }
  return `${side}${align === 'start' ? 'Top' : 'Bottom'}`;
}

/** antd 实际落位（可能被翻转）→ Radix 的 data-side。 */
export function sideOfPlacement(placement: string | undefined): PopupSide {
  if (!placement) return 'bottom';
  if (placement.startsWith('top')) return 'top';
  if (placement.startsWith('left')) return 'left';
  if (placement.startsWith('right')) return 'right';
  return 'bottom';
}

/**
 * Radix 的 sideOffset / alignOffset → antd `align.offset`（[x, y]，单位 px）。
 *
 * antd 内置 placement 自带 4px 主轴间距；一旦传了 `align.offset` 就整个替换掉，
 * 所以这里给的是"最终间距"，不是在 4px 上再加。
 */
export function toOffset(
  side: PopupSide,
  align: PopupAlign,
  sideOffset: number,
  alignOffset = 0,
): [number, number] {
  const cross = align === 'end' ? -alignOffset : alignOffset;
  switch (side) {
    case 'left': {
      return [-sideOffset, cross];
    }
    case 'right': {
      return [sideOffset, cross];
    }
    case 'top': {
      return [cross, -sideOffset];
    }
    default: {
      return [cross, sideOffset];
    }
  }
}
