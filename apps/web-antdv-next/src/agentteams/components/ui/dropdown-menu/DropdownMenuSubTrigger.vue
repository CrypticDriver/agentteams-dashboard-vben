<script setup lang="ts">
import type { DropdownProps } from 'antdv-next';

import type { ClassProp } from '../_shared/types';

import { computed, inject, onBeforeUnmount, ref, watch } from 'vue';

import { cn } from '@/lib/utils';
import { ChevronRightIcon } from '@lucide/vue';
import { Dropdown as AntDropdown } from 'antdv-next';

import { readContent } from '../_shared/content-registry';
import { usePopupRealign } from '../_shared/use-popup-realign';
import { DROPDOWN_MENU_SUB_KEY } from './context';
import DropdownMenuPopup from './DropdownMenuPopup.vue';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{ class?: ClassProp; disabled?: boolean; inset?: boolean }>(),
  { class: undefined, disabled: false, inset: false },
);

const found = inject(DROPDOWN_MENU_SUB_KEY, undefined);
if (!found) {
  throw new Error('<DropdownMenuSubTrigger> 必须放在 <DropdownMenuSub> 里面');
}
const surface = found;

const content = computed(() => readContent(surface.registry));
const isOpen = computed(() => surface.open.value && !!content.value);
const realign = usePopupRealign(isOpen);
const el = ref<HTMLElement | null>(null);
const highlighted = ref(false);
// antd 的类型只列了上 / 下 6 种落位，运行时 12 种都支持。
const PLACEMENT = 'rightTop' as DropdownProps['placement'];

watch(el, (value) => {
  surface.triggerEl.value = value;
});

function openSub(keyboard: boolean): void {
  if (props.disabled) return;
  surface.keyboardOpen.value = keyboard;
  surface.setOpen(true);
}

function onPointermove(event: PointerEvent): void {
  if (event.pointerType !== 'mouse' || props.disabled) return;
  if (document.activeElement !== el.value) {
    el.value?.focus({ preventScroll: true });
  }
  openSub(false);
}

function onKeydown(event: KeyboardEvent): void {
  if (
    event.key === 'ArrowRight' ||
    event.key === 'Enter' ||
    event.key === ' '
  ) {
    event.preventDefault();
    event.stopPropagation();
    openSub(true);
  }
}

/** 焦点移到父菜单的其他条目上（或别处）时收起；移进子菜单面板不算。 */
function onBlur(event: FocusEvent): void {
  highlighted.value = false;
  const next = event.relatedTarget;
  if (next instanceof Node && surface.contentEl.value?.contains(next)) return;
  if (next instanceof Element && next.closest('[role="menu"]')) {
    surface.setOpen(false);
  }
}

function onOpenChange(next: boolean): void {
  if (!next) surface.setOpen(false);
}

onBeforeUnmount(() => {
  surface.triggerEl.value = null;
});
</script>

<template>
  <AntDropdown
    :open="isOpen"
    :trigger="[]"
    :placement="PLACEMENT"
    :align="{ offset: [0, -4] }"
    transition-name="at-ui-motion"
    :min-overlay-width-match-trigger="false"
    :classes="{ root: 'at-root at-ui-popup at-ui-dropdown-menu' }"
    destroy-on-hidden
    @open-change="onOpenChange"
  >
    <template #popupRender>
      <DropdownMenuPopup v-if="content && isOpen" sub />
    </template>
    <div
      v-if="realign() >= 0"
      ref="el"
      role="menuitem"
      tabindex="-1"
      aria-haspopup="menu"
      :aria-expanded="surface.open.value"
      :aria-controls="isOpen ? surface.contentId : undefined"
      data-slot="dropdown-menu-sub-trigger"
      :data-inset="inset ? 'true' : undefined"
      :data-state="surface.open.value ? 'open' : 'closed'"
      :data-disabled="disabled ? '' : undefined"
      :aria-disabled="disabled ? 'true' : undefined"
      :data-highlighted="highlighted ? '' : undefined"
      v-bind="$attrs"
      :class="
        cn(
          'focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[inset]:pl-8',
          props.class,
        )
      "
      @click="openSub(false)"
      @pointermove="onPointermove"
      @keydown="onKeydown"
      @focus="highlighted = true"
      @blur="onBlur"
    >
      <slot></slot>
      <ChevronRightIcon class="ml-auto size-4" />
    </div>
  </AntDropdown>
</template>
