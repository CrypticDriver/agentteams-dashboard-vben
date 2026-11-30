import type { PropType, Slots } from 'vue';

import { defineComponent } from 'vue';

/**
 * 在别处渲染另一个组件收到的插槽（弹层内容登记后由触发器所在的弹层渲染）。
 *
 * `slots` 对象本身不是响应式的：登记方因动态插槽重渲染时对象身份不变，所以渲染方
 * 要把登记表的 `version` 一并传进来，靠这个 prop 的变化触发重渲染。
 */
export const SlotOutlet = defineComponent({
  name: 'AtSlotOutlet',
  props: {
    name: { default: 'default', type: String },
    slots: { default: undefined, type: Object as PropType<Slots> },
    version: { default: 0, type: Number },
  },
  setup(props) {
    return () => props.slots?.[props.name]?.() ?? null;
  },
});
