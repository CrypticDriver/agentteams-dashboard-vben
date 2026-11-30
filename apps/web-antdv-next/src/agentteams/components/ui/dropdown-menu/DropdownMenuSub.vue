<script setup lang="ts">
import type { RegisteredContent } from '../_shared/content-registry';
import type { DropdownMenuContentProps, MenuSurface } from './context';

import { computed, provide, ref, shallowRef, useId } from 'vue';

import { DROPDOWN_MENU_SUB_KEY } from './context';

/** 子菜单（页面里没有用到，只提供基础行为：悬停 / 点击 / ArrowRight 打开，ArrowLeft 收起）。 */
defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{ defaultOpen?: boolean; open?: boolean }>(),
  { defaultOpen: false, open: undefined },
);

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

const inner = ref(props.defaultOpen);
const open = computed(() =>
  props.open === undefined ? inner.value : props.open,
);

const surface: MenuSurface = {
  contentEl: shallowRef(null),
  contentId: useId(),
  interactedOutside: { value: false },
  keyboardOpen: { value: false },
  open,
  registry: {
    content: shallowRef<
      RegisteredContent<DropdownMenuContentProps> | undefined
    >(),
    version: ref(0),
  },
  setOpen(next) {
    if (next === open.value) return;
    if (props.open === undefined) inner.value = next;
    emit('update:open', next);
  },
  triggerEl: shallowRef(null),
};
provide(DROPDOWN_MENU_SUB_KEY, surface);
</script>

<template>
  <slot :open="open"></slot>
</template>
