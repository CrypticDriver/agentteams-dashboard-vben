import type { Ref } from 'vue';

import { nextTick } from 'vue';

type TextField = HTMLInputElement | HTMLTextAreaElement;

/**
 * 受控文本框的"回写"：原版（React 受控组件）里父级如果没接受这次输入
 * （例如 `onChange` 里过滤掉非数字后状态没变），输入框会回到状态值；Vue 里 prop
 * 没变就不会 patch，DOM 会停在用户键入的内容上。这里在 emit 之后的下一个 tick
 * 对一次账，把 DOM 拉回 prop。
 *
 * 只在 `value` 是字符串、且没有 v-model 修饰符（`.number` / `.trim` 会让 prop 与
 * DOM 文本天然不等）时回写。
 */
export function useControlledSync(
  el: Ref<null | TextField>,
  getValue: () => unknown,
  hasModifiers: () => boolean,
) {
  return function syncAfterEmit(): void {
    if (hasModifiers()) return;
    void nextTick(() => {
      const node = el.value;
      const value = getValue();
      if (!node || typeof value !== 'string') return;
      if (node.value !== value) node.value = value;
    });
  };
}
