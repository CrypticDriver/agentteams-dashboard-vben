import { onBeforeUnmount, watch } from 'vue';

interface DismissOutsideOptions {
  active: () => boolean;
  /** 焦点移到外面是否也算（Radix DismissableLayer 的 onFocusOutside）。 */
  focus?: boolean;
  /** 这些元素及其后代不算"外面"。 */
  inside: () => Array<Element | null | undefined>;
  onDismiss: (event: Event) => void;
  /** 在外面按下指针是否算。 */
  pointer?: boolean;
}

/**
 * 弹层面板 → 弹出它的那个元素。
 *
 * 弹层都传送到 body，DOM 上互不包含；但"从 A 里面弹出来的 B"在交互上属于 A 的里面
 * （点 B 不应当关掉 A）。靠这张表沿"面板 → 触发元素"一路往回找，就能还原出嵌套关系。
 */
const owners = new WeakMap<Element, Element>();

/** 弹层面板挂载后登记它是从哪个元素弹出来的。 */
export function linkPopup(
  panel: Element | null | undefined,
  owner: Element | null | undefined,
): void {
  if (panel && owner) owners.set(panel, owner);
}

function isInside(target: Node, inside: Array<Element | null | undefined>) {
  let node: Node | null = target;
  // 嵌套层数有限；上限只是防御登记出环。
  for (let depth = 0; node && depth < 16; depth += 1) {
    const current: Node = node;
    if (inside.some((el) => !!el && (el === current || el.contains(current)))) {
      return true;
    }
    let panel: Element | null =
      current instanceof Element ? current : current.parentElement;
    while (panel && !owners.has(panel)) panel = panel.parentElement;
    node = panel ? (owners.get(panel) ?? null) : null;
  }
  return false;
}

/** "点到 / 聚焦到外面就关"。 */
export function useDismissOutside(options: DismissOutsideOptions): void {
  function onEvent(event: Event): void {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (!isInside(target, options.inside())) options.onDismiss(event);
  }

  function remove(): void {
    document.removeEventListener('pointerdown', onEvent, true);
    document.removeEventListener('focusin', onEvent, true);
  }

  watch(
    options.active,
    (active) => {
      remove();
      if (!active) return;
      if (options.pointer !== false) {
        document.addEventListener('pointerdown', onEvent, true);
      }
      if (options.focus !== false) {
        document.addEventListener('focusin', onEvent, true);
      }
    },
    { flush: 'post', immediate: true },
  );

  onBeforeUnmount(remove);
}
