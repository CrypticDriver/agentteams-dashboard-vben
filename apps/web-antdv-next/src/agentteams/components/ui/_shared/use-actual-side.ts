import type { ComputedRef, Ref } from 'vue';

import type { PopupSide } from './types';

import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { sideOfPlacement } from './placement';

/**
 * 弹层实际落在触发元素的哪一侧（Radix 的 `data-side`）。
 *
 * 空间不够时 antd 会把弹层翻到对侧，并把实际落位写进弹层根节点的类名
 * （`ant-xxx-placement-topLeft`）；这里监听这个类名。拿不到时退回调用方请求的方向。
 */
export function useActualSide(
  panel: Readonly<Ref<HTMLElement | null>>,
  requested: () => PopupSide,
): ComputedRef<PopupSide> {
  const actual = ref<PopupSide>();
  let observer: MutationObserver | undefined;

  onMounted(() => {
    const root = panel.value?.closest('.at-ui-popup');
    if (!root) return;
    const read = (): void => {
      const matched = /-placement-([a-z]+)/i.exec(root.className);
      actual.value = matched?.[1] ? sideOfPlacement(matched[1]) : undefined;
    };
    read();
    if (typeof MutationObserver === 'undefined') return;
    observer = new MutationObserver(read);
    observer.observe(root, { attributeFilter: ['class'], attributes: true });
  });

  onBeforeUnmount(() => observer?.disconnect());

  return computed(() => actual.value ?? requested());
}
