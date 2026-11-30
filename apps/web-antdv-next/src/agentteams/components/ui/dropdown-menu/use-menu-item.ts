import { inject, ref } from 'vue';

import { DROPDOWN_MENU_KEY } from './context';

/**
 * 菜单条目共有的行为：鼠标移上去即聚焦（"高亮"就是 DOM 焦点，原版的 `focus:` 类靠它
 * 生效）、移出时焦点回到面板；点击后先让调用方的 `click` 处理，再触发可取消的
 * `select`，没被 `preventDefault()` 就关闭整个菜单。
 */
export function useMenuItem(
  component: string,
  isDisabled: () => boolean,
  emit: {
    (name: 'click', event: MouseEvent): void;
    (name: 'select', event: Event): void;
  },
  /** 勾选 / 单选的状态变更；不受 `select` 的 preventDefault 影响（与 Radix 一致）。 */
  onActivate?: () => void,
) {
  const found = inject(DROPDOWN_MENU_KEY, undefined);
  if (!found) {
    throw new Error(`<${component}> 必须放在 <DropdownMenu> 里面`);
  }
  const context = found;
  const highlighted = ref(false);

  function panelOf(target: EventTarget | null): HTMLElement | null {
    return target instanceof HTMLElement
      ? target.closest<HTMLElement>('[role="menu"]')
      : null;
  }

  const on = {
    blur(): void {
      highlighted.value = false;
    },
    click(event: MouseEvent): void {
      if (isDisabled()) return;
      emit('click', event);
      if (event.defaultPrevented) return;
      const selectEvent = new Event('select', { cancelable: true });
      emit('select', selectEvent);
      onActivate?.();
      if (!selectEvent.defaultPrevented) context.close();
    },
    focus(): void {
      highlighted.value = true;
    },
    pointerleave(event: PointerEvent): void {
      if (event.pointerType !== 'mouse') return;
      panelOf(event.currentTarget)?.focus({ preventScroll: true });
    },
    pointermove(event: PointerEvent): void {
      if (event.pointerType !== 'mouse') return;
      const target = event.currentTarget;
      if (!(target instanceof HTMLElement)) return;
      if (isDisabled()) {
        panelOf(target)?.focus({ preventScroll: true });
      } else if (document.activeElement !== target) {
        target.focus({ preventScroll: true });
      }
    },
  };

  return { context, highlighted, on };
}
