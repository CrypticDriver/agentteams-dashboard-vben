<script setup lang="ts">
import type { RegisteredContent } from '../_shared/content-registry';
import type { SelectContentProps, SelectContext } from './context';

import { computed, provide, ref, shallowRef, useId } from 'vue';

import { SELECT_KEY } from './context';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    defaultOpen?: boolean;
    defaultValue?: string;
    disabled?: boolean;
    /** 传了就渲染一个同名的隐藏 input，随原生表单提交。 */
    name?: string;
    open?: boolean;
    required?: boolean;
    value?: string;
  }>(),
  {
    defaultOpen: false,
    defaultValue: undefined,
    disabled: false,
    name: undefined,
    open: undefined,
    required: false,
    value: undefined,
  },
);

const emit = defineEmits<{
  'update:open': [open: boolean];
  /** 只在值真的变了时触发（与原版 onValueChange 一致）。 */
  'update:value': [value: string];
}>();

const innerOpen = ref(props.defaultOpen);
const open = computed(() =>
  props.open === undefined ? innerOpen.value : props.open,
);
const innerValue = ref(props.defaultValue);
const value = computed(() =>
  props.value === undefined ? innerValue.value : props.value,
);

function setOpen(next: boolean): void {
  if (next === open.value) return;
  if (next && props.disabled) return;
  if (props.open === undefined) innerOpen.value = next;
  emit('update:open', next);
}

const context: SelectContext = {
  close() {
    const trigger = context.triggerEl.value;
    setOpen(false);
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  },
  contentEl: shallowRef(null),
  contentId: useId(),
  disabled: computed(() => props.disabled),
  interactedOutside: { value: false },
  items: new Map(),
  itemsVersion: ref(0),
  open,
  registry: {
    content: shallowRef<RegisteredContent<SelectContentProps> | undefined>(),
    version: ref(0),
  },
  required: computed(() => props.required),
  select(next) {
    if (next !== value.value) {
      if (props.value === undefined) innerValue.value = next;
      emit('update:value', next);
    }
    context.close();
  },
  setOpen,
  triggerEl: shallowRef(null),
  value,
};
provide(SELECT_KEY, context);
</script>

<template>
  <slot :open="open" :value="value"></slot>
  <input
    v-if="name"
    type="hidden"
    :name="name"
    :value="value ?? ''"
    :disabled="disabled"
    :required="required"
  />
</template>
