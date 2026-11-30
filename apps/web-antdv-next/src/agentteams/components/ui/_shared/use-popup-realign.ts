import type { Ref } from 'vue';

import { ref, watch } from 'vue';

/**
 * 修正 antdv-next 弹层（Tooltip / Popover / Dropdown，底层 `@v-c/trigger`）偶发的
 * "打开后停在屏幕外、约 1s 后才归位"。
 *
 * 成因：trigger 用函数 ref 拿弹层 DOM，函数 ref 在弹层组件挂载时同步执行，而弹层
 * 内部的元素 ref 要到 post flush 才赋值，于是第一次拿到的是 null；只有 trigger 再
 * 渲染一次才会补上。动效期间（antd 写死 1s）trigger 只做"缓存对齐"，首次对齐落空
 * 后就要等动效结束才归位。
 *
 * 用法：`const track = usePopupRealign(isOpen)`，在传给 antd 弹层的内容插槽里调用
 * `track()`（插槽在 antd 组件的渲染函数里执行，读到的响应式依赖会让它重渲染一次）。
 */
export function usePopupRealign(open: Readonly<Ref<boolean>>): () => number {
  const tick = ref(0);
  watch(
    open,
    (value) => {
      // 必须在同一轮 flush 的 post 阶段同步自增：trigger 的首次对齐排在本轮 flush
      // 之后的微任务里，赶在它之前补一次渲染，它就能拿到弹层 DOM。
      if (value) tick.value += 1;
    },
    { flush: 'post' },
  );
  return () => tick.value;
}
