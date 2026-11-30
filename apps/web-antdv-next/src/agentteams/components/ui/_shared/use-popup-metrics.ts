import type { Ref } from 'vue';

import { onBeforeUnmount, shallowRef, watch } from 'vue';

export interface PopupMetrics {
  availableHeight: number;
  availableWidth: number;
  triggerHeight: number;
  triggerWidth: number;
}

/**
 * Radix 弹层在内容节点上提供的那组 CSS 变量（`--radix-*-content-available-height`、
 * `--radix-*-trigger-width` 等）的数据来源。原版的类直接引用这些变量
 * （如 `max-h-(--radix-select-content-available-height)`），变量缺失时整条声明失效，
 * 所以封装必须自己量出来、以内联 style 提供。
 *
 * 可用高度取触发元素上下两侧中较大的一侧：antd 放不下时会自动翻到另一侧，
 * 内容不超过较大一侧的空间就一定放得下。
 */
export function usePopupMetrics(
  open: Readonly<Ref<boolean>>,
  getTrigger: () => Element | null | undefined,
  gap: () => number,
  padding = 8,
): Readonly<Ref<PopupMetrics>> {
  const metrics = shallowRef<PopupMetrics>({
    availableHeight: 0,
    availableWidth: 0,
    triggerHeight: 0,
    triggerWidth: 0,
  });

  function measure(): void {
    const rect = getTrigger()?.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;
    const above = rect ? rect.top : 0;
    const below = rect ? viewportHeight - rect.bottom : viewportHeight;
    metrics.value = {
      availableHeight: Math.max(
        0,
        Math.floor(Math.max(above, below) - gap() - padding),
      ),
      availableWidth: Math.max(0, Math.floor(viewportWidth - padding * 2)),
      triggerHeight: rect ? rect.height : 0,
      triggerWidth: rect ? rect.width : 0,
    };
  }

  function stop(): void {
    window.removeEventListener('resize', measure);
  }

  // flush: 'pre' —— 赶在弹层内容首次渲染之前量好，首帧就带着正确的变量。
  watch(
    open,
    (value) => {
      stop();
      if (!value) return;
      measure();
      window.addEventListener('resize', measure);
    },
    { flush: 'pre', immediate: true },
  );

  onBeforeUnmount(stop);
  return metrics;
}
