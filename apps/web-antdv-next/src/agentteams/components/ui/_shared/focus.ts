import { nextTick } from 'vue';

const TABBABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]',
  '[contenteditable="true"]',
].join(',');

/**
 * 容器内按 DOM 顺序可 Tab 到的元素。
 *
 * 只按属性判断（tabindex < 0、disabled、hidden / inert 祖先），不做基于布局的可见性
 * 检查——jsdom 没有布局，基于 offsetParent 的判断在单测里会全军覆没。
 */
export function tabbables(root: Element): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const node of root.querySelectorAll<HTMLElement>(TABBABLE_SELECTOR)) {
    if (node.tabIndex < 0) continue;
    if (node.closest('[hidden],[inert]')) continue;
    out.push(node);
  }
  return out;
}

export function firstTabbable(root: Element): HTMLElement | undefined {
  return tabbables(root)[0];
}

/** 当前焦点是否在容器内（含容器自身）。 */
export function hasFocusWithin(root: Element): boolean {
  const active = document.activeElement;
  return !!active && (active === root || root.contains(active));
}

/**
 * Tab / Shift+Tab 在容器内首尾相接（Radix FocusScope 的 `loop`）。
 * 焦点不在容器里（例如在从容器里弹出、传送到别处的浮层上）时不干预。
 */
export function loopTabWithin(event: KeyboardEvent, root: HTMLElement): void {
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const active = document.activeElement;
  if (!active || !root.contains(active)) return;
  const list = tabbables(root);
  const first = list[0];
  const last = list[list.length - 1];
  if (!first || !last) {
    event.preventDefault();
    return;
  }
  if (event.shiftKey && (active === first || active === root)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * 把焦点交给刚挂载的弹层内容。
 *
 * antd 的弹层在首帧可能还处于不可聚焦的状态（动效的准备阶段），`focus()` 会静默
 * 失败，所以没成功就按帧重试几次。返回取消函数（内容卸载时调用）。
 *
 * 第一次尝试放到 nextTick：弹层开在 Dialog 里时，antd 的焦点圈定要等本轮渲染收尾
 * 才把新弹层登记为"允许聚焦"，在挂载钩子里同步 focus 会被它拉回 Dialog 里上一个
 * 焦点元素——焦点这一来一回会被外层弹层当成"焦点移到外面"而把刚打开的这层关掉。
 */
export function focusSoon(
  getTarget: () => HTMLElement | null | undefined,
  tries = 8,
): () => void {
  let cancelled = false;
  let left = tries;
  const attempt = (): void => {
    if (cancelled) return;
    const target = getTarget();
    if (!target?.isConnected) return;
    target.focus({ preventScroll: true });
    if (document.activeElement === target) return;
    left -= 1;
    if (left > 0 && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(attempt);
    }
  };
  void nextTick(attempt);
  return () => {
    cancelled = true;
  };
}
