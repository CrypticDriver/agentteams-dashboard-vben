<script setup lang="ts">
import type { DropdownProps } from 'antdv-next';

import { computed, inject } from 'vue';

import { Dropdown as AntDropdown } from 'antdv-next';

import { readContent } from '../_shared/content-registry';
import { toOffset, toPlacement } from '../_shared/placement';
import { Slot } from '../_shared/slot';
import { useDismissOutside } from '../_shared/use-dismiss-outside';
import { usePopupRealign } from '../_shared/use-popup-realign';
import { DROPDOWN_MENU_KEY } from './context';
import DropdownMenuPopup from './DropdownMenuPopup.vue';

import '../_shared/popup.css';

/**
 * 默认插槽里的那个元素就是触发元素（等价于原版的 `asChild`），点击切换开关，
 * ArrowDown 打开。插槽不是单个元素（纯文本 / 多个节点）时才包一层 `span.inline-flex`。
 *
 * antd Dropdown 只当定位 + 传送门 + Esc 用（`trigger` 传空数组）。
 */
defineOptions({ inheritAttrs: false });

const found = inject(DROPDOWN_MENU_KEY, undefined);
if (!found) {
  throw new Error('<DropdownMenuTrigger> 必须放在 <DropdownMenu> 里面');
}
const context = found;

const content = computed(() => readContent(context.registry));
const isOpen = computed(() => context.open.value && !!content.value);
const side = computed(() => content.value?.props.side ?? 'bottom');
const align = computed(() => content.value?.props.align ?? 'center');
// antd 的类型只列了上 / 下 6 种落位，运行时 12 种都支持。
const placement = computed(
  () => toPlacement(side.value, align.value) as DropdownProps['placement'],
);
const realign = usePopupRealign(isOpen);

function setEl(el: HTMLElement | null): void {
  context.triggerEl.value = el;
}

function onClick(event: MouseEvent): void {
  if (event.defaultPrevented) return;
  // 键盘（Enter / 空格）触发的 click，detail 为 0。
  context.keyboardOpen.value = event.detail === 0;
  context.setOpen(!context.open.value);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'ArrowDown' || event.defaultPrevented) return;
  event.preventDefault();
  context.keyboardOpen.value = true;
  context.setOpen(true);
}

/** antd 只会因为 Esc 主动要求关闭。 */
function onOpenChange(next: boolean): void {
  if (!next) context.setOpen(false);
}

useDismissOutside({
  active: () => isOpen.value,
  inside: () => [context.contentEl.value, context.triggerEl.value],
  onDismiss() {
    context.interactedOutside.value = true;
    context.setOpen(false);
  },
});
</script>

<template>
  <AntDropdown
    :open="isOpen"
    :trigger="[]"
    :placement="placement"
    :align="{
      offset: toOffset(
        side,
        align,
        content?.props.sideOffset ?? 4,
        content?.props.alignOffset ?? 0,
      ),
    }"
    transition-name="at-ui-motion"
    :min-overlay-width-match-trigger="false"
    :classes="{ root: 'at-root at-ui-popup at-ui-dropdown-menu' }"
    destroy-on-hidden
    @open-change="onOpenChange"
  >
    <template #popupRender>
      <DropdownMenuPopup v-if="content && isOpen" />
    </template>
    <Slot
      v-if="realign() >= 0"
      data-slot="dropdown-menu-trigger"
      aria-haspopup="menu"
      :aria-expanded="context.open.value"
      :aria-controls="isOpen ? context.contentId : undefined"
      :data-state="context.open.value ? 'open' : 'closed'"
      v-bind="$attrs"
      :forward-el="setEl"
      @click="onClick"
      @keydown="onKeydown"
    >
      <slot></slot>
    </Slot>
  </AntDropdown>
</template>
