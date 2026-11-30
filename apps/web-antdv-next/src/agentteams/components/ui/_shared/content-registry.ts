import type { Ref, ShallowRef, Slots } from 'vue';

import { onBeforeUnmount, onBeforeUpdate, useAttrs, useSlots } from 'vue';

/**
 * 弹层内容登记。
 *
 * Radix 里 `XxxContent` 自己负责传送门与定位；antdv-next 的弹层（Tooltip / Popover /
 * Dropdown）则要求"触发元素"是弹层组件的子节点、内容走具名插槽。为了保持原版的
 * 书写形态（Trigger 与 Content 是兄弟节点），`XxxContent` 只做登记：把自己的
 * props / attrs / 插槽交给根组件的上下文，由 `XxxTrigger` 所在的 antd 弹层渲染。
 */
export interface RegisteredContent<P> {
  attrs: Record<string, unknown>;
  props: P;
  slots: Slots;
}

export interface ContentRegistry<P> {
  content: ShallowRef<RegisteredContent<P> | undefined>;
  /** attrs / 动态插槽不是响应式的，登记方每次更新时自增，触发渲染方重渲染。 */
  version: Ref<number>;
}

export function useRegisterContent<P extends object>(
  registry: ContentRegistry<P>,
  props: P,
): void {
  const entry: RegisteredContent<P> = {
    attrs: useAttrs(),
    props,
    slots: useSlots(),
  };
  registry.content.value = entry;
  onBeforeUpdate(() => {
    registry.version.value += 1;
  });
  onBeforeUnmount(() => {
    if (registry.content.value === entry) registry.content.value = undefined;
  });
}

/** 读取登记内容，同时订阅 version（attrs 变化后能拿到新值）。 */
export function readContent<P>(
  registry: ContentRegistry<P>,
): RegisteredContent<P> | undefined {
  void registry.version.value;
  return registry.content.value;
}
