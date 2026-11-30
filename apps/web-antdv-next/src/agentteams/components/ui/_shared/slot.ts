import type { PropType, VNode } from 'vue';

import {
  cloneVNode,
  Comment,
  defineComponent,
  Fragment,
  getCurrentInstance,
  h,
  isVNode,
  mergeProps,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  Text,
} from 'vue';

/** 展开 Fragment、去掉注释与纯空白文本，得到插槽里"真正的"子节点。 */
export function flattenSlot(nodes: unknown): VNode[] {
  const out: VNode[] = [];
  const list = Array.isArray(nodes) ? nodes : [nodes];
  for (const node of list) {
    if (Array.isArray(node)) {
      out.push(...flattenSlot(node));
      continue;
    }
    if (!isVNode(node)) continue;
    if (node.type === Comment) continue;
    if (node.type === Fragment) {
      out.push(...flattenSlot(node.children));
      continue;
    }
    if (
      node.type === Text &&
      typeof node.children === 'string' &&
      node.children.trim() === ''
    ) {
      continue;
    }
    out.push(node);
  }
  return out;
}

/**
 * 去掉值为 undefined 的属性。`cloneVNode` 合并时后者覆盖前者，不去掉的话外层传来的
 * `disabled: undefined`（antd Dropdown 会这么传）会把子元素自己的 `disabled` 抹掉。
 */
function definedAttrs(attrs: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

function isDisabledVNode(node: VNode): boolean {
  const value = (node.props as null | Record<string, unknown>)?.disabled;
  return value === '' || value === true;
}

/**
 * Radix `asChild` 的对应物：把传给 `<Slot>` 的属性 / 事件 / ref 合并到默认插槽里
 * 唯一的那个元素（或组件）上，自身不产生 DOM。
 *
 * 插槽不是"恰好一个元素"时（纯文本、多个节点），或 `wrapDisabled` 打开且该元素
 * 是 disabled（disabled 按钮不派发指针事件）时，退化为用 `wrapperTag` 包一层。
 */
export const Slot = defineComponent({
  name: 'AtSlot',
  inheritAttrs: false,
  props: {
    /**
     * 拿到最终渲染出来的那个元素。不用模板 ref：antd 的弹层组件克隆子节点时会改写
     * ref，外面挂的 ref 不一定保得住。
     */
    forwardEl: {
      default: undefined,
      type: Function as PropType<(el: HTMLElement | null) => void>,
    },
    wrapDisabled: { default: false, type: Boolean },
    wrapperClass: { default: 'inline-flex', type: String },
    wrapperTag: { default: 'span', type: String },
  },
  setup(props, { attrs, slots }) {
    const instance = getCurrentInstance();
    function report(): void {
      if (!props.forwardEl) return;
      const el: unknown = instance?.proxy?.$el;
      props.forwardEl(el instanceof HTMLElement ? el : null);
    }
    onMounted(report);
    onUpdated(report);
    onBeforeUnmount(() => props.forwardEl?.(null));

    return () => {
      const children = flattenSlot(slots.default?.());
      const only = children.length === 1 ? children[0] : undefined;
      if (
        only &&
        only.type !== Text &&
        !(props.wrapDisabled && isDisabledVNode(only))
      ) {
        return cloneVNode(only, definedAttrs(attrs), true);
      }
      return h(
        props.wrapperTag,
        mergeProps({ class: props.wrapperClass }, definedAttrs(attrs)),
        children,
      );
    };
  },
});

export { SlotOutlet } from './slot-outlet';
